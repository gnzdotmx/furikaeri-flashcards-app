import { safeJson } from "../utils";

export const MATCH_PAIR_COUNTS = [6, 8] as const;
export type MatchPairCount = (typeof MATCH_PAIR_COUNTS)[number];

export type MatchCardInput = {
  id: string;
  card_type?: string | null;
  front_template?: string | null;
  back_template?: string | null;
};

export type MatchPair = {
  id: string;
  term: string;
  definition: string;
};

export type MatchTileSide = "term" | "definition";

export type MatchTile = {
  tileId: string;
  pairId: string;
  text: string;
  side: MatchTileSide;
};

export type Rng = () => number;

/** Fisher–Yates shuffle; mutates and returns the same array. */
export function shuffleInPlace<T>(items: T[], rng: Rng = Math.random): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

export function shuffleCopy<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  return shuffleInPlace([...items], rng);
}

/** Extract a term/definition pair from a deck card, or null if unusable. */
export function extractMatchPair(card: MatchCardInput): MatchPair | null {
  const front = safeJson<Record<string, unknown>>(card.front_template) ?? {};
  const back = safeJson<Record<string, unknown>>(card.back_template) ?? {};
  const cardType = String(card.card_type ?? "");

  let meaning = String(back.meaning ?? front.meaning ?? "").trim();
  let reading = String(back.reading_kana ?? front.reading_kana ?? "").trim();
  if (!reading && cardType.includes("kanji")) {
    const onyomi = String(back.onyomi ?? "").trim();
    const kunyomi = String(back.kunyomi ?? "").trim();
    reading = [onyomi, kunyomi].filter(Boolean).join(", ");
  }

  const term = (
    String(front.word ?? back.word ?? "").trim() ||
    String(front.kanji ?? back.kanji ?? "").trim() ||
    String(front.expression ?? back.expression ?? "").trim() ||
    reading
  ).trim();

  const definition = (meaning || reading).trim();
  if (!term || !definition) return null;
  // Avoid trivial self-pairs (e.g. reading-only cards where term === definition).
  if (term === definition) return null;

  return { id: String(card.id), term, definition };
}

/** Pick up to `count` unique pairs from cards (shuffled). */
export function selectMatchPairs(
  cards: readonly MatchCardInput[],
  count: number,
  rng: Rng = Math.random,
): MatchPair[] {
  const pairs: MatchPair[] = [];
  const seenDefs = new Set<string>();
  for (const card of cards) {
    const pair = extractMatchPair(card);
    if (!pair) continue;
    const key = `${pair.term}\0${pair.definition}`;
    if (seenDefs.has(key)) continue;
    seenDefs.add(key);
    pairs.push(pair);
  }
  return shuffleCopy(pairs, rng).slice(0, Math.max(0, count));
}

/** Build a shuffled grid of term + definition tiles for the given pairs. */
export function buildShuffledTiles(pairs: readonly MatchPair[], rng: Rng = Math.random): MatchTile[] {
  const tiles: MatchTile[] = [];
  for (const pair of pairs) {
    tiles.push({
      tileId: `${pair.id}:term`,
      pairId: pair.id,
      text: pair.term,
      side: "term",
    });
    tiles.push({
      tileId: `${pair.id}:definition`,
      pairId: pair.id,
      text: pair.definition,
      side: "definition",
    });
  }
  return shuffleCopy(tiles, rng);
}

/** Two tiles match when they share a pair id and are opposite sides. */
export function tilesMatch(a: MatchTile, b: MatchTile): boolean {
  return a.pairId === b.pairId && a.side !== b.side && a.tileId !== b.tileId;
}

export function formatMatchTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
