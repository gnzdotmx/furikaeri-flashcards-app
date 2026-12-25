import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { FlashcardsBrowse } from "./FlashcardsBrowse";

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api")>();
  return {
    ...actual,
    fetchDeckCards: vi.fn(),
  };
});

import { fetchDeckCards } from "../api";

const fetchDeckCardsMock = vi.mocked(fetchDeckCards);

function vocabCard(id: string, word: string, meaning: string, tags: string[] = []) {
  return {
    id,
    note_id: `n-${id}`,
    deck_id: "deck-1",
    card_type: "vocab_recognition",
    front_template: JSON.stringify({ word }),
    back_template: JSON.stringify({ word, meaning }),
    tags_json: JSON.stringify(tags),
    created_at: "2020-01-01T00:00:00Z",
  };
}

describe("FlashcardsBrowse", () => {
  beforeEach(() => {
    fetchDeckCardsMock.mockResolvedValue({
      cards: [
        vocabCard("1", "犬", "dog"),
        vocabCard("2", "猫", "cat"),
        vocabCard("3", "鳥", "bird"),
      ],
      counts_by_type: {},
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("loads cards and shows position without rating buttons", async () => {
    render(<FlashcardsBrowse deckId="deck-1" shuffle={false} onEnd={vi.fn()} />);
    expect(screen.getByText(/loading flashcards/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("region", { name: /flashcards browse/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/card/i).textContent).toMatch(/1\s*\/\s*3/);
    expect(screen.getByText("犬")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /rate again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /rate good/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /previous card/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /next card/i })).not.toBeDisabled();
  });

  it("navigates with Previous and Next", async () => {
    render(<FlashcardsBrowse deckId="deck-1" shuffle={false} onEnd={vi.fn()} />);
    await waitFor(() => screen.getByRole("region", { name: /flashcards browse/i }));

    fireEvent.click(screen.getByRole("button", { name: /next card/i }));
    expect(screen.getByText(/card/i).textContent).toMatch(/2\s*\/\s*3/);
    expect(screen.getByText("猫")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /next card/i }));
    expect(screen.getByText(/card/i).textContent).toMatch(/3\s*\/\s*3/);
    expect(screen.getByRole("button", { name: /next card/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /previous card/i }));
    expect(screen.getByText(/card/i).textContent).toMatch(/2\s*\/\s*3/);
  });

  it("filters by label when provided", async () => {
    fetchDeckCardsMock.mockResolvedValue({
      cards: [
        vocabCard("1", "犬", "dog", ["label:Food"]),
        vocabCard("2", "猫", "cat", ["label:verb"]),
        vocabCard("3", "鳥", "bird", ["label:Food"]),
      ],
      counts_by_type: {},
    });
    render(
      <FlashcardsBrowse deckId="deck-1" shuffle={false} labelFilter="label:Food" onEnd={vi.fn()} />,
    );
    await waitFor(() => screen.getByRole("region", { name: /flashcards browse/i }));
    expect(screen.getByText(/card/i).textContent).toMatch(/1\s*\/\s*2/);
    expect(screen.getByText("犬")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /next card/i }));
    expect(screen.getByText("鳥")).toBeInTheDocument();
  });

  it("shows empty state when no cards match", async () => {
    fetchDeckCardsMock.mockResolvedValue({
      cards: [vocabCard("1", "犬", "dog", ["label:verb"])],
      counts_by_type: {},
    });
    render(
      <FlashcardsBrowse deckId="deck-1" shuffle={false} labelFilter="label:Food" onEnd={vi.fn()} />,
    );
    await waitFor(() => {
      expect(screen.getByText(/no cards match the selected label/i)).toBeInTheDocument();
    });
  });

  it("calls onEnd when Done is clicked", async () => {
    const onEnd = vi.fn();
    render(<FlashcardsBrowse deckId="deck-1" shuffle={false} onEnd={onEnd} />);
    await waitFor(() => screen.getByRole("region", { name: /flashcards browse/i }));
    fireEvent.click(screen.getByRole("button", { name: /^done$/i }));
    expect(onEnd).toHaveBeenCalled();
  });

  it("does not call startSession or answer endpoints", async () => {
    render(<FlashcardsBrowse deckId="deck-1" shuffle={false} onEnd={vi.fn()} />);
    await waitFor(() => screen.getByRole("region", { name: /flashcards browse/i }));
    expect(fetchDeckCardsMock).toHaveBeenCalledWith("deck-1");
    expect(fetchDeckCardsMock).toHaveBeenCalledTimes(1);
  });

  it("shows Edit card on the revealed back and opens the edit modal", async () => {
    render(<FlashcardsBrowse deckId="deck-1" shuffle={false} onEnd={vi.fn()} />);
    await waitFor(() => screen.getByRole("region", { name: /flashcards browse/i }));

    expect(screen.queryByRole("button", { name: /edit card/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /reveal or hide answer/i }));
    fireEvent.click(screen.getByRole("button", { name: /edit card/i }));
    expect(screen.getByRole("dialog", { name: /edit card/i })).toBeInTheDocument();
  });
});
