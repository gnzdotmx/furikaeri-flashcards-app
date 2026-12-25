import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { MemoryRouter, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { StudyProvider, useStudy, type StudyProviderProps } from "./StudyContext";
import { PATHS } from "../routes";

const defaultDecks = [{ id: "deck-1", name: "Test Deck", description: null }];

function PathProbe({ onPath }: { onPath: (path: string) => void }) {
  const location = useLocation();
  React.useEffect(() => {
    onPath(location.pathname);
  }, [location.pathname, onPath]);
  return null;
}

function ModeSwitcher() {
  const { studyMode, setStudyMode } = useStudy();
  return (
    <div>
      <span data-testid="mode">{studyMode}</span>
      <button type="button" onClick={() => setStudyMode("review")}>
        to-review
      </button>
      <button type="button" onClick={() => setStudyMode("learn")}>
        to-learn
      </button>
      <button type="button" onClick={() => setStudyMode("write")}>
        to-write
      </button>
      <button type="button" onClick={() => setStudyMode("flashcards")}>
        to-flashcards
      </button>
    </div>
  );
}

function renderStudyRouter(
  providerOverrides: Partial<Omit<StudyProviderProps, "children">> = {},
  initialEntry = `${PATHS.study}/deck-1/flashcards`
) {
  const paths: string[] = [];
  const setSelectedDeckId = vi.fn((id: string) => {
    propsRef.current.selectedDeckId = id;
  });
  const propsRef = {
    current: {
      decks: defaultDecks,
      selectedDeckId: "deck-1",
      setSelectedDeckId,
      busy: false,
      setBusy: vi.fn(),
      setError: vi.fn(),
      onRefreshDecks: vi.fn().mockResolvedValue(undefined),
      onLoadDeckCards: vi.fn().mockResolvedValue(undefined),
      userSettings: null,
      setUserSettings: vi.fn(),
      ...providerOverrides,
    },
  };

  function Harness() {
    const [, bump] = React.useState(0);
    const selectedDeckId = propsRef.current.selectedDeckId;
    const wrappedSet = (id: string) => {
      propsRef.current.selectedDeckId = id;
      setSelectedDeckId(id);
      bump((n) => n + 1);
    };
    return (
      <StudyProvider {...propsRef.current} selectedDeckId={selectedDeckId} setSelectedDeckId={wrappedSet}>
        <PathProbe onPath={(p) => paths.push(p)} />
        <ModeSwitcher />
        <Outlet />
      </StudyProvider>
    );
  }

  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path={PATHS.study} element={<Harness />}>
          <Route index element={<div>index</div>} />
          <Route path=":deckId/:mode" element={<div>nested</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );

  return { paths };
}

describe("StudyProvider URL sync", () => {
  it("does not thrash history when switching study modes", async () => {
    const { paths } = renderStudyRouter();

    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("flashcards");
    });

    const before = paths.length;

    await act(async () => {
      screen.getByRole("button", { name: "to-review" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("review");
      expect(paths.at(-1)).toBe("/study/deck-1/review");
    });

    await act(async () => {
      screen.getByRole("button", { name: "to-learn" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("learn");
      expect(paths.at(-1)).toBe("/study/deck-1/learn");
    });

    await act(async () => {
      screen.getByRole("button", { name: "to-write" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("write");
      expect(paths.at(-1)).toBe("/study/deck-1/write");
    });

    await act(async () => {
      screen.getByRole("button", { name: "to-flashcards" }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("flashcards");
      expect(paths.at(-1)).toBe("/study/deck-1/flashcards");
    });

    // Four intentional mode changes should not explode into a replaceState storm.
    expect(paths.length - before).toBeLessThan(20);
  });

  it("applies mode from a deep-linked URL on load", async () => {
    renderStudyRouter({}, `${PATHS.study}/deck-1/learn`);
    await waitFor(() => {
      expect(screen.getByTestId("mode")).toHaveTextContent("learn");
    });
  });
});
