import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  startSession,
  fetchMetrics,
  answerCard,
  nextCard,
  deleteDeck,
  downloadDeckImportFormatCsv,
  patchCard,
  forgotPasswordApi,
  resetPasswordApi,
  setAuthToken,
  fetchPublicDecks,
  forkDeck,
  patchDeckVisibility,
  fetchFolders,
  createFolder,
  renameFolder,
  deleteFolder,
  patchDeckFolder,
  starCard,
  unstarCard,
  fetchCardStar,
} from "./api";

describe("startSession", () => {
  it("sends include_listening: false when option is false", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        body = init?.body ? JSON.parse(init.body as string) : {};
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              session_id: "test-session",
              deck: { id: "deck1", name: "Deck" },
              due_now: 0,
              due_today: 0,
              new_available: 0,
              new_limit: 0,
              estimated_minutes: 0,
            }),
        } as Response);
      })
    );
    await startSession("deck1", { include_listening: false });
    expect(body).toMatchObject({ deck_id: "deck1", include_listening: false });
    vi.unstubAllGlobals();
  });

  it("omits include_listening when option is true (default)", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        body = init?.body ? JSON.parse(init.body as string) : {};
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              session_id: "test-session",
              deck: { id: "deck1", name: "Deck" },
              due_now: 0,
              due_today: 0,
              new_available: 0,
              new_limit: 0,
              estimated_minutes: 0,
            }),
        } as Response);
      })
    );
    await startSession("deck1", { include_listening: true });
    expect(body.deck_id).toBe("deck1");
    expect(body).not.toHaveProperty("include_listening");
    vi.unstubAllGlobals();
  });

  it("sends starred_only: true when option is true", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        body = init?.body ? JSON.parse(init.body as string) : {};
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              session_id: "test-session",
              deck: { id: "deck1", name: "Deck" },
              due_now: 0,
              due_today: 0,
              new_available: 0,
              new_limit: 0,
              estimated_minutes: 0,
            }),
        } as Response);
      })
    );
    await startSession("deck1", { starred_only: true });
    expect(body).toMatchObject({ deck_id: "deck1", starred_only: true });
    vi.unstubAllGlobals();
  });

  it("omits starred_only when option is false (default)", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        body = init?.body ? JSON.parse(init.body as string) : {};
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              session_id: "test-session",
              deck: { id: "deck1", name: "Deck" },
              due_now: 0,
              due_today: 0,
              new_available: 0,
              new_limit: 0,
              estimated_minutes: 0,
            }),
        } as Response);
      })
    );
    await startSession("deck1", { starred_only: false });
    expect(body).not.toHaveProperty("starred_only");
    vi.unstubAllGlobals();
  });

  it("sends mode=test and question_count for test mode", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        body = init?.body ? JSON.parse(init.body as string) : {};
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              session_id: "test-session",
              mode: "test",
              deck: { id: "deck1", name: "Deck" },
              question_count: 20,
              due_now: 0,
              due_today: 0,
              new_available: 0,
              new_limit: 20,
              estimated_minutes: 1,
            }),
        } as Response);
      })
    );
    await startSession("deck1", { mode: "test", question_count: 20 });
    expect(body).toMatchObject({ deck_id: "deck1", mode: "test", question_count: 20 });
    vi.unstubAllGlobals();
  });
});

describe("fetchMetrics", () => {
  it("returns MetricsResponse with n, by_rating, again_rate, retention_proxy, avg_time_ms", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        expect(init?.credentials).toBe("include");
        return Promise.resolve({
          ok: true,
          headers: new Headers({ "content-type": "application/json" }),
          text: () =>
            Promise.resolve(
              JSON.stringify({
                n: 10,
                by_rating: { again: 1, hard: 2, good: 5, easy: 2 },
                again_rate: 0.1,
                retention_proxy: 0.9,
                avg_time_ms: 5000,
              })
            ),
        } as Response);
      }),
    );
    const res = await fetchMetrics();
    expect(res.n).toBe(10);
    expect(res.by_rating).toEqual({ again: 1, hard: 2, good: 5, easy: 2 });
    expect(res.again_rate).toBe(0.1);
    expect(res.retention_proxy).toBe(0.9);
    expect(res.avg_time_ms).toBe(5000);
    vi.unstubAllGlobals();
  });
});

