import { describe, expect, it } from "vitest";
import {
  clampFlashcardIndex,
  filterCardsByLabel,
  nextFlashcardIndex,
  parseCardTags,
  prepareFlashcardDeck,
  prevFlashcardIndex,
  type FlashcardInput,
} from "./flashcardsBrowse";

function card(id: string, tags: string[] = []): FlashcardInput {
  return {
    id,
    note_id: `n-${id}`,
    deck_id: "d1",
    card_type: "vocab_meaning_recognition",
    front_template: JSON.stringify({ word: id }),
    back_template: JSON.stringify({ meaning: "m" }),
    tags_json: JSON.stringify(tags),
    created_at: "2024-01-01T00:00:00Z",
  };
}

describe("parseCardTags", () => {
  it("parses a JSON array of strings", () => {
    expect(parseCardTags('["label:Food","label:verb"]')).toEqual(["label:Food", "label:verb"]);
  });

  it("returns empty for missing or invalid JSON", () => {
    expect(parseCardTags(null)).toEqual([]);
    expect(parseCardTags(undefined)).toEqual([]);
    expect(parseCardTags("not-json")).toEqual([]);
    expect(parseCardTags("{}")).toEqual([]);
  });
});

describe("filterCardsByLabel", () => {
  const cards = [card("a", ["label:Food"]), card("b", ["label:verb"]), card("c", ["label:Food", "label:verb"])];

  it("returns all cards when label is empty", () => {
    expect(filterCardsByLabel(cards, null).map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(filterCardsByLabel(cards, "  ").map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps only cards with the exact label tag", () => {
    expect(filterCardsByLabel(cards, "label:Food").map((c) => c.id)).toEqual(["a", "c"]);
  });
});

describe("prepareFlashcardDeck", () => {
  it("preserves order when shuffle is false", () => {
    const cards = [card("a"), card("b"), card("c")];
    expect(prepareFlashcardDeck(cards, { shuffle: false }).map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("shuffles when requested", () => {
    const cards = [card("a"), card("b"), card("c"), card("d")];
    // Always pick j=0 in Fisher–Yates → rotates left by one.
    const rng = () => 0;
    const shuffled = prepareFlashcardDeck(cards, { shuffle: true, rng });
    expect(shuffled.map((c) => c.id)).toEqual(["b", "c", "d", "a"]);
  });

  it("filters by label then shuffles", () => {
    const cards = [card("a", ["label:Food"]), card("b", ["label:verb"]), card("c", ["label:Food"])];
    const prepared = prepareFlashcardDeck(cards, { shuffle: false, label: "label:Food" });
    expect(prepared.map((c) => c.id)).toEqual(["a", "c"]);
  });
});

describe("flashcard index navigation", () => {
  it("clamps index to valid range", () => {
    expect(clampFlashcardIndex(-1, 5)).toBe(0);
    expect(clampFlashcardIndex(0, 5)).toBe(0);
    expect(clampFlashcardIndex(4, 5)).toBe(4);
    expect(clampFlashcardIndex(99, 5)).toBe(4);
    expect(clampFlashcardIndex(0, 0)).toBe(0);
  });

  it("moves prev/next without wrapping", () => {
    expect(nextFlashcardIndex(0, 3)).toBe(1);
    expect(nextFlashcardIndex(2, 3)).toBe(2);
    expect(prevFlashcardIndex(2, 3)).toBe(1);
    expect(prevFlashcardIndex(0, 3)).toBe(0);
    expect(nextFlashcardIndex(0, 0)).toBe(0);
    expect(prevFlashcardIndex(0, 0)).toBe(0);
  });
});
