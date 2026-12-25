import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { GravityGame } from "./GravityGame";

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api")>();
  return {
    ...actual,
    fetchDeckCards: vi.fn(),
  };
});

import { fetchDeckCards } from "../api";

const fetchDeckCardsMock = vi.mocked(fetchDeckCards);

function vocabCard(id: string, word: string, meaning: string, reading = "") {
  return {
    id,
    note_id: `n-${id}`,
    deck_id: "deck-1",
    card_type: "vocab_recognition",
    front_template: JSON.stringify({ word, reading_kana: reading }),
    back_template: JSON.stringify({ word, meaning, reading_kana: reading }),
    created_at: "2020-01-01T00:00:00Z",
  };
}

describe("GravityGame", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((cb: FrameRequestCallback) => {
        return window.setTimeout(() => cb(performance.now()), 16) as unknown as number;
      }),
    );
    vi.stubGlobal(
      "cancelAnimationFrame",
      vi.fn((id: number) => {
        window.clearTimeout(id);
      }),
    );
    fetchDeckCardsMock.mockResolvedValue({
      cards: [
        vocabCard("1", "犬", "dog", "いぬ"),
        vocabCard("2", "猫", "cat", "ねこ"),
        vocabCard("3", "鳥", "bird", "とり"),
      ],
      counts_by_type: {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("loads playfield and focuses the answer input", async () => {
    render(<GravityGame deckId="deck-1" speed="normal" onEnd={vi.fn()} />);
    expect(screen.getByText(/loading gravity/i)).toBeInTheDocument();
    await waitFor(() => screen.getByRole("region", { name: /gravity game/i }));
    const input = screen.getByRole("textbox", { name: /type reading or meaning/i });
    expect(input).toBeInTheDocument();
    expect(screen.getByText(/lives/i).textContent).toMatch(/3/);
  });

  it("removes a falling term and adds score on correct answer", async () => {
    render(<GravityGame deckId="deck-1" speed="slow" onEnd={vi.fn()} />);
    await waitFor(() => screen.getByRole("region", { name: /gravity game/i }));

    // Drive the animation loop until a term appears
    await waitFor(
      () => {
        expect(document.querySelectorAll(".gravityTerm").length).toBeGreaterThan(0);
      },
      { timeout: 3000 },
    );

    const prompt = document.querySelector(".gravityTerm")!.textContent!;
    const answerByPrompt: Record<string, string> = {
      犬: "dog",
      猫: "cat",
      鳥: "bird",
    };
    const answer = answerByPrompt[prompt];
    expect(answer).toBeTruthy();

    const input = screen.getByRole("textbox", { name: /type reading or meaning/i });
    await act(async () => {
      fireEvent.change(input, { target: { value: answer } });
      fireEvent.submit(input.closest("form")!);
    });

    await waitFor(() => {
      expect(screen.getByText(/score/i).textContent).toMatch(/[1-9]/);
      expect(screen.getByText(/cleared/i).textContent).toMatch(/1/);
    });
  });

  it("shows error when no usable cards", async () => {
    fetchDeckCardsMock.mockResolvedValueOnce({ cards: [], counts_by_type: {} });
    render(<GravityGame deckId="deck-1" speed="normal" onEnd={vi.fn()} />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(/need at least 1 card/i)).toBeInTheDocument();
  });

  it("calls onEnd from Done on error", async () => {
    fetchDeckCardsMock.mockResolvedValueOnce({ cards: [], counts_by_type: {} });
    const onEnd = vi.fn();
    render(<GravityGame deckId="deck-1" speed="normal" onEnd={onEnd} />);
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: /^done$/i }));
    expect(onEnd).toHaveBeenCalled();
  });
});
