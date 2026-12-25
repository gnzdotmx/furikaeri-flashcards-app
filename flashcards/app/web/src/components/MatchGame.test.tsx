import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { MatchGame } from "./MatchGame";

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api")>();
  return {
    ...actual,
    fetchDeckCards: vi.fn(),
  };
});

import { fetchDeckCards } from "../api";

const fetchDeckCardsMock = vi.mocked(fetchDeckCards);

function vocabCard(id: string, word: string, meaning: string) {
  return {
    id,
    note_id: `n-${id}`,
    deck_id: "deck-1",
    card_type: "vocab_recognition",
    front_template: JSON.stringify({ word }),
    back_template: JSON.stringify({ word, meaning }),
    created_at: "2020-01-01T00:00:00Z",
  };
}

describe("MatchGame", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchDeckCardsMock.mockResolvedValue({
      cards: [
        vocabCard("1", "犬", "dog"),
        vocabCard("2", "猫", "cat"),
        vocabCard("3", "鳥", "bird"),
        vocabCard("4", "魚", "fish"),
        vocabCard("5", "馬", "horse"),
        vocabCard("6", "牛", "cow"),
      ],
      counts_by_type: {},
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("renders a board of term and definition tiles", async () => {
    render(<MatchGame deckId="deck-1" pairCount={6} onEnd={vi.fn()} />);
    expect(screen.getByText(/loading match board/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("region", { name: /match game/i })).toBeInTheDocument();
    });
    const tiles = screen.getAllByRole("button", { name: /^(term|definition):/i });
    expect(tiles).toHaveLength(12);
    expect(screen.getByText(/mistakes/i)).toBeInTheDocument();
    expect(screen.getByText(/time/i)).toBeInTheDocument();
  });

  it("locks correct matches and keeps them visible", async () => {
    render(<MatchGame deckId="deck-1" pairCount={6} onEnd={vi.fn()} />);
    await waitFor(() => screen.getByRole("region", { name: /match game/i }));

    fireEvent.click(screen.getByRole("button", { name: /^term: 犬$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^definition: dog$/i }));

    const term = screen.getByRole("button", { name: /term: 犬, matched/i });
    const def = screen.getByRole("button", { name: /definition: dog, matched/i });
    expect(term).toBeDisabled();
    expect(def).toBeDisabled();
    expect(screen.getByText(/matched/i).textContent).toMatch(/1\s*\/\s*6/);
  });

  it("counts mistakes on incorrect pairs and flips them back", async () => {
    render(<MatchGame deckId="deck-1" pairCount={6} onEnd={vi.fn()} />);
    await waitFor(() => screen.getByRole("region", { name: /match game/i }));

    fireEvent.click(screen.getByRole("button", { name: /^term: 犬$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^definition: cat$/i }));

    expect(screen.getByText(/mistakes/i).textContent).toMatch(/1/);
    const mismatchTiles = document.querySelectorAll(".matchTile-mismatch");
    expect(mismatchTiles.length).toBe(2);

    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(document.querySelectorAll(".matchTile-mismatch")).toHaveLength(0);
    expect(screen.getByRole("button", { name: /^term: 犬$/i })).not.toBeDisabled();
  });

  it("stops the timer and shows completion when all pairs match", async () => {
    fetchDeckCardsMock.mockResolvedValue({
      cards: [vocabCard("1", "犬", "dog"), vocabCard("2", "猫", "cat")],
      counts_by_type: {},
    });
    const onEnd = vi.fn();
    render(<MatchGame deckId="deck-1" pairCount={6} onEnd={onEnd} />);
    await waitFor(() => screen.getByRole("region", { name: /match game/i }));

    fireEvent.click(screen.getByRole("button", { name: /^term: 犬$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^definition: dog$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^term: 猫$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^definition: cat$/i }));

    expect(screen.getByText(/match complete/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /play again/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^done$/i }));
    expect(onEnd).toHaveBeenCalled();
  });

  it("shows an error when fewer than two usable pairs exist", async () => {
    fetchDeckCardsMock.mockResolvedValue({
      cards: [vocabCard("1", "犬", "dog")],
      counts_by_type: {},
    });
    render(<MatchGame deckId="deck-1" pairCount={6} onEnd={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/at least 2 cards/i);
    });
  });
});
