/** API client: auth, decks, sessions, imports, metrics, tts. */

export { setAuthToken, authHeaders, apiFetchInit, getCsrfToken, isDev } from "./core";

export type { AuthUser, LoginResponse, RegisterResponse, HealthResponse } from "./auth";
export {
  loginApi,
  registerApi,
  fetchMe,
  logoutApi,
  forgotPasswordApi,
  resetPasswordApi,
  fetchHealth,
} from "./auth";

export type {
  Deck,
  DeckVisibility,
  DeckCardsResponse,
  LeechCard,
  DeckLeechesResponse,
  DeckLabelsResponse,
  SearchExamplesCard,
  SearchExamplesResponse,
  ForkDeckResponse,
} from "./decks";
export {
  fetchDecks,
  fetchPublicDecks,
  patchDeckVisibility,
  forkDeck,
  deleteDeck,
  fetchDeckCards,
  fetchDeckLeeches,
  fetchDeckLabels,
  setCardSuspended,
  fetchSearchExamples,
} from "./decks";

export type { Folder } from "./folders";
export {
  fetchFolders,
  createFolder,
  renameFolder,
  deleteFolder,
  patchDeckFolder,
} from "./folders";

export type { CardStudyNoteResponse } from "./cardStudyNote";
export { fetchCardStudyNote, putCardStudyNote, deleteCardStudyNote } from "./cardStudyNote";

export type { CardStarResponse } from "./cardStars";
export { fetchCardStar, starCard, unstarCard } from "./cardStars";

export type { CardPatchResponse, CardPatchBody } from "./cards";
export { patchCard } from "./cards";

export type {
  SessionStartReq,
  SessionAnswerReq,
  SessionStartResponse,
  SessionCard,
  NextCardResponse,
  AnswerCardResponse,
  LearnProgress,
  LearnSummary,
  TestProgress,
  TestQuestion,
  TestSummary,
  TestMistake,
} from "./sessions";
export { startSession, nextCard, answerCard } from "./sessions";

export type { components as ApiComponents, paths as ApiPaths } from "./generated";

export { logEvent } from "./events";

export { fetchTtsKana, tts } from "./tts";

export { downloadDeckImportFormatCsv } from "./exports";

export type { UserSettingsResponse } from "./users";
export { fetchUserSettings, updateUserSettings } from "./users";

export type { MetricsResponse } from "./metrics";
export { fetchMetrics } from "./metrics";

export type {
  ImportResult,
  SyncImportResult,
  SyncSourceType,
  SyncMergeExisting,
} from "./imports";
export { syncImport, importGrammar, importGenericVocab, importKanji } from "./imports";
