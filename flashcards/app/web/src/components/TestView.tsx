import React, { useState } from "react";
import type { TestProgress, TestQuestion, TestSummary } from "../api/sessions";

export type TestFeedback = {
  correct: boolean;
  correct_index: number;
  selected_option: number;
  choices: string[];
};

export type TestViewProps = {
  question: TestQuestion;
  progress: TestProgress;
  cardId: string;
  busy: boolean;
  feedback: TestFeedback | null;
  onSubmit: (selectedOption: number) => void;
  onContinue: () => void;
};

export function TestView({
  question,
  progress,
  cardId,
  busy,
  feedback,
  onSubmit,
  onContinue,
}: TestViewProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const questionKey = `${cardId}:${progress.current_index}:${question.prompt}`;

  // Reset selection when the question changes (keyed remount via parent is also fine)
  React.useEffect(() => {
    setSelected(null);
  }, [questionKey]);

  const showFeedback = feedback != null;

  return (
    <div className="testView" role="region" aria-label="Test question">
      <div className="testProgressLabel" aria-live="polite">
        Question <strong>{Math.min(progress.current_index + 1, progress.total)}</strong> / {progress.total}
        {progress.answered > 0 ? (
          <span className="muted"> · {progress.correct_count} correct</span>
        ) : null}
      </div>
      <progress
        className="sessionProgressNative"
        value={progress.answered}
        max={progress.total || 1}
        aria-label="Test progress"
      />

      <div className="testPrompt">{question.prompt}</div>
      <div className="muted testQuestionType">{question.question_type.replace(/_/g, " ")}</div>

      <fieldset className="testChoices" disabled={busy || showFeedback}>
        <legend className="sr-only">Answer choices</legend>
        {question.choices.map((choice, idx) => {
          const isSelected = selected === idx;
          let feedbackClass = "";
          if (showFeedback && feedback) {
            if (idx === feedback.correct_index) feedbackClass = "testChoice-correct";
            else if (idx === feedback.selected_option && !feedback.correct) feedbackClass = "testChoice-wrong";
          }
          return (
            <label key={`${idx}-${choice}`} className={`testChoice ${feedbackClass}`.trim()}>
              <input
                type="radio"
                name="testChoice"
                value={idx}
                checked={isSelected}
                onChange={() => setSelected(idx)}
                disabled={busy || showFeedback}
              />
              <span>{choice}</span>
            </label>
          );
        })}
      </fieldset>

      {showFeedback && feedback ? (
        <div
          className={`testFeedback ${feedback.correct ? "testFeedback-correct" : "testFeedback-wrong"}`}
          role="status"
        >
          <div className="testFeedbackTitle">{feedback.correct ? "Correct" : "Incorrect"}</div>
          {!feedback.correct ? (
            <div className="testFeedbackExpected">
              Answer: {feedback.choices[feedback.correct_index]}
            </div>
          ) : null}
          <button
            type="button"
            className="button buttonPrimary"
            onClick={onContinue}
            disabled={busy}
          >
            Continue
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="button buttonPrimary"
          disabled={busy || selected == null}
          onClick={() => {
            if (selected != null) onSubmit(selected);
          }}
        >
          Check
        </button>
      )}
    </div>
  );
}

export type TestResultsProps = {
  summary: TestSummary;
  onEnd: () => void;
};

export function TestResults({ summary, onEnd }: TestResultsProps) {
  return (
    <div className="sessionSummary testResults" role="status" aria-label="Test complete">
      <div className="sessionSummaryTitle">Test complete</div>
      <ul className="sessionSummaryStats">
        <li>
          <strong>{summary.correct_count}</strong> / {summary.total} correct
        </li>
        <li>
          <strong>{summary.percent}%</strong> score
        </li>
        <li>
          <strong>{summary.mistakes.length}</strong> mistakes
        </li>
      </ul>
      {summary.mistakes.length > 0 ? (
        <div className="testMistakes">
          <div className="testMistakesTitle">Review mistakes</div>
          <ul className="testMistakesList">
            {summary.mistakes.map((m, i) => (
              <li key={`${m.card_id}-${i}`} className="testMistakeItem">
                <div className="testMistakePrompt">{m.prompt}</div>
                <div className="muted">
                  Your answer: {m.choices[m.selected_option] ?? "—"}
                </div>
                <div>
                  Correct: <strong>{m.choices[m.correct_index] ?? "—"}</strong>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <button type="button" className="button buttonPrimary" onClick={onEnd}>
        Done
      </button>
    </div>
  );
}