describe("answerCard", () => {
  it("returns AnswerCardResponse with card_id and answer_submitted_total", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              ok: true,
              card_id: "c1",
              rating: "good",
              answer_submitted_total: 42,
            }),
        } as Response)
      )
    );
    const res = await answerCard("s1", "c1", "good", 3000, 0);
    expect(res.card_id).toBe("c1");
    expect(res.rating).toBe("good");
    expect(res.answer_submitted_total).toBe(42);
    vi.unstubAllGlobals();
  });

  it("sends typed_answer without rating for write mode", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        body = init?.body ? JSON.parse(init.body as string) : {};
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              ok: true,
              card_id: "c1",
              rating: "good",
              match: "correct",
              expected_answer: "day",
            }),
        } as Response);
      })
    );
    const res = await answerCard("s1", "c1", "again", 500, 0, { typed_answer: "day" });
    expect(body).toMatchObject({ card_id: "c1", typed_answer: "day" });
    expect(body).not.toHaveProperty("rating");
    expect(res.match).toBe("correct");
    expect(res.expected_answer).toBe("day");
    vi.unstubAllGlobals();
  });

  it("sends selected_option for test mode", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        body = init?.body ? JSON.parse(init.body as string) : {};
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              ok: true,
              card_id: "c1",
              rating: "good",
              correct: true,
              correct_index: 2,
              selected_option: 2,
              mode: "test",
            }),
        } as Response);
      })
    );
    const res = await answerCard("s1", "c1", "again", 500, 0, { selected_option: 2 });
    expect(body).toMatchObject({ card_id: "c1", selected_option: 2 });
    expect(body).not.toHaveProperty("rating");
    expect(res.correct).toBe(true);
    expect(res.correct_index).toBe(2);
    vi.unstubAllGlobals();
  });
});

describe("nextCard", () => {
  it("returns card variant with SessionCard when not done", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              kind: "due",
              new_remaining: 5,
              card: {
                id: "card1",
                note_id: "n1",
                deck_id: "d1",
                card_type: "grammar_meaning_recognition",
                front_template: "{}",
                back_template: "{}",
                created_at: "2024-01-01T00:00:00Z",
              },
            }),
        } as Response)
      )
    );
    const res = await nextCard("session1");
    expect(res.kind).toBe("due");
    if (res.kind !== "done") {
      expect(res.card.id).toBe("card1");
      expect(res.card.card_type).toBe("grammar_meaning_recognition");
    }
    vi.unstubAllGlobals();
  });

  it("returns done variant", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ kind: "done" }),
        } as Response)
      )
    );
    const res = await nextCard("session1");
    expect(res.kind).toBe("done");
    vi.unstubAllGlobals();
  });
});

describe("downloadDeckImportFormatCsv", () => {
  beforeEach(() => {
    setAuthToken("test-token");
  });

  afterEach(() => {
    setAuthToken(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("fetches with Bearer and credentials, then triggers anchor download", async () => {
    const blob = new Blob(["a,b"], { type: "text/csv" });
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          headers: new Headers({
            "content-type": "text/csv",
            "Content-Disposition": 'attachment; filename="exp.csv"',
          }),
          blob: () => Promise.resolve(blob),
        } as Response)
      )
    );
    const objectUrl = "blob:mock-url";
    const createObjectURL = vi.fn(() => objectUrl);
    const revokeObjectURL = vi.fn();
    Object.defineProperty(globalThis.URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis.URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    const anchors: HTMLAnchorElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string, options?: unknown) => {
      const el = origCreate(tag, options as never);
      if (tag === "a") anchors.push(el as HTMLAnchorElement);
      return el;
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    await downloadDeckImportFormatCsv("deck-id-here", "My Deck");

    expect(fetch).toHaveBeenCalledWith(
      "/api/exports/decks/deck-id-here/cards.csv",
      expect.objectContaining({
        credentials: "include",
        headers: { Authorization: "Bearer test-token" },
      })
    );
    expect(anchors.length).toBe(1);
    expect(anchors[0].download).toBe("exp.csv");
    expect(anchors[0].href).toBe(objectUrl);
    expect(clickSpy).toHaveBeenCalled();
  });

  it("throws with JSON detail on error response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 404,
          headers: new Headers({ "content-type": "application/json" }),
          json: () => Promise.resolve({ detail: "not found" }),
        } as Response)
      )
    );
    await expect(downloadDeckImportFormatCsv("missing", undefined)).rejects.toThrow("not found");
  });
});

