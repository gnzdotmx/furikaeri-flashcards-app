import React from "react";
import { GRAVITY_SPEEDS, type GravitySpeed } from "../utils/gravityGame";
import { MATCH_PAIR_COUNTS, type MatchPairCount } from "../utils/matchGame";

export type StudyMode = "review" | "learn" | "write" | "test" | "match" | "flashcards" | "gravity";

const BATCH_SIZES = [10, 15, 20] as const;
const QUESTION_COUNTS = [10, 20, 50] as const;

type ModeDef = {
  id: StudyMode;
  name: string;
  description: string;
  available: boolean;
  icon: React.ReactNode;
};

const MODE_DEFS: ModeDef[] = [
  {
    id: "review",
    name: "Review",
    description: "Spaced repetition with Again / Hard / Good / Easy.",
    available: true,
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 2a10 10 0 1 0 10 10h-2a8 8 0 1 1-2.34-5.66L15 9h7V2l-2.76 2.76A9.96 9.96 0 0 0 12 2z"
        />
      </svg>
    ),
  },
  {
    id: "learn",
    name: "Learn",
    description: "Master a fixed batch until every card is known once.",
    available: true,
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 3 1 9l11 6 9-4.91V17h2V9L12 3zm0 12.99L4.74 12 12 8.01 19.26 12 12 15.99zM4 18.5l8 4.5 8-4.5V16l-8 4.5L4 16v2.5z"
        />
      </svg>
    ),
  },
  {
    id: "write",
    name: "Write",
    description: "Type the answer; fuzzy match grades you.",
    available: true,
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"
        />
      </svg>
    ),
  },
  {
    id: "test",
    name: "Test",
    description: "Multiple choice and true/false quiz with a score.",
    available: true,
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M7 2h10a2 2 0 0 1 2 2v16l-7-3-7 3V4a2 2 0 0 1 2-2zm2 5v2h6V7H9zm0 4v2h6v-2H9zm0 4v2h4v-2H9z"
        />
      </svg>
    ),
  },
  {
    id: "match",
    name: "Match",
    description: "Match terms to definitions against the clock.",
    available: true,
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm9 0h7v7h-7v-7z"
        />
      </svg>
    ),
  },
  {
    id: "flashcards",
    name: "Flashcards",
    description: "Flip through the deck with Previous / Next.",
    available: true,
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M3 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v12H5a2 2 0 0 1-2-2V5zm4 14h12a2 2 0 0 0 2-2V7h-2v10H7v2z"
        />
      </svg>
    ),
  },
  {
    id: "gravity",
    name: "Gravity",
    description: "Type answers before falling terms hit the bottom.",
    available: true,
    icon: (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 2 6 10h4v6h4v-6h4L12 2zm-7 18h14v2H5v-2z"
        />
      </svg>
    ),
  },
];

export type StudyModePickerProps = {
  studyMode: StudyMode;
  onStudyModeChange: (mode: StudyMode) => void;
  learnBatchSize: number;
  onLearnBatchSizeChange: (size: number) => void;
  testQuestionCount: number;
  onTestQuestionCountChange: (count: number) => void;
  matchPairCount: MatchPairCount;
  onMatchPairCountChange: (count: MatchPairCount) => void;
  flashcardsShuffle: boolean;
  onFlashcardsShuffleChange: (shuffle: boolean) => void;
  gravitySpeed: GravitySpeed;
  onGravitySpeedChange: (speed: GravitySpeed) => void;
  disabled?: boolean;
};

