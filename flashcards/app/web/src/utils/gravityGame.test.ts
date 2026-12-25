import { describe, expect, it, beforeEach } from "vitest";
import {
  advanceFalling,
  answerMatches,
  createFallingTerm,
  extractGravityTerm,
  findMatchingFalling,
  normalizeGravityAnswer,
  resetGravityInstanceSeq,
  scoreForHit,
  selectGravityTerms,
  shouldEndGravity,
  type FallingTerm,
  type GravityTerm,
} from "./gravityGame";

function vocabCard(id: string, word: string, meaning: string, reading = "") {
  return {
    id,
    card_type: "vocab_recognition",
    front_template: JSON.stringify({ word, reading_kana: reading }),
    back_template: JSON.stringify({ word, meaning, reading_kana: reading }),
  };
}

describe("normalizeGravityAnswer / answerMatches", () => {
  it("normalizes case, width, and kana", () => {
    expect(normalizeGravityAnswer("  Day  ")).toBe("day");
    expect(normalizeGravityAnswer("ＤＡＹ")).toBe("day");
    expect(normalizeGravityAnswer("イヌ")).toBe("いぬ");
  });

  it("matches meaning and reading alternatives", () => {
    expect(answerMatches("dog", ["dog", "いぬ"])).toBe(true);
    expect(answerMatches("いぬ", ["dog", "いぬ"])).toBe(true);
    expect(answerMatches("イヌ", ["dog", "いぬ"])).toBe(true);
    expect(answerMatches("cat", ["dog", "いぬ"])).toBe(false);
    expect(answerMatches("  ", ["dog"])).toBe(false);
  });

  it("matches comma-split alternatives via extract", () => {
    const term = extractGravityTerm({
      id: "c1",
      card_type: "vocab_recognition",
      front_template: JSON.stringify({ word: "日" }),
      back_template: JSON.stringify({ meaning: "day, sun", reading_kana: "ひ" }),
    });
    expect(term).not.toBeNull();
    expect(answerMatches("day", term!.answers)).toBe(true);
    expect(answerMatches("sun", term!.answers)).toBe(true);
    expect(answerMatches("ひ", term!.answers)).toBe(true);
  });
});

describe("extractGravityTerm", () => {
  it("extracts prompt and meaning/reading answers", () => {
    expect(extractGravityTerm(vocabCard("c1", "勉強", "study", "べんきょう"))).toEqual({
      id: "c1",
      prompt: "勉強",
      answers: ["study", "べんきょう"],
    });
  });

  it("returns null when no usable answers", () => {
    expect(extractGravityTerm({ id: "x", front_template: "{}", back_template: "{}" })).toBeNull();
    expect(
      extractGravityTerm({
        id: "y",
        front_template: JSON.stringify({ word: "あ" }),
        back_template: JSON.stringify({ reading_kana: "あ" }),
      }),
    ).toBeNull();
  });

  it("uses kanji meanings and readings", () => {
    expect(
      extractGravityTerm({
        id: "k1",
        card_type: "kanji_meaning",
        front_template: JSON.stringify({ kanji: "水" }),
        back_template: JSON.stringify({ meaning: "water", onyomi: "スイ", kunyomi: "みず" }),
      }),
    ).toEqual({
      id: "k1",
      prompt: "水",
      answers: ["water", "スイ", "みず"],
    });
  });
});

describe("selectGravityTerms", () => {
  it("dedupes and shuffles usable terms", () => {
    const cards = [
      vocabCard("1", "猫", "cat"),
      vocabCard("2", "犬", "dog"),
      vocabCard("3", "猫", "cat"),
      vocabCard("4", "鳥", "bird"),
    ];
    const terms = selectGravityTerms(cards, () => 0);
    expect(terms).toHaveLength(3);
    expect(new Set(terms.map((t) => t.id)).size).toBe(3);
  });
});

describe("createFallingTerm / advanceFalling / findMatchingFalling", () => {
  beforeEach(() => {
    resetGravityInstanceSeq();
  });

  it("spawns at top with configurable speed", () => {
    const term: GravityTerm = { id: "a", prompt: "犬", answers: ["dog"] };
    const falling = createFallingTerm(term, "normal", () => 0.5);
    expect(falling.y).toBe(0);
    expect(falling.prompt).toBe("犬");
    expect(falling.speed).toBeGreaterThan(0);
    expect(falling.x).toBeGreaterThanOrEqual(8);
    expect(falling.x).toBeLessThanOrEqual(92);
  });

  it("advances y and reports misses at bottom", () => {
    const falling: FallingTerm[] = [
      {
        instanceId: "1",
        termId: "a",
        prompt: "犬",
        answers: ["dog"],
        x: 50,
        y: 95,
        speed: 20,
      },
      {
        instanceId: "2",
        termId: "b",
        prompt: "猫",
        answers: ["cat"],
        x: 40,
        y: 10,
        speed: 20,
      },
    ];
    // 20%/s * 0.5s = 10% → first hits 105 → missed; second at 20
    const { remaining, missed } = advanceFalling(falling, 500);
    expect(missed).toHaveLength(1);
    expect(missed[0]!.termId).toBe("a");
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.y).toBeCloseTo(20);
  });

  it("prefers the lowest matching falling term", () => {
    const falling: FallingTerm[] = [
      {
        instanceId: "1",
        termId: "a",
        prompt: "犬",
        answers: ["dog"],
        x: 10,
        y: 20,
        speed: 10,
      },
      {
        instanceId: "2",
        termId: "b",
        prompt: "犬B",
        answers: ["dog"],
        x: 80,
        y: 70,
        speed: 10,
      },
    ];
    expect(findMatchingFalling("dog", falling)?.instanceId).toBe("2");
    expect(findMatchingFalling("cat", falling)).toBeNull();
  });
});

describe("scoreForHit / shouldEndGravity", () => {
  it("gives a bonus for catching higher", () => {
    expect(scoreForHit(0)).toBeGreaterThan(scoreForHit(100));
    expect(scoreForHit(50)).toBeGreaterThanOrEqual(100);
  });

  it("ends on lives exhausted or deck cleared", () => {
    expect(shouldEndGravity({ lives: 0, queueLength: 5, fallingCount: 1 })).toBe("lost");
    expect(shouldEndGravity({ lives: 2, queueLength: 0, fallingCount: 0 })).toBe("won");
    expect(shouldEndGravity({ lives: 2, queueLength: 1, fallingCount: 0 })).toBe("playing");
    expect(shouldEndGravity({ lives: 2, queueLength: 0, fallingCount: 1 })).toBe("playing");
  });
});