describe("deleteDeck", () => {
  it("calls DELETE /api/decks/{deck_id} with auth + credentials", async () => {
    setAuthToken("test-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ deck_id: "d1", deleted: true }),
        } as Response)
      )
    );
    const res = await deleteDeck("d1");
    expect(fetch).toHaveBeenCalledWith(
      "/api/decks/d1",
      expect.objectContaining({
        method: "DELETE",
        credentials: "include",
        headers: { Authorization: "Bearer test-token" },
      })
    );
    expect(res.deleted).toBe(true);
    setAuthToken(null);
    vi.unstubAllGlobals();
  });

  it("sends X-CSRF-Token on mutating requests when csrf_token cookie is set", async () => {
    setAuthToken("test-token");
    document.cookie = "csrf_token=test-csrf-value";
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ deck_id: "d1", deleted: true }),
        } as Response),
      ),
    );
    await deleteDeck("d1");
    expect(fetch).toHaveBeenCalledWith(
      "/api/decks/d1",
      expect.objectContaining({
        method: "DELETE",
        headers: expect.objectContaining({
          Authorization: "Bearer test-token",
          "X-CSRF-Token": "test-csrf-value",
        }),
      }),
    );
    setAuthToken(null);
    document.cookie = "csrf_token=; Max-Age=0";
    vi.unstubAllGlobals();
  });
});

describe("public decks API", () => {
  afterEach(() => {
    setAuthToken(null);
    vi.unstubAllGlobals();
  });

  it("fetchPublicDecks GETs /api/decks/public", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ decks: [{ id: "p1", name: "Pub", visibility: "public" }] }),
        } as Response),
      ),
    );
    const decks = await fetchPublicDecks();
    expect(fetch).toHaveBeenCalledWith("/api/decks/public", expect.objectContaining({ credentials: "include" }));
    expect(decks).toHaveLength(1);
  });

  it("forkDeck POSTs /api/decks/{id}/fork", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              deck_id: "new",
              deck_name: "Pub (copy)",
              source_deck_id: "p1",
              copied_cards: 1,
              visibility: "private",
            }),
        } as Response),
      ),
    );
    const res = await forkDeck("p1");
    expect(fetch).toHaveBeenCalledWith(
      "/api/decks/p1/fork",
      expect.objectContaining({ method: "POST" }),
    );
    expect(res.deck_id).toBe("new");
  });

  it("patchDeckVisibility PATCHes visibility", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: "d1", visibility: "public", slug: "d1" }),
        } as Response),
      ),
    );
    const res = await patchDeckVisibility("d1", "public");
    expect(fetch).toHaveBeenCalledWith(
      "/api/decks/d1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ visibility: "public" }),
      }),
    );
    expect(res.visibility).toBe("public");
  });

  it("fetchFolders GETs /api/folders", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ folders: [{ id: "f1", name: "N3", owner_user_id: "u1" }] }),
        } as Response),
      ),
    );
    const folders = await fetchFolders();
    expect(fetch).toHaveBeenCalledWith("/api/folders", expect.any(Object));
    expect(folders).toHaveLength(1);
  });

  it("createFolder POSTs name", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: "f1", name: "N3", owner_user_id: "u1" }),
        } as Response),
      ),
    );
    const folder = await createFolder("N3");
    expect(fetch).toHaveBeenCalledWith(
      "/api/folders",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ name: "N3" }),
      }),
    );
    expect(folder.id).toBe("f1");
  });

  it("renameFolder PATCHes name", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: "f1", name: "N2", owner_user_id: "u1" }),
        } as Response),
      ),
    );
    await renameFolder("f1", "N2");
    expect(fetch).toHaveBeenCalledWith(
      "/api/folders/f1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ name: "N2" }),
      }),
    );
  });

  it("deleteFolder DELETEs folder", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ folder_id: "f1", deleted: true }),
        } as Response),
      ),
    );
    const res = await deleteFolder("f1");
    expect(fetch).toHaveBeenCalledWith("/api/folders/f1", expect.objectContaining({ method: "DELETE" }));
    expect(res.deleted).toBe(true);
  });

  it("patchDeckFolder PATCHes folder_id", async () => {
    setAuthToken("tok");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: "d1", folder_id: "f1" }),
        } as Response),
      ),
    );
    await patchDeckFolder("d1", "f1");
    expect(fetch).toHaveBeenCalledWith(
      "/api/decks/d1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ folder_id: "f1" }),
      }),
    );
  });
});