export function StudyModePicker({
  studyMode,
  onStudyModeChange,
  learnBatchSize,
  onLearnBatchSizeChange,
  testQuestionCount,
  onTestQuestionCountChange,
  matchPairCount,
  onMatchPairCountChange,
  flashcardsShuffle,
  onFlashcardsShuffleChange,
  gravitySpeed,
  onGravitySpeedChange,
  disabled = false,
}: StudyModePickerProps) {
  return (
    <div className="studyModePicker" aria-label="Study mode">
      <span className="settingsLabel">Choose a study mode</span>
      <div className="studyModeGrid" role="radiogroup" aria-label="Study mode">
        {MODE_DEFS.map((mode) => {
          const selected = studyMode === mode.id;
          const comingSoon = !mode.available;
          return (
            <button
              key={mode.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={mode.name}
              className={`studyModeCard${selected ? " isSelected" : ""}${comingSoon ? " isDisabled" : ""}`}
              disabled={disabled || comingSoon}
              onClick={() => {
                if (!comingSoon) onStudyModeChange(mode.id);
              }}
            >
              <span className="studyModeCardIcon">{mode.icon}</span>
              <span className="studyModeCardName">
                {mode.name}
                {comingSoon ? <span className="studyModeComingSoon">Coming soon</span> : null}
              </span>
              <span className="studyModeCardDesc">{mode.description}</span>
            </button>
          );
        })}
      </div>
      {studyMode === "learn" ? (
        <label className="label studyModeBatch">
          Batch size
          <select
            className="input"
            value={learnBatchSize}
            onChange={(e) => onLearnBatchSizeChange(Number(e.target.value))}
            disabled={disabled}
            aria-label="Learn batch size"
          >
            {BATCH_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {studyMode === "test" ? (
        <label className="label studyModeBatch">
          Questions
          <select
            className="input"
            value={testQuestionCount}
            onChange={(e) => onTestQuestionCountChange(Number(e.target.value))}
            disabled={disabled}
            aria-label="Test question count"
          >
            {QUESTION_COUNTS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {studyMode === "match" ? (
        <label className="label studyModeBatch">
          Pairs
          <select
            className="input"
            value={matchPairCount}
            onChange={(e) => onMatchPairCountChange(Number(e.target.value) as MatchPairCount)}
            disabled={disabled}
            aria-label="Match pair count"
          >
            {MATCH_PAIR_COUNTS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {studyMode === "flashcards" ? (
        <label className="settingsOption studyModeBatch">
          <input
            type="checkbox"
            checked={flashcardsShuffle}
            onChange={(e) => onFlashcardsShuffleChange(e.target.checked)}
            disabled={disabled}
            aria-label="Shuffle flashcards"
          />
          <span>Shuffle</span>
        </label>
      ) : null}
      {studyMode === "gravity" ? (
        <label className="label studyModeBatch">
          Speed
          <select
            className="input"
            value={gravitySpeed}
            onChange={(e) => onGravitySpeedChange(e.target.value as GravitySpeed)}
            disabled={disabled}
            aria-label="Gravity speed"
          >
            {GRAVITY_SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {studyMode === "review" ? (
        <p className="muted studyModeHint" role="note">
          Due and new cards scheduled with FSRS. Ratings update your intervals.
        </p>
      ) : null}
      {studyMode === "learn" ? (
        <p className="muted studyModeHint" role="note">
          Cycle wrong answers until the batch is mastered. Does not update SRS.
        </p>
      ) : null}
      {studyMode === "write" ? (
        <p className="muted studyModeHint" role="note">
          Type the answer (meaning or reading). Correct → Good, close → Hard, wrong → Again.
        </p>
      ) : null}
      {studyMode === "test" ? (
        <p className="muted studyModeHint" role="note">
          Multiple choice and true/false quiz. Score shown at the end (does not update SRS).
        </p>
      ) : null}
      {studyMode === "match" ? (
        <p className="muted studyModeHint" role="note">
          Match terms to definitions as quickly as you can. Timer and mistakes tracked (does not update SRS).
        </p>
      ) : null}
      {studyMode === "flashcards" ? (
        <p className="muted studyModeHint" role="note">
          Flip through the deck with Previous / Next. Optional label filter above. Does not update SRS.
        </p>
      ) : null}
      {studyMode === "gravity" ? (
        <p className="muted studyModeHint" role="note">
          Type the reading or meaning before terms hit the bottom. Lives and score tracked (does not update SRS).
        </p>
      ) : null}
    </div>
  );
}
