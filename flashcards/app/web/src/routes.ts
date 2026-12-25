/** App path helpers for React Router deep links. */

export const PATHS = {
  study: "/study",
  decks: "/decks",
  search: "/search",
  metrics: "/metrics",
  leeches: "/leeches",
} as const;

export type AppPath = (typeof PATHS)[keyof typeof PATHS];

export const STUDY_MODES = ["review", "learn", "write", "test", "match", "flashcards", "gravity"] as const;
export type StudyModeParam = (typeof STUDY_MODES)[number];

export function isStudyMode(value: string | undefined): value is StudyModeParam {
  return value != null && (STUDY_MODES as readonly string[]).includes(value);
}

/** Build study URL; with deck + mode → `/study/:deckId/:mode`. */
export function studyPath(deckId?: string, mode?: string): string {
  if (deckId && mode && isStudyMode(mode)) {
    return `${PATHS.study}/${encodeURIComponent(deckId)}/${mode}`;
  }
  return PATHS.study;
}

/** Primary nav items: path, label, and legacy CSS tab key. */
export const NAV_ITEMS = [
  { to: PATHS.study, label: "Study", tabKey: "study" },
  { to: PATHS.decks, label: "Decks", tabKey: "import" },
  { to: PATHS.search, label: "Search", tabKey: "examples" },
  { to: PATHS.metrics, label: "Metrics", tabKey: "metrics" },
  { to: PATHS.leeches, label: "Leeches", tabKey: "leeches" },
] as const;

export function isNavActive(pathname: string, to: string): boolean {
  if (to === PATHS.study) return pathname === PATHS.study || pathname.startsWith(`${PATHS.study}/`);
  return pathname === to || pathname.startsWith(`${to}/`);
}
