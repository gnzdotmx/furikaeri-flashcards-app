import { describe, expect, it } from "vitest";
import { isNavActive, isStudyMode, PATHS, studyPath } from "./routes";

describe("routes helpers", () => {
  it("studyPath builds nested study URLs", () => {
    expect(studyPath()).toBe("/study");
    expect(studyPath("deck-1")).toBe("/study");
    expect(studyPath("deck-1", "learn")).toBe("/study/deck-1/learn");
    expect(studyPath("deck-1", "nope")).toBe("/study");
  });

  it("isStudyMode validates known modes", () => {
    expect(isStudyMode("review")).toBe(true);
    expect(isStudyMode("flashcards")).toBe(true);
    expect(isStudyMode("gravity")).toBe(true);
    expect(isStudyMode("unknown")).toBe(false);
    expect(isStudyMode(undefined)).toBe(false);
  });

  it("isNavActive matches study nested paths", () => {
    expect(isNavActive("/study", PATHS.study)).toBe(true);
    expect(isNavActive("/study/d1/learn", PATHS.study)).toBe(true);
    expect(isNavActive("/decks", PATHS.study)).toBe(false);
    expect(isNavActive("/decks", PATHS.decks)).toBe(true);
  });
});