describe("forgotPasswordApi / resetPasswordApi", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts email to /api/auth/forgot-password", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              detail: "If an account exists for that email, a reset link has been sent.",
            }),
        } as Response),
      ),
    );
    const res = await forgotPasswordApi("a@example.com");
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/forgot-password",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "a@example.com" }),
      }),
    );
    expect(res.detail).toMatch(/account exists/i);
  });

  it("posts token and password to /api/auth/reset-password", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ detail: "Password updated. You can log in with your new password." }),
        } as Response),
      ),
    );
    const res = await resetPasswordApi("tok", "newpass123");
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/reset-password",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: "tok", password: "newpass123" }),
      }),
    );
    expect(res.detail).toMatch(/password updated/i);
  });
});

describe("patchCard", () => {
  it("calls PATCH /api/cards/{card_id} with front/back JSON", async () => {
    setAuthToken("test-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              id: "c1",
              note_id: "n1",
              deck_id: "d1",
              card_type: "vocab_meaning_recall",
              front_template: "{}",
              back_template: JSON.stringify({ meaning: "x" }),
              created_at: "2024-01-01T00:00:00Z",
            }),
        } as Response),
      ),
    );
    const res = await patchCard("c1", { back: { meaning: "x" } });
    expect(fetch).toHaveBeenCalledWith(
      "/api/cards/c1",
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
        headers: expect.objectContaining({
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        }),
      }),
    );
    expect(res.id).toBe("c1");
    setAuthToken(null);
    vi.unstubAllGlobals();
  });
});

describe("card stars", () => {
  beforeEach(() => {
    setAuthToken("test-token");
  });
  afterEach(() => {
    setAuthToken(null);
    vi.unstubAllGlobals();
  });

  it("fetchCardStar GETs /api/cards/{id}/star", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ card_id: "c1", starred: true }),
        } as Response),
      ),
    );
    const res = await fetchCardStar("c1");
    expect(fetch).toHaveBeenCalledWith("/api/cards/c1/star", expect.objectContaining({ credentials: "include" }));
    expect(res.starred).toBe(true);
  });

  it("starCard POSTs /api/cards/{id}/star", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ card_id: "c1", starred: true }),
        } as Response),
      ),
    );
    const res = await starCard("c1");
    expect(fetch).toHaveBeenCalledWith(
      "/api/cards/c1/star",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
    expect(res.starred).toBe(true);
  });

  it("unstarCard DELETEs /api/cards/{id}/star", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ card_id: "c1", starred: false }),
        } as Response),
      ),
    );
    const res = await unstarCard("c1");
    expect(fetch).toHaveBeenCalledWith(
      "/api/cards/c1/star",
      expect.objectContaining({ method: "DELETE", credentials: "include" }),
    );
    expect(res.starred).toBe(false);
  });
});
