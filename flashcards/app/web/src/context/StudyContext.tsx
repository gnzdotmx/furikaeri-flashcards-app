import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  answerCard,
  fetchTtsKana,
  logEvent,
  nextCard,
  startSession,
  updateUserSettings,
  type NextCardResponse,
  type SessionCard,
  type SessionStartResponse,
  type LearnProgress,
  type LearnSummary,
  type TestProgress,
  type TestSummary,
} from "../api";
import { getTtsTextForCard, type FuriganaMode } from "../StudyCard";
import type { WriteFeedback } from "../studyCardUtils";
import type { TestFeedback } from "../components/TestView";
import { deckLevel } from "../utils";
import { safeJson } from "../utils";
import type { GravitySpeed } from "../utils/gravityGame";
import type { MatchPairCount } from "../utils/matchGame";
import type { Deck, Folder } from "../api";
import type { ReviewSessionSummary } from "../components/SessionSummary";
import { isStudyMode, studyPath } from "../routes";

export type SessionGoalType = "none" | "short_session" | "session_goal";
export type StudyMode = "review" | "learn" | "write" | "test" | "match" | "flashcards" | "gravity";

type RatingKey = "again" | "hard" | "good" | "easy";

function emptyRatingCounts(): Record<RatingKey, number> {
  return { again: 0, hard: 0, good: 0, easy: 0 };
}

function asRatingKey(rating: string | undefined | null): RatingKey | null {
  if (rating === "again" || rating === "hard" || rating === "good" || rating === "easy") return rating;
  return null;
}

function getCurrentCard(r: NextCardResponse | null): SessionCard | undefined {
  return r && r.kind !== "done" ? r.card : undefined;
}

export type StudyContextValue = {
  decks: Deck[] | null;
  studyDecks: Deck[];
  studyLevel: string;
  setStudyLevel: (v: string) => void;
  studyFolderId: string;
  setStudyFolderId: (v: string) => void;
  folders: Folder[];
  selectedDeckId: string;
  setSelectedDeckId: (v: string) => void;
  session: SessionStartResponse | null;
  current: NextCardResponse | null;
  revealed: boolean;
  setRevealed: (v: boolean | ((prev: boolean) => boolean)) => void;
  updateCurrentCardTemplates: (front_template: string | null | undefined, back_template: string | null | undefined) => void;
  furiganaMode: FuriganaMode;
  setFuriganaMode: (v: FuriganaMode) => void;
  busy: boolean;
  hintsUsed: number;
  answerSavedFlash: boolean;
  answerSavedTotal: number | null;
  audioError: string | null;
  autoPlayListening: boolean;
  setAutoPlayListening: (v: boolean) => void;
  sessionGoalType: SessionGoalType;
  setSessionGoalType: (v: SessionGoalType) => void;
  sessionGoalShortCards: number;
  setSessionGoalShortCards: (v: number) => void;
  sessionGoalShortMinutes: number;
  setSessionGoalShortMinutes: (v: number) => void;
  sessionGoalReviews: number;
  setSessionGoalReviews: (v: number) => void;
  sessionGoalReached: boolean;
  setSessionGoalReached: (v: boolean) => void;
  sessionReviewsDone: number;
  userSettings: { daily_goal_reviews: number | null } | null;
  onSaveDailyGoal: (value: number | null) => Promise<void>;
  onLoadDeckCards: (deckId: string) => Promise<void>;
  onStartSession: () => Promise<void>;
  onEndSession: () => void;
  onRate: (rating: "again" | "hard" | "good" | "easy") => void;
  onPlayAudio: () => void;
  onFuriganaChange: (mode: FuriganaMode) => void;
  onRevealToggle: () => void;
  onRefreshDecks: () => Promise<void>;
  catchUpMode: boolean;
  setCatchUpMode: (v: boolean) => void;
  includeListening: boolean;
  setIncludeListening: (v: boolean) => void;
  starredOnly: boolean;
  setStarredOnly: (v: boolean) => void;
  sessionStarredOnly: boolean;
  studyFromExamples: boolean;
  setStudyFromExamples: (v: boolean) => void;
  studyLabel: string | null;
  setStudyLabel: (v: string | null) => void;
  onStartLabelSession: () => Promise<void>;
  studyMode: StudyMode;
  setStudyMode: (v: StudyMode) => void;
  learnBatchSize: number;
  setLearnBatchSize: (v: number) => void;
  learnProgress: LearnProgress | null;
  learnSummary: LearnSummary | null;
  reviewSummary: ReviewSessionSummary | null;
  onLearnAnswer: (know: boolean) => void;
  writeFeedback: WriteFeedback | null;
  onWriteAnswer: (typedAnswer: string) => void;
  onWriteContinue: () => void;
  testQuestionCount: number;
  setTestQuestionCount: (v: number) => void;
  testProgress: TestProgress | null;
  testSummary: TestSummary | null;
  testFeedback: TestFeedback | null;
  onTestAnswer: (selectedOption: number) => void;
  onTestContinue: () => void;
  matchActive: boolean;
  matchPairCount: MatchPairCount;
  setMatchPairCount: (v: MatchPairCount) => void;
  flashcardsActive: boolean;
  flashcardsShuffle: boolean;
  setFlashcardsShuffle: (v: boolean) => void;
  gravityActive: boolean;
  gravitySpeed: GravitySpeed;
  setGravitySpeed: (v: GravitySpeed) => void;
};

