import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { StudyModePicker } from "./StudyModePicker";

describe("StudyModePicker", () => {
  const baseProps = {
    learnBatchSize: 10,
    onLearnBatchSizeChange: vi.fn(),
    testQuestionCount: 20,
    onTestQuestionCountChange: vi.fn(),
    matchPairCount: 6 as const,
    onMatchPairCountChange: vi.fn(),
    flashcardsShuffle: false,
    onFlashcardsShuffleChange: vi.fn(),
    gravitySpeed: "normal" as const,
    onGravitySpeedChange: vi.fn(),
  };

  it("renders a mode grid with name and description for each mode", () => {
    render(
      <StudyModePicker
        studyMode="review"
        onStudyModeChange={vi.fn()}
        {...baseProps}
      />,
    );
    expect(screen.getByRole("radiogroup", { name: /study mode/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^review$/i })).toBeInTheDocument();
    expect(screen.getByText(/spaced repetition/i)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^learn$/i })).toBeInTheDocument();
    expect(screen.getByText(/master a fixed batch/i)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^write$/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^test$/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^match$/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^flashcards$/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^gravity$/i })).toBeInTheDocument();
  });

  it("marks the selected mode as checked", () => {
    render(
      <StudyModePicker
        studyMode="learn"
        onStudyModeChange={vi.fn()}
        {...baseProps}
      />,
    );
    expect(screen.getByRole("radio", { name: /^learn$/i })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /^review$/i })).toHaveAttribute("aria-checked", "false");
  });

  it("calls onStudyModeChange when Learn is selected", () => {
    const onStudyModeChange = vi.fn();
    render(
      <StudyModePicker
        studyMode="review"
        onStudyModeChange={onStudyModeChange}
        {...baseProps}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /^learn$/i }));
    expect(onStudyModeChange).toHaveBeenCalledWith("learn");
  });

  it("calls onStudyModeChange when Write is selected", () => {
    const onStudyModeChange = vi.fn();
    render(
      <StudyModePicker
        studyMode="review"
        onStudyModeChange={onStudyModeChange}
        {...baseProps}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /^write$/i }));
    expect(onStudyModeChange).toHaveBeenCalledWith("write");
  });

  it("calls onStudyModeChange when Test is selected", () => {
    const onStudyModeChange = vi.fn();
    render(
      <StudyModePicker
        studyMode="review"
        onStudyModeChange={onStudyModeChange}
        {...baseProps}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /^test$/i }));
    expect(onStudyModeChange).toHaveBeenCalledWith("test");
  });

  it("shows batch size options in learn mode", () => {
    render(
      <StudyModePicker
        studyMode="learn"
        onStudyModeChange={vi.fn()}
        {...baseProps}
        learnBatchSize={15}
      />,
    );
    const select = screen.getByRole("combobox", { name: /learn batch size/i }) as HTMLSelectElement;
    expect(select.value).toBe("15");
    expect(screen.getByRole("option", { name: "20" })).toBeInTheDocument();
  });

  it("shows question count in test mode", () => {
    render(
      <StudyModePicker
        studyMode="test"
        onStudyModeChange={vi.fn()}
        {...baseProps}
        testQuestionCount={20}
      />,
    );
    const select = screen.getByRole("combobox", { name: /test question count/i }) as HTMLSelectElement;
    expect(select.value).toBe("20");
    expect(screen.getByText(/multiple choice and true\/false quiz\. score shown/i)).toBeInTheDocument();
  });

  it("shows write mode hint", () => {
    render(
      <StudyModePicker
        studyMode="write"
        onStudyModeChange={vi.fn()}
        {...baseProps}
      />,
    );
    expect(screen.getByText(/type the answer \(meaning or reading\)/i)).toBeInTheDocument();
  });

  it("calls onStudyModeChange when Match is selected", () => {
    const onStudyModeChange = vi.fn();
    render(
      <StudyModePicker
        studyMode="review"
        onStudyModeChange={onStudyModeChange}
        {...baseProps}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /^match$/i }));
    expect(onStudyModeChange).toHaveBeenCalledWith("match");
  });

  it("shows pair count in match mode", () => {
    render(
      <StudyModePicker
        studyMode="match"
        onStudyModeChange={vi.fn()}
        {...baseProps}
        matchPairCount={8}
      />,
    );
    const select = screen.getByRole("combobox", { name: /match pair count/i }) as HTMLSelectElement;
    expect(select.value).toBe("8");
    expect(screen.getByText(/match terms to definitions as quickly/i)).toBeInTheDocument();
  });

  it("calls onStudyModeChange when Flashcards is selected", () => {
    const onStudyModeChange = vi.fn();
    render(
      <StudyModePicker
        studyMode="review"
        onStudyModeChange={onStudyModeChange}
        {...baseProps}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /^flashcards$/i }));
    expect(onStudyModeChange).toHaveBeenCalledWith("flashcards");
  });

  it("shows shuffle checkbox in flashcards mode", () => {
    const onFlashcardsShuffleChange = vi.fn();
    render(
      <StudyModePicker
        studyMode="flashcards"
        onStudyModeChange={vi.fn()}
        {...baseProps}
        flashcardsShuffle={true}
        onFlashcardsShuffleChange={onFlashcardsShuffleChange}
      />,
    );
    const shuffle = screen.getByRole("checkbox", { name: /shuffle flashcards/i });
    expect(shuffle).toBeChecked();
    fireEvent.click(shuffle);
    expect(onFlashcardsShuffleChange).toHaveBeenCalledWith(false);
    expect(screen.getByText(/flip through the deck with previous \/ next\. optional label/i)).toBeInTheDocument();
  });

  it("calls onStudyModeChange when Gravity is selected", () => {
    const onStudyModeChange = vi.fn();
    render(
      <StudyModePicker
        studyMode="review"
        onStudyModeChange={onStudyModeChange}
        {...baseProps}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: /^gravity$/i }));
    expect(onStudyModeChange).toHaveBeenCalledWith("gravity");
  });

  it("shows speed options in gravity mode", () => {
    render(
      <StudyModePicker
        studyMode="gravity"
        onStudyModeChange={vi.fn()}
        {...baseProps}
        gravitySpeed="fast"
      />,
    );
    const select = screen.getByRole("combobox", { name: /gravity speed/i }) as HTMLSelectElement;
    expect(select.value).toBe("fast");
    expect(screen.getByText(/type the reading or meaning before terms hit/i)).toBeInTheDocument();
  });
});
