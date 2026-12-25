import { safeJson } from "../utils";
import { shuffleCopy, type Rng } from "./matchGame";

export type FlashcardInput = {
  id: string;
  note_id: string;
  deck_id: string;
  card_type: string;
  front_template?: string | null;
  back_template?: string | null;
  tags_json?: string | null;
  created_at: string;
};

/** Parse tags_json into a string array (empty on missing/invalid). */
export function parseCardTags(tagsJson: string | null | undefined): string[] {
  const parsed = safeJson<unknown>(tagsJson);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((t): t is string => typeof t === "string");
}

/** Keep cards that include the exact label tag (e.g. `label:Food`). */
export function filterCardsByLabel(
  cards: readonly FlashcardInput[],
  label: string | null | undefined,
): FlashcardInput[] {
  const tag = (label ?? "").trim();
  if (!tag) return [...cards];
  return cards.filter((c) => parseCardTags(c.tags_json).includes(tag));
}

/** Apply optional label filter, then optional shuffle. Order is stable when shuffle is false. */
export function prepareFlashcardDeck(
  cards: readonly FlashcardInput[],
  options: { shuffle?: boolean; label?: string | null; rng?: Rng } = {},
): FlashcardInput[] {
  const filtered = filterCardsByLabel(cards, options.label);
  if (options.shuffle) return shuffleCopy(filtered, options.rng);
  return filtered;
}

/** Clamp index into [0, length-1]; returns 0 for empty decks. */
export function clampFlashcardIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  if (index < 0) return 0;
  if (index >= length) return length - 1;
  return index;
}

export function nextFlashcardIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return clampFlashcardIndex(index + 1, length);
}

export function prevFlashcardIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return clampFlashcardIndex(index - 1, length);
}
