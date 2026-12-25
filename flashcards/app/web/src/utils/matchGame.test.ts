import { describe, expect, it } from "vitest";
import {
  buildShuffledTiles,
  extractMatchPair,
  formatMatchTime,
  selectMatchPairs,
  shuffleCopy,
  tilesMatch,
  type MatchPair,
} from "./matchGame";

/** Deterministic RNG that cycles through a fixed sequence. */
function seqRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const v = values[i % values.length] ?? 0;
    i += 1;
    return v;
  };
}

function vocabCard(id: string, word: string, meaning: string, reading = "") {
  return {
    id,
    card_type: "vocab_recognition",
    front_template: JSON.stringify({ word, reading_kana: reading }),
    back_template: JSON.stringify({ word, meaning, reading_kana: reading }),
  };
}

describe("extractMatchPair", () => {
  it("extracts term and meaning from vocab card", () => {
    expect(extractMatchPair(vocabCard("c1", "勉強", "study", "べんきょう"))).toEqual({
      id: "c1",
      term: "勉強",
      definition: "study",
    });
  });

  it("falls back to reading when meaning is missing", () => {
    expect(
      extractMatchPair({
        id: "c2",
        card_type: "vocab_reading",
        front_template: JSON.stringify({ word: "犬" }),
        back_template: JSON.stringify({ reading_kana: "いぬ" }),
      }),
    ).toEqual({ id: "c2", term: "犬", definition: "いぬ" });
  });

  it("returns null for empty or self-pair cards", () => {
    expect(extractMatchPair({ id: "x", front_template: "{}", back_template: "{}" })).toBeNull();
    expect(
      extractMatchPair({
        id: "y",
        front_template: JSON.stringify({ word: "あ" }),
        back_template: JSON.stringify({ reading_kana: "あ" }),
      }),
    ).toBeNull();
  });

  it("uses kanji readings when present", () => {
    expect(
      extractMatchPair({
        id: "k1",
        card_type: "kanji_meaning",
        front_template: JSON.stringify({ kanji: "水" }),
        back_template: JSON.stringify({ meaning: "water", onyomi: "スイ", kunyomi: "みず" }),
      }),
    ).toEqual({ id: "k1", term: "水", definition: "water" });
  });
});

describe("selectMatchPairs", () => {
  it("returns up to count pairs and dedupes identical content", () => {
    const cards = [
      vocabCard("1", "猫", "cat"),
      vocabCard("2", "犬", "dog"),
      vocabCard("3", "猫", "cat"),
      vocabCard("4", "鳥", "bird"),
    ];
    const pairs = selectMatchPairs(cards, 8, () => 0);
    expect(pairs).toHaveLength(3);
    expect(new Set(pairs.map((p) => p.id)).size).toBe(3);
  });

  it("respects requested count", () => {
    const cards = Array.from({ length: 12 }, (_, i) =>
      vocabCard(String(i), `w${i}`, `m${i}`),
    );
    expect(selectMatchPairs(cards, 6, () => 0)).toHaveLength(6);
  });
});

describe("shuffleCopy / buildShuffledTiles", () => {
  it("shuffles without mutating the source", () => {
    const src = [1, 2, 3, 4];
    const out = shuffleCopy(src, seqRng([0, 0, 0, 0]));
    expect(src).toEqual([1, 2, 3, 4]);
    expect(out).toHaveLength(4);
    expect(new Set(out)).toEqual(new Set(src));
  });

  it("builds two tiles per pair and preserves pair linkage", () => {
    const pairs: MatchPair[] = [
      { id: "a", term: "犬", definition: "dog" },
      { id: "b", term: "猫", definition: "cat" },
    ];
    const tiles = buildShuffledTiles(pairs, () => 0);
    expect(tiles).toHaveLength(4);
    expect(tiles.filter((t) => t.side === "term")).toHaveLength(2);
    expect(tiles.filter((t) => t.side === "definition")).toHaveLength(2);
    const aTerm = tiles.find((t) => t.pairId === "a" && t.side === "term")!;
    const aDef = tiles.find((t) => t.pairId === "a" && t.side === "definition")!;
    expect(tilesMatch(aTerm, aDef)).toBe(true);
  });
});

describe("tilesMatch", () => {
  const term = { tileId: "1:term", pairId: "1", text: "犬", side: "term" as const };
  const def = { tileId: "1:definition", pairId: "1", text: "dog", side: "definition" as const };
  const other = { tileId: "2:definition", pairId: "2", text: "cat", side: "definition" as const };

  it("matches opposite sides of the same pair", () => {
    expect(tilesMatch(term, def)).toBe(true);
    expect(tilesMatch(def, term)).toBe(true);
  });

  it("rejects same tile, same side, or different pairs", () => {
    expect(tilesMatch(term, term)).toBe(false);
    expect(tilesMatch(term, { ...term, tileId: "1:term-b", text: "犬" })).toBe(false);
    expect(tilesMatch(term, other)).toBe(false);
  });
});

describe("formatMatchTime", () => {
  it("formats minutes and seconds", () => {
    expect(formatMatchTime(0)).toBe("0:00");
    expect(formatMatchTime(5_000)).toBe("0:05");
    expect(formatMatchTime(65_000)).toBe("1:05");
  });
});
