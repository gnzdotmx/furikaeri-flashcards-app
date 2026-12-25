import type { components, paths } from "./generated";
import { apiFetchInit, isDev } from "./core";

/** Request body for POST /api/sessions/start (from OpenAPI). */
export type SessionStartReq = components["schemas"]["SessionStartReq"];

/** Request body for POST /api/sessions/{session_id}/answer (from OpenAPI). */
export type SessionAnswerReq = components["schemas"]["SessionAnswerReq"];

type NextCardQuery = NonNullable<
  paths["/api/sessions/{session_id}/next"]["get"]["parameters"]["query"]
>;

/** Body fields we send; defaults may be omitted (server applies OpenAPI defaults). */
type SessionStartBody = Pick<SessionStartReq, "deck_id"> & Partial<Omit<SessionStartReq, "deck_id">>;

type SessionAnswerBody = Pick<SessionAnswerReq, "card_id"> & Partial<Omit<SessionAnswerReq, "card_id">>;

export type LearnProgress = {
  mastered_count: number;
  batch_total: number;
  retries: number;
  answers: number;
};

export type LearnSummary = LearnProgress & {
  duration_ms?: number;
};

export type TestProgress = {
  answered: number;
  total: number;
  correct_count: number;
  current_index: number;
};

export type TestQuestion = {
  question_type: "pick_meaning" | "pick_reading" | "true_false" | string;
  prompt: string;
  choices: string[];
};

export type TestMistake = {
  card_id: string;
  question_type: string;
  prompt: string;
  choices: string[];
  selected_option: number;
  correct_index: number;
  correct: boolean;
};

export type TestSummary = {
  total: number;
  correct_count: number;
  percent: number;
  mistakes: TestMistake[];
  answers?: TestMistake[];
  duration_ms?: number;
};

/** Response shapes are not yet in the OpenAPI schema (routes return untyped dicts). */
export type SessionStartResponse = {
  session_id: string;
  mode?: "learn" | "test" | "mixed" | string;
  deck: { id: string; name: string };
  due_now: number;
  due_today: number;
  new_available: number;
  new_limit: number;
  estimated_minutes: number;
  leech_count?: number;
  daily_goal_reviews?: number | null;
  reviews_done_today?: number;
  streak_days?: number;
  batch_size?: number;
  batch_total?: number;
  mastered_count?: number;
  question_count?: number;
  total?: number;
  correct_count?: number;
  answered?: number;
};

export async function startSession(
  deckId: string,
  options?: {
    catch_up?: boolean;
    include_listening?: boolean;
    starred_only?: boolean;
    mode?: "mixed" | "learn" | "test";
    batch_size?: number;
    question_count?: number;
  },
): Promise<SessionStartResponse> {
  const body: SessionStartBody = {
    deck_id: deckId,
    mode: options?.mode ?? "mixed",
    ...(options?.catch_up === true && { catch_up: true }),
    ...(options?.include_listening === false && { include_listening: false }),
    ...(options?.starred_only === true && { starred_only: true }),
    ...(options?.mode === "learn" && options.batch_size != null && { batch_size: options.batch_size }),
    ...(options?.mode === "test" && options.question_count != null && { question_count: options.question_count }),
  };
  const res = await fetch(
    "/api/sessions/start",
    apiFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data?.detail ?? `start session failed: ${res.status}`);
  return data as SessionStartResponse;
}

export type SessionCard = {
  id: string;
  note_id: string;
  deck_id: string;
  card_type: string;
  front_template?: string | null;
  back_template?: string | null;
  tags_json?: string | null;
  created_at: string;
  due_at?: string;
  stability?: number;
  difficulty?: number;
  lapses?: number;
  reps?: number;
  avg_time_ms?: number;
  streak?: number;
  leech_flag?: number;
};

export type NextCardResponse =
  | { kind: "done"; learn_summary?: LearnSummary; test_summary?: TestSummary }
  | {
      kind: "due" | "new" | "learning";
      new_remaining: number;
      card: SessionCard;
      presentation_defaults?: { furigana_mode?: string };
    }
  | {
      kind: "learn";
      card: SessionCard;
      learn_progress: LearnProgress;
      presentation_defaults?: { furigana_mode?: string };
    }
  | {
      kind: "test";
      card: SessionCard;
      question: TestQuestion;
      test_progress: TestProgress;
      presentation_defaults?: { furigana_mode?: string };
    };

export async function nextCard(sessionId: string, options?: { label?: string | null }): Promise<NextCardResponse> {
  const params = new URLSearchParams();
  const label: NextCardQuery["label"] = options?.label?.trim() || undefined;
  if (label) {
    params.set("label", label);
  }
  const qs = params.toString();
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/next${qs ? `?${params.toString()}` : ""}`,
    apiFetchInit(),
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data?.detail ?? `next failed: ${res.status}`);
  return data as NextCardResponse;
}

export type WriteMatch = "correct" | "partial" | "wrong";

export type AnswerCardResponse = {
  ok?: boolean;
  card_id: string;
  rating: string;
  know?: boolean;
  mode?: string;
  learn_progress?: LearnProgress;
  learn_summary?: LearnSummary;
  session_complete?: boolean;
  next_due_at?: string;
  stability?: number;
  difficulty?: number;
  answer_submitted_total?: number;
  match?: WriteMatch;
  expected_answer?: string;
  correct?: boolean;
  correct_index?: number;
  selected_option?: number;
  choices?: string[];
  test_progress?: TestProgress;
  test_summary?: TestSummary;
  [key: string]: unknown;
};

export async function answerCard(
  sessionId: string,
  cardId: string,
  rating: "again" | "hard" | "good" | "easy",
  timeMs: number,
  hintsUsed: number,
  options?: { know?: boolean; typed_answer?: string; selected_option?: number },
): Promise<AnswerCardResponse> {
  const url = `/api/sessions/${encodeURIComponent(sessionId)}/answer`;
  const body: SessionAnswerBody = {
    card_id: cardId,
    time_ms: timeMs,
    hints_used: hintsUsed,
  };
  if (options?.selected_option !== undefined) {
    body.selected_option = options.selected_option;
  } else if (options?.typed_answer !== undefined) {
    body.typed_answer = options.typed_answer;
  } else {
    body.rating = rating;
  }
  if (options?.know !== undefined) {
    body.know = options.know;
  }
  if (isDev() && typeof window !== "undefined" && typeof console.debug === "function") {
    console.debug("[answerCard] POST", url, body);
  }
  const res = await fetch(
    url,
    apiFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  const data = await res.json();
  if (!res.ok) throw new Error((data as { detail?: string })?.detail ?? `answer failed: ${res.status}`);
  if (isDev() && typeof window !== "undefined" && typeof console.debug === "function") {
    console.debug("[answerCard] OK", res.status, data);
  }
  return data as AnswerCardResponse;
}