// eslint-disable-next-line react-refresh/only-export-components
export const StudyContext = React.createContext<StudyContextValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useStudy(): StudyContextValue {
  const ctx = React.useContext(StudyContext);
  if (!ctx) throw new Error("useStudy must be used within StudyProvider");
  return ctx;
}

export type StudyProviderProps = {
  children: React.ReactNode;
  decks: Deck[] | null;
  folders?: Folder[] | null;
  selectedDeckId: string;
  setSelectedDeckId: (v: string) => void;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setError: (err: string | null) => void;
  onRefreshDecks: () => Promise<void>;
  onLoadDeckCards: (deckId: string) => Promise<unknown>;
  userSettings: { daily_goal_reviews: number | null } | null;
  setUserSettings: React.Dispatch<React.SetStateAction<{ daily_goal_reviews: number | null } | null>>;
};

export function StudyProvider({
  children,
  decks,
  folders = null,
  selectedDeckId,
  setSelectedDeckId,
  busy,
  setBusy,
  setError,
  onRefreshDecks,
  onLoadDeckCards,
  userSettings,
  setUserSettings,
}: StudyProviderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { deckId: deckIdParam, mode: modeParam } = useParams<{ deckId?: string; mode?: string }>();
  const [studyLevel, setStudyLevel] = useState<string>("All");
  /** Empty string = all folders; "__none__" = uncategorized only. */
  const [studyFolderId, setStudyFolderId] = useState<string>("");
  const folderList: Folder[] = folders ?? [];
  const [session, setSession] = useState<SessionStartResponse | null>(null);
  const [current, setCurrent] = useState<NextCardResponse | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [cardStartMs, setCardStartMs] = useState<number>(0);
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>("hover");
  const [hintsUsed, setHintsUsed] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [answerSavedFlash, setAnswerSavedFlash] = useState(false);
  const [answerSavedTotal, setAnswerSavedTotal] = useState<number | null>(null);
  const [sessionReviewsDone, setSessionReviewsDone] = useState(0);
  const [sessionGoalReached, setSessionGoalReached] = useState(false);
  const [catchUpMode, setCatchUpMode] = useState(false);
  const [includeListening, setIncludeListening] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [sessionStarredOnly, setSessionStarredOnly] = useState(false);
  const [studyFromExamples, setStudyFromExamples] = useState(false);
  const [studyLabel, setStudyLabel] = useState<string | null>(null);
  const [activeLabelFilter, setActiveLabelFilter] = useState<string | null>(null);
  const [studyMode, setStudyMode] = useState<StudyMode>(() => {
    if (isStudyMode(modeParam)) return modeParam;
    if (typeof localStorage === "undefined") return "review";
    const v = localStorage.getItem("study_mode") ?? undefined;
    return isStudyMode(v) ? v : "review";
  });
  const [learnBatchSize, setLearnBatchSize] = useState(() => {
    if (typeof localStorage === "undefined") return 10;
    const n = parseInt(localStorage.getItem("learn_batch_size") ?? "10", 10);
    return Number.isFinite(n) && [10, 15, 20].includes(n) ? n : 10;
  });
  const [testQuestionCount, setTestQuestionCount] = useState(() => {
    if (typeof localStorage === "undefined") return 20;
    const n = parseInt(localStorage.getItem("test_question_count") ?? "20", 10);
    return Number.isFinite(n) && [10, 20, 50].includes(n) ? n : 20;
  });
  const [matchPairCount, setMatchPairCount] = useState<MatchPairCount>(() => {
    if (typeof localStorage === "undefined") return 6;
    const n = parseInt(localStorage.getItem("match_pair_count") ?? "6", 10);
    return n === 8 ? 8 : 6;
  });
  const [matchActive, setMatchActive] = useState(false);
  const [flashcardsShuffle, setFlashcardsShuffle] = useState(() => {
    if (typeof localStorage === "undefined") return false;
    return localStorage.getItem("flashcards_shuffle") === "true";
  });
  const [flashcardsActive, setFlashcardsActive] = useState(false);
  const [gravitySpeed, setGravitySpeed] = useState<GravitySpeed>(() => {
    if (typeof localStorage === "undefined") return "normal";
    const v = localStorage.getItem("gravity_speed");
    return v === "slow" || v === "fast" || v === "normal" ? v : "normal";
  });
  const [gravityActive, setGravityActive] = useState(false);
  const [learnProgress, setLearnProgress] = useState<LearnProgress | null>(null);
  const [learnSummary, setLearnSummary] = useState<LearnSummary | null>(null);
  const [reviewSummary, setReviewSummary] = useState<ReviewSessionSummary | null>(null);
  const [writeFeedback, setWriteFeedback] = useState<WriteFeedback | null>(null);
  const [testProgress, setTestProgress] = useState<TestProgress | null>(null);
  const [testSummary, setTestSummary] = useState<TestSummary | null>(null);
  const [testFeedback, setTestFeedback] = useState<TestFeedback | null>(null);
  const [autoPlayListening, setAutoPlayListening] = useState(() =>
    typeof localStorage !== "undefined" && localStorage.getItem("vocab_listening_autoplay") === "true"
  );
  const lastTtsRef = useRef<{ cardId: string; text: string; kana: string } | null>(null);
  const sessionStartMsRef = useRef<number>(0);
  const ratingCountsRef = useRef(emptyRatingCounts());
  const sessionReviewsDoneRef = useRef(0);

  const currentCardId = getCurrentCard(current)?.id;

  const [sessionGoalType, setSessionGoalType] = useState<SessionGoalType>(() => {
    if (typeof localStorage === "undefined") return "none";
    const v = localStorage.getItem("session_goal_type") as SessionGoalType | null;
    return v === "short_session" || v === "session_goal" ? v : "none";
  });
  const [sessionGoalShortCards, setSessionGoalShortCards] = useState(() => {
    if (typeof localStorage === "undefined") return 10;
    const n = parseInt(localStorage.getItem("session_goal_short_cards") ?? "10", 10);
    return Number.isFinite(n) && n >= 5 && n <= 30 ? n : 10;
  });
  const [sessionGoalShortMinutes, setSessionGoalShortMinutes] = useState(() => {
    if (typeof localStorage === "undefined") return 5;
    const n = parseInt(localStorage.getItem("session_goal_short_minutes") ?? "5", 10);
    return Number.isFinite(n) && n >= 3 && n <= 20 ? n : 5;
  });
  const [sessionGoalReviews, setSessionGoalReviews] = useState(() => {
    if (typeof localStorage === "undefined") return 20;
    const n = parseInt(localStorage.getItem("session_goal_reviews") ?? "20", 10);
    return Number.isFinite(n) && n >= 5 && n <= 100 ? n : 20;
  });

  const studyDecks = (() => {
    if (!decks) return [];
    let list = decks;
    if (studyLevel !== "All") {
      list = list.filter((d) => deckLevel(d) === studyLevel);
    }
    if (studyFolderId === "__none__") {
      list = list.filter((d) => !d.folder_id);
    } else if (studyFolderId) {
      list = list.filter((d) => d.folder_id === studyFolderId);
    }
    return list;
  })();

  // Deep link / back-forward: apply deck/mode from the URL when the URL changes.
  // Depend only on params (not local state) so we never fight state→URL updates
  // (that fight caused history.replaceState rate-limit crashes when switching modes).
  useEffect(() => {
    if (deckIdParam && deckIdParam !== selectedDeckId) {
      setSelectedDeckId(deckIdParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow URL only
  }, [deckIdParam, setSelectedDeckId]);

  useEffect(() => {
    if (isStudyMode(modeParam) && modeParam !== studyMode) {
      setStudyMode(modeParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow URL only
  }, [modeParam]);

  // Keep URL in sync with selected deck + study mode for shareable links
  useEffect(() => {
    if (!selectedDeckId) return;
    const target = studyPath(selectedDeckId, studyMode);
    if (location.pathname !== target) {
      navigate(target, { replace: true });
    }
  }, [selectedDeckId, studyMode, location.pathname, navigate]);

  useEffect(() => {
    if (!decks) return;
    let filtered = studyLevel === "All" ? decks : decks.filter((d) => deckLevel(d) === studyLevel);
    if (studyFolderId === "__none__") {
      filtered = filtered.filter((d) => !d.folder_id);
    } else if (studyFolderId) {
      filtered = filtered.filter((d) => d.folder_id === studyFolderId);
    }
    if (!filtered.length) return;
    if (selectedDeckId && filtered.some((d) => d.id === selectedDeckId)) return;
    if (deckIdParam && filtered.some((d) => d.id === deckIdParam)) {
      setSelectedDeckId(deckIdParam);
      return;
    }
    setSelectedDeckId(filtered[0].id);
  }, [studyLevel, studyFolderId, decks, selectedDeckId, setSelectedDeckId, deckIdParam]);

  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem("session_goal_type", sessionGoalType);
    localStorage.setItem("session_goal_short_cards", String(sessionGoalShortCards));
    localStorage.setItem("session_goal_short_minutes", String(sessionGoalShortMinutes));
    localStorage.setItem("session_goal_reviews", String(sessionGoalReviews));
  }, [sessionGoalType, sessionGoalShortCards, sessionGoalShortMinutes, sessionGoalReviews]);

  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem("study_mode", studyMode);
    localStorage.setItem("learn_batch_size", String(learnBatchSize));
    localStorage.setItem("test_question_count", String(testQuestionCount));
    localStorage.setItem("match_pair_count", String(matchPairCount));
    localStorage.setItem("flashcards_shuffle", flashcardsShuffle ? "true" : "false");
    localStorage.setItem("gravity_speed", gravitySpeed);
  }, [studyMode, learnBatchSize, testQuestionCount, matchPairCount, flashcardsShuffle, gravitySpeed]);

  useEffect(() => {
    setRevealed(false);
    setHintsUsed(0);
    setAudioError(null);
    setCardStartMs(Date.now());
    lastTtsRef.current = null;
  }, [currentCardId]);

  const doPlayTtsText = useCallback(
    async (text: string, cardId: string, autoplay = false) => {
      setAudioError(null);
      const cached = lastTtsRef.current;
      const sameCard = cached && cached.cardId === cardId && cached.text === text;
      let kana: string | undefined = sameCard ? cached!.kana : undefined;
      if (!kana) {
        try {
          kana = await fetchTtsKana(text);
        } catch (e: unknown) {
          setAudioError(e instanceof Error ? e.message : "Could not get reading.");
          return;
        }
      }
      lastTtsRef.current = { cardId, text, kana };
      void logEvent("audio_played", {
        session_id: session?.session_id,
        card_id: cardId,
        payload: { tts_text_len: text.length, autoplay },
      });
      try {
        const synth = window.speechSynthesis;
        if (!synth) {
          setAudioError("Browser speech not supported.");
          return;
        }
        synth.cancel();
        const u = new SpeechSynthesisUtterance(kana);
        u.lang = "ja-JP";
        u.rate = 1.0;
        synth.speak(u);
      } catch (e: unknown) {
        setAudioError(e instanceof Error ? e.message : "Playback failed.");
      }
    },
    [session?.session_id]
  );

  useEffect(() => {
    const c = getCurrentCard(current);
    if (!session || !c) return;
    if (c.card_type !== "vocab_listening" || !autoPlayListening) return;
    const front = safeJson<Record<string, unknown>>(c.front_template) ?? {};
    const back = safeJson<Record<string, unknown>>(c.back_template) ?? {};
    const text = getTtsTextForCard(c, front, back);
    if (!text) return;
    const cardId = c.id;
    const t = setTimeout(() => {
      setHintsUsed((n) => n + 1);
      void doPlayTtsText(text, cardId, true);
    }, 300);
    return () => clearTimeout(t);
  }, [currentCardId, current, session, autoPlayListening, doPlayTtsText]);

  useEffect(() => {
    const raw = current && current.kind !== "done" ? current.presentation_defaults?.furigana_mode : undefined;
    if (raw === "off" || raw === "hover" || raw === "on") {
      setFuriganaMode(raw);
    }
  }, [currentCardId, current]);

  const onSaveDailyGoal = useCallback(
    async (value: number | null) => {
      const res = await updateUserSettings({ daily_goal_reviews: value });
      setUserSettings((prev) => (prev ? { ...prev, daily_goal_reviews: res.daily_goal_reviews } : { daily_goal_reviews: res.daily_goal_reviews }));
      setSession((s) => (s ? { ...s, daily_goal_reviews: res.daily_goal_reviews ?? undefined } : null));
    },
    [setUserSettings]
  );

  const onStartSession = useCallback(async () => {
    if (!selectedDeckId) return;
    setError(null);
    setSession(null);
    setCurrent(null);
    setRevealed(false);
    setSessionReviewsDone(0);
    sessionReviewsDoneRef.current = 0;
    setSessionGoalReached(false);
    setActiveLabelFilter(null);
    setSessionStarredOnly(false);
    setLearnProgress(null);
    setLearnSummary(null);
    setReviewSummary(null);
    ratingCountsRef.current = emptyRatingCounts();
    setWriteFeedback(null);
    setTestProgress(null);
    setTestSummary(null);
    setTestFeedback(null);

    // Match / Flashcards / Gravity are client-only — no study session / SRS.
    if (studyMode === "match") {
      setFlashcardsActive(false);
      setGravityActive(false);
      setMatchActive(true);
      return;
    }
    if (studyMode === "flashcards") {
      setMatchActive(false);
      setGravityActive(false);
      setFlashcardsActive(true);
      return;
    }
    if (studyMode === "gravity") {
      setMatchActive(false);
      setFlashcardsActive(false);
      setGravityActive(true);
      return;
    }
    setMatchActive(false);
    setFlashcardsActive(false);
    setGravityActive(false);

    setBusy(true);
    try {
      const isLearn = studyMode === "learn";
      const isTest = studyMode === "test";
      const s = await startSession(selectedDeckId, {
        catch_up: catchUpMode,
        include_listening: includeListening,
        starred_only: starredOnly,
        ...(isLearn ? { mode: "learn" as const, batch_size: learnBatchSize } : {}),
        ...(isTest ? { mode: "test" as const, question_count: testQuestionCount } : {}),
      });
      setSession(s);
      setSessionStarredOnly(starredOnly);
      sessionStartMsRef.current = Date.now();
      if (isLearn && s.batch_total != null) {
        setLearnProgress({
          mastered_count: s.mastered_count ?? 0,
          batch_total: s.batch_total,
          retries: 0,
          answers: 0,
        });
      }
      if (isTest && s.question_count != null) {
        setTestProgress({
          answered: 0,
          total: s.question_count,
          correct_count: 0,
          current_index: 0,
        });
      }
      const nxt = await nextCard(s.session_id);
      if (nxt.kind === "learn") {
        setLearnProgress(nxt.learn_progress);
      }
      if (nxt.kind === "test") {
        setTestProgress(nxt.test_progress);
      }
      if (nxt.kind === "done" && nxt.learn_summary) {
        setLearnSummary({
          ...nxt.learn_summary,
          duration_ms: Date.now() - sessionStartMsRef.current,
        });
      }
      if (nxt.kind === "done" && nxt.test_summary) {
        setTestSummary({
          ...nxt.test_summary,
          duration_ms: Date.now() - sessionStartMsRef.current,
        });
      }
      if (
        nxt.kind === "done" &&
        !nxt.learn_summary &&
        !nxt.test_summary &&
        (studyMode === "review" || studyMode === "write")
      ) {
        setReviewSummary({
          mode: studyMode,
          cards_reviewed: 0,
          again: 0,
          hard: 0,
          good: 0,
          easy: 0,
          duration_ms: Date.now() - sessionStartMsRef.current,
          streak_days: s.streak_days ?? null,
          reviews_toward_daily_goal: 0,
        });
      }
      setCurrent(nxt);
      setRevealed(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setBusy(false);
    }
  }, [selectedDeckId, catchUpMode, includeListening, starredOnly, studyMode, learnBatchSize, testQuestionCount, setBusy, setError]);

  const onStartLabelSession = useCallback(async () => {
    if (!selectedDeckId) return;
    const label = studyLabel && studyLabel.trim();
    if (!label) return;
    setError(null);
    setSession(null);
    setCurrent(null);
    setRevealed(false);
    setSessionReviewsDone(0);
    sessionReviewsDoneRef.current = 0;
    setSessionGoalReached(false);
    setReviewSummary(null);
    ratingCountsRef.current = emptyRatingCounts();
    setMatchActive(false);
    setFlashcardsActive(false);
    setGravityActive(false);
    setBusy(true);
    try {
      const s = await startSession(selectedDeckId, {
        catch_up: catchUpMode,
        include_listening: includeListening,
        starred_only: starredOnly,
      });
      setSession(s);
      setSessionStarredOnly(starredOnly);
      sessionStartMsRef.current = Date.now();
      setActiveLabelFilter(label);
      const nxt = await nextCard(s.session_id, { label });
      setCurrent(nxt);
      setRevealed(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setBusy(false);
    }
  }, [selectedDeckId, catchUpMode, includeListening, starredOnly, setBusy, setError, studyLabel]);

  const onEndSession = useCallback(() => {
    setSession(null);
    setCurrent(null);
    setRevealed(false);
    setSessionGoalReached(false);
    setSessionStarredOnly(false);
    setLearnProgress(null);
    setLearnSummary(null);
    setReviewSummary(null);
    ratingCountsRef.current = emptyRatingCounts();
    sessionReviewsDoneRef.current = 0;
    setWriteFeedback(null);
    setTestProgress(null);
    setTestSummary(null);
    setTestFeedback(null);
    setMatchActive(false);
    setFlashcardsActive(false);
    setGravityActive(false);
  }, []);

  const buildReviewSummary = useCallback(
    (mode: "review" | "write"): ReviewSessionSummary => {
      const counts = ratingCountsRef.current;
      return {
        mode,
        cards_reviewed: sessionReviewsDoneRef.current,
        again: counts.again,
        hard: counts.hard,
        good: counts.good,
        easy: counts.easy,
        duration_ms: Date.now() - sessionStartMsRef.current,
        streak_days: session?.streak_days ?? null,
        reviews_toward_daily_goal: sessionReviewsDoneRef.current,
      };
    },
    [session?.streak_days],
  );

  const recordRating = useCallback((rating: string | undefined | null) => {
    const key = asRatingKey(rating);
    if (!key) return;
    ratingCountsRef.current = {
      ...ratingCountsRef.current,
      [key]: ratingCountsRef.current[key] + 1,
    };
  }, []);

  const onLearnAnswer = useCallback(
    async (know: boolean) => {
      const cardId = getCurrentCard(current)?.id;
      if (!session || !cardId) return;
      setBusy(true);
      setError(null);
      setAnswerSavedFlash(false);
      try {
        const rating = know ? "good" : "again";
        const res = await answerCard(session.session_id, cardId, rating, Date.now() - cardStartMs, hintsUsed, {
          know,
        });
        setAnswerSavedTotal(typeof res.answer_submitted_total === "number" ? res.answer_submitted_total : null);
        setAnswerSavedFlash(true);
        setTimeout(() => setAnswerSavedFlash(false), 2000);
        if (res.learn_progress) {
          setLearnProgress(res.learn_progress);
        }
        if (res.session_complete && res.learn_summary) {
          setLearnSummary({
            ...res.learn_summary,
            duration_ms: Date.now() - sessionStartMsRef.current,
          });
          setCurrent({ kind: "done", learn_summary: res.learn_summary });
          setRevealed(false);
          return;
        }
        const nxt = await nextCard(session.session_id);
        if (nxt.kind === "learn") {
          setLearnProgress(nxt.learn_progress);
        }
        if (nxt.kind === "done" && nxt.learn_summary) {
          setLearnSummary({
            ...nxt.learn_summary,
            duration_ms: Date.now() - sessionStartMsRef.current,
          });
        }
        setCurrent(nxt);
        setRevealed(false);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Unknown error");
      } finally {
        setBusy(false);
      }
    },
    [session, current, cardStartMs, hintsUsed, setBusy, setError],
  );

  const bumpSessionGoals = useCallback(() => {
    const nextDone = sessionReviewsDoneRef.current + 1;
    sessionReviewsDoneRef.current = nextDone;
    setSessionReviewsDone(nextDone);
    const elapsedMs = Date.now() - sessionStartMsRef.current;
    const shortTimeReached =
      sessionGoalType === "short_session" &&
      sessionGoalShortMinutes > 0 &&
      elapsedMs >= sessionGoalShortMinutes * 60 * 1000;
    const shortCardsReached = sessionGoalType === "short_session" && nextDone >= sessionGoalShortCards;
    const goalReviewsReached = sessionGoalType === "session_goal" && nextDone >= sessionGoalReviews;
    if (!sessionGoalReached && (shortTimeReached || shortCardsReached || goalReviewsReached)) {
      setSessionGoalReached(true);
    }
  }, [
    sessionGoalType,
    sessionGoalShortMinutes,
    sessionGoalShortCards,
    sessionGoalReviews,
    sessionGoalReached,
  ]);

  const onWriteAnswer = useCallback(
    async (typedAnswer: string) => {
      const cardId = getCurrentCard(current)?.id;
      if (!session || !cardId) return;
      const typed = typedAnswer.trim();
      if (!typed) return;
      setBusy(true);
      setError(null);
      setAnswerSavedFlash(false);
      try {
        const res = await answerCard(session.session_id, cardId, "again", Date.now() - cardStartMs, hintsUsed, {
          typed_answer: typed,
        });
        setAnswerSavedTotal(typeof res.answer_submitted_total === "number" ? res.answer_submitted_total : null);
        setAnswerSavedFlash(true);
        setTimeout(() => setAnswerSavedFlash(false), 2000);
        recordRating(res.rating);
        bumpSessionGoals();
        setWriteFeedback({
          match: res.match ?? "wrong",
          expected_answer: res.expected_answer ?? "",
          rating: res.rating,
        });
        setRevealed(true);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Unknown error");
      } finally {
        setBusy(false);
      }
    },
    [session, current, cardStartMs, hintsUsed, bumpSessionGoals, recordRating, setBusy, setError],
  );

  const onWriteContinue = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const label = activeLabelFilter && activeLabelFilter.trim() ? activeLabelFilter : null;
      const nxt = await nextCard(session.session_id, label ? { label } : undefined);
      setWriteFeedback(null);
      if (nxt.kind === "done") {
        setReviewSummary(buildReviewSummary("write"));
      }
      setCurrent(nxt);
      setRevealed(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setBusy(false);
    }
  }, [session, activeLabelFilter, buildReviewSummary, setBusy, setError]);

  const onTestAnswer = useCallback(
    async (selectedOption: number) => {
      const cardId = getCurrentCard(current)?.id;
      if (!session || !cardId) return;
      setBusy(true);
      setError(null);
      setAnswerSavedFlash(false);
      try {
        const res = await answerCard(session.session_id, cardId, "again", Date.now() - cardStartMs, hintsUsed, {
          selected_option: selectedOption,
        });
        setAnswerSavedTotal(typeof res.answer_submitted_total === "number" ? res.answer_submitted_total : null);
        setAnswerSavedFlash(true);
        setTimeout(() => setAnswerSavedFlash(false), 2000);
        if (res.test_progress) {
          setTestProgress(res.test_progress);
        }
        setTestFeedback({
          correct: Boolean(res.correct),
          correct_index: typeof res.correct_index === "number" ? res.correct_index : 0,
          selected_option: selectedOption,
          choices: Array.isArray(res.choices) ? res.choices.map(String) : [],
        });
        if (res.session_complete && res.test_summary) {
          setTestSummary({
            ...res.test_summary,
            duration_ms: Date.now() - sessionStartMsRef.current,
          });
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Unknown error");
      } finally {
        setBusy(false);
      }
    },
    [session, current, cardStartMs, hintsUsed, setBusy, setError],
  );

  const onTestContinue = useCallback(async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      if (testSummary) {
        setTestFeedback(null);
        setCurrent({ kind: "done", test_summary: testSummary });
        return;
      }
      const nxt = await nextCard(session.session_id);
      setTestFeedback(null);
      if (nxt.kind === "test") {
        setTestProgress(nxt.test_progress);
      }
      if (nxt.kind === "done" && nxt.test_summary) {
        setTestSummary({
          ...nxt.test_summary,
          duration_ms: Date.now() - sessionStartMsRef.current,
        });
      }
      setCurrent(nxt);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setBusy(false);
    }
  }, [session, testSummary, setBusy, setError]);

  const onRate = useCallback(
    async (rating: "again" | "hard" | "good" | "easy") => {
      const cardId = getCurrentCard(current)?.id;
      if (!session || !cardId) return;
      setBusy(true);
      setError(null);
      setAnswerSavedFlash(false);
      try {
        const res = await answerCard(session.session_id, cardId, rating, Date.now() - cardStartMs, hintsUsed);
        setAnswerSavedTotal(typeof res.answer_submitted_total === "number" ? res.answer_submitted_total : null);
        setAnswerSavedFlash(true);
        setTimeout(() => setAnswerSavedFlash(false), 2000);
        recordRating(rating);
        bumpSessionGoals();
        const label = activeLabelFilter && activeLabelFilter.trim() ? activeLabelFilter : null;
        const nxt = await nextCard(session.session_id, label ? { label } : undefined);
        if (nxt.kind === "done") {
          setReviewSummary(buildReviewSummary("review"));
        }
        setCurrent(nxt);
        setRevealed(false);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Unknown error");
      } finally {
        setBusy(false);
      }
    },
    [session, current, cardStartMs, hintsUsed, bumpSessionGoals, recordRating, buildReviewSummary, setBusy, setError, activeLabelFilter]
  );

  const onPlayAudio = useCallback(() => {
    setAudioError(null);
    setHintsUsed((n) => n + 1);
    const card = getCurrentCard(current);
    if (!session || !card) return;
    const front = safeJson<Record<string, unknown>>(card.front_template) ?? {};
    const back = safeJson<Record<string, unknown>>(card.back_template) ?? {};
    const text = getTtsTextForCard(card, front, back);
    if (!text) {
      setAudioError("No text available to speak for this card.");
      return;
    }
    void doPlayTtsText(text, card.id, false);
  }, [session, current, doPlayTtsText]);

  const onFuriganaChange = useCallback(
    (mode: FuriganaMode) => {
      setFuriganaMode(mode);
      if (mode !== "off") setHintsUsed((n) => n + 1);
      void logEvent("hint_toggled", {
        session_id: session?.session_id,
        card_id: currentCardId,
        payload: { hint: "furigana", mode },
      });
    },
    [session?.session_id, currentCardId]
  );

  const onRevealToggle = useCallback(() => {
    setRevealed((v) => !v);
    void logEvent("reveal_toggled", {
      session_id: session?.session_id,
      card_id: currentCardId,
      payload: {},
    });
  }, [session?.session_id, currentCardId]);

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      const el = document.activeElement;
      const isTyping = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
      if (isTyping) return;
      if (studyMode === "write") {
        return;
      }
      if (studyMode === "test" || session?.mode === "test") {
        return;
      }
      if (studyMode === "match" || matchActive || studyMode === "flashcards" || flashcardsActive || studyMode === "gravity" || gravityActive) {
        return;
      }
      if (e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        setRevealed((v) => !v);
        return;
      }
      if (session?.mode === "learn") {
        if (e.key === "1") void onLearnAnswer(false);
        if (e.key === "3") void onLearnAnswer(true);
        return;
      }
      if (e.key === "1") void onRate("again");
      if (e.key === "2") void onRate("hard");
      if (e.key === "3") void onRate("good");
      if (e.key === "4") void onRate("easy");
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [session, current, cardStartMs, hintsUsed, onRate, onLearnAnswer, studyMode, matchActive, flashcardsActive, gravityActive]);

  const handleLoadDeckCards = useCallback(
    async (deckId: string): Promise<void> => {
      setError(null);
      try {
        await onLoadDeckCards(deckId);
      } catch {
        // error already surfaced via setError if needed
      }
    },
    [onLoadDeckCards, setError]
  );

  const updateCurrentCardTemplates = useCallback(
    (front_template: string | null | undefined, back_template: string | null | undefined) => {
      setCurrent((prev) => {
        if (!prev || prev.kind === "done" || !prev.card) return prev;
        return {
          ...prev,
          card: {
            ...prev.card,
            ...(front_template !== undefined ? { front_template } : {}),
            ...(back_template !== undefined ? { back_template } : {}),
          },
        };
      });
    },
    []
  );

  const value: StudyContextValue = {
    decks,
    studyDecks,
    studyLevel,
    setStudyLevel,
    studyFolderId,
    setStudyFolderId,
    folders: folderList,
    selectedDeckId,
    setSelectedDeckId,
    session,
    current,
    revealed,
    setRevealed,
    updateCurrentCardTemplates,
    furiganaMode,
    setFuriganaMode,
    busy,
    hintsUsed,
    answerSavedFlash,
    answerSavedTotal,
    audioError,
    autoPlayListening,
    setAutoPlayListening,
    sessionGoalType,
    setSessionGoalType,
    sessionGoalShortCards,
    setSessionGoalShortCards,
    sessionGoalShortMinutes,
    setSessionGoalShortMinutes,
    sessionGoalReviews,
    setSessionGoalReviews,
    sessionGoalReached,
    setSessionGoalReached,
    sessionReviewsDone,
    userSettings,
    onSaveDailyGoal,
    onLoadDeckCards: handleLoadDeckCards,
    onStartSession,
    onEndSession,
    onRate,
    onPlayAudio,
    onFuriganaChange,
    onRevealToggle,
    onRefreshDecks,
    catchUpMode,
    setCatchUpMode,
    includeListening,
    setIncludeListening,
    starredOnly,
    setStarredOnly,
    sessionStarredOnly,
    studyFromExamples,
    setStudyFromExamples,
    studyLabel,
    setStudyLabel,
    onStartLabelSession,
    studyMode,
    setStudyMode,
    learnBatchSize,
    setLearnBatchSize,
    learnProgress,
    learnSummary,
    reviewSummary,
    onLearnAnswer,
    writeFeedback,
    onWriteAnswer,
    onWriteContinue,
    testQuestionCount,
    setTestQuestionCount,
    testProgress,
    testSummary,
    testFeedback,
    onTestAnswer,
    onTestContinue,
    matchActive,
    matchPairCount,
    setMatchPairCount,
    flashcardsActive,
    flashcardsShuffle,
    setFlashcardsShuffle,
    gravityActive,
    gravitySpeed,
    setGravitySpeed,
  };

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}
