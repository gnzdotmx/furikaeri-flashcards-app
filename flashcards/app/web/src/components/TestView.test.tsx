import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { TestResults, TestView } from "./TestView";

const question = {
  question_type: "pick_meaning" as const,
  prompt: 'What does 「食べる」 mean?',
  choices: ["to eat", "to drink", "to sleep", "to run"],
};

const progress = {
  answered: 0,
  total: 5,
  correct_count: 0,
  current_index: 0,
};

describe("TestView", () => {
  it("submits selected radio option", () => {
    const onSubmit = vi.fn();
    render(
      <TestView
        question={question}
        progress={progress}
        cardId="c1"
        busy={false}
        feedback={null}
        onSubmit={onSubmit}
        onContinue={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText(/to drink/i));
    fireEvent.click(screen.getByRole("button", { name: /check/i }));
    expect(onSubmit).toHaveBeenCalledWith(1);
  });

  it("shows feedback and continue after answer", () => {
    const onContinue = vi.fn();
    render(
      <TestView
        question={question}
        progress={{ ...progress, answered: 1, correct_count: 0 }}
        cardId="c1"
        busy={false}
        feedback={{
          correct: false,
          correct_index: 0,
          selected_option: 1,
          choices: question.choices,
        }}
        onSubmit={vi.fn()}
        onContinue={onContinue}
      />,
    );
    expect(screen.getByText(/incorrect/i)).toBeInTheDocument();
    expect(screen.getByText(/answer: to eat/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(onContinue).toHaveBeenCalled();
  });
});

describe("TestResults", () => {
  it("renders score and mistakes", () => {
    const onEnd = vi.fn();
    render(
      <TestResults
        summary={{
          total: 2,
          correct_count: 1,
          percent: 50,
          mistakes: [
            {
              card_id: "c2",
              question_type: "pick_meaning",
              prompt: "What does X mean?",
              choices: ["a", "b"],
              selected_option: 1,
              correct_index: 0,
              correct: false,
            },
          ],
          answers: [],
        }}
        onEnd={onEnd}
      />,
    );
    expect(screen.getByText(/test complete/i)).toBeInTheDocument();
    expect(screen.getByText(/50%/i)).toBeInTheDocument();
    expect(screen.getByText(/review mistakes/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /done/i }));
    expect(onEnd).toHaveBeenCalled();
  });
});
