import { safeJson } from "../utils";
import { shuffleCopy, type Rng } from "./matchGame";

export const GRAVITY_SPEEDS = ["slow", "normal", "fast"] as const;
export type GravitySpeed = (typeof GRAVITY_SPEEDS)[number];

/** Vertical travel in percent of playfield height per second. */
export const GRAVITY_FALL_RATE: Record<GravitySpeed, number> = {
  slow: 4,
  normal: 8,
  fast: 12,
};

/** Delay between spawns while the queue still has terms. */
export const GRAVITY_SPAWN_INTERVAL_MS: Record<GravitySpeed, number> = {
  slow: 1800,
  normal: 1200,
  fast: 850,
};

export const DEFAULT_GRAVITY_LIVES = 3;
export const POINTS_PER_HIT = 100;
export const MAX_ACTIVE_FALLING = 3;
/** y >= this counts as hitting the bottom (miss). */
export const BOTTOM_Y = 100;

export type GravityCardInput = {
  id: string;
  card_type?: string | null;
  front_template?: string | null;
  back_template?: string | null;
};

export type GravityTerm = {
  id: string;
  /** Text shown on the falling chip (usually the word/kanji). */
  prompt: string;
  /** Acceptable typed answers (meaning and/or reading). */
  answers: string[];
};

export type FallingTerm = {
  instanceId: string;
  termId: string;
  prompt: string;
  answers: string[];
  /** Horizontal position 5–95 (%). */
  x: number;
  /** Vertical position 0–100 (%); 0 = top. */
  y: number;
  /** Fall rate in % per second. */
  speed: number;
};

const ALT_SPLIT_RE = /[,;/、・]+/;
const WS_RE = /\s+/g;

function katakanaToHiragana(s: string): string {
  return s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** NFKC + strip + collapse whitespace + kana unify + casefold. */
export function normalizeGravityAnswer(s: string): string {
  if (!s) return "";
  let t = s.normalize("NFKC").trim().replace(WS_RE, " ");
  t = katakanaToHiragana(t);
  return t.toLocaleLowerCase();
}

function splitAlternatives(s: string): string[] {
  const parts = s
    .split(ALT_SPLIT_RE)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : s.trim() ? [s.trim()] : [];
}

/** Extract a falling prompt + acceptable answers, or null if unusable. */
export function extractGravityTerm(card: GravityCardInput): GravityTerm | null {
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

  const prompt = (
    String(front.word ?? back.word ?? "").trim() ||
    String(front.kanji ?? back.kanji ?? "").trim() ||
    String(front.expression ?? back.expression ?? "").trim() ||
    reading
  ).trim();

  if (!prompt) return null;

  const answers: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    for (const part of splitAlternatives(raw)) {
      const key = normalizeGravityAnswer(part);
      if (!key || key === normalizeGravityAnswer(prompt)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      answers.push(part);
    }
  };
  if (meaning) push(meaning);
  if (reading) push(reading);

  if (answers.length === 0) return null;
  return { id: String(card.id), prompt, answers };
}

/** Shuffle deck terms for a gravity round (all usable cards). */
export function selectGravityTerms(
  cards: readonly GravityCardInput[],
  rng: Rng = Math.random,
): GravityTerm[] {
  const terms: GravityTerm[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    const term = extractGravityTerm(card);
    if (!term) continue;
    const key = `${normalizeGravityAnswer(term.prompt)}\0${term.answers.map(normalizeGravityAnswer).sort().join("|")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
  }
  return shuffleCopy(terms, rng);
}

/** True when typed input matches any acceptable answer (exact after normalize). */
export function answerMatches(typed: string, answers: readonly string[]): boolean {
  const n = normalizeGravityAnswer(typed);
  if (!n) return false;
  return answers.some((a) => normalizeGravityAnswer(a) === n);
}

let instanceSeq = 0;

/** Reset instance id counter (for tests). */
export function resetGravityInstanceSeq(): void {
  instanceSeq = 0;
}

export function createFallingTerm(
  term: GravityTerm,
  speed: GravitySpeed,
  rng: Rng = Math.random,
): FallingTerm {
  instanceSeq += 1;
  return {
    instanceId: `${term.id}:${instanceSeq}`,
    termId: term.id,
    prompt: term.prompt,
    answers: term.answers,
    x: 8 + rng() * 84,
    y: 0,
    speed: GRAVITY_FALL_RATE[speed],
  };
}

/** Advance falling terms by dt; return still-active and those that hit bottom. */
export function advanceFalling(
  terms: readonly FallingTerm[],
  dtMs: number,
): { remaining: FallingTerm[]; missed: FallingTerm[] } {
  const dtSec = Math.max(0, dtMs) / 1000;
  const remaining: FallingTerm[] = [];
  const missed: FallingTerm[] = [];
  for (const t of terms) {
    const nextY = t.y + t.speed * dtSec;
    if (nextY >= BOTTOM_Y) {
      missed.push({ ...t, y: BOTTOM_Y });
    } else {
      remaining.push({ ...t, y: nextY });
    }
  }
  return { remaining, missed };
}

/**
 * Find a falling term whose answers match `typed`.
 * Prefers the lowest (closest to bottom) when several match.
 */
export function findMatchingFalling(
  typed: string,
  falling: readonly FallingTerm[],
): FallingTerm | null {
  let best: FallingTerm | null = null;
  for (const t of falling) {
    if (!answerMatches(typed, t.answers)) continue;
    if (!best || t.y > best.y) best = t;
  }
  return best;
}

export function scoreForHit(y: number, base: number = POINTS_PER_HIT): number {
  // Catch higher (smaller y) → small bonus up to +50%.
  const bonus = Math.max(0, Math.min(0.5, (BOTTOM_Y - y) / BOTTOM_Y / 2));
  return Math.round(base * (1 + bonus));
}

export function shouldEndGravity(opts: {
  lives: number;
  queueLength: number;
  fallingCount: number;
}): "playing" | "won" | "lost" {
  if (opts.lives <= 0) return "lost";
  if (opts.queueLength === 0 && opts.fallingCount === 0) return "won";
  return "playing";
}
