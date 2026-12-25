import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { CardEditModal } from "./CardEditModal";

describe("CardEditModal", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              id: "card-1",
              note_id: "n1",
              deck_id: "d1",
              card_type: "vocab_meaning_recall",
              front_template: JSON.stringify({ word: "勉強", reading_kana: "べんきょう" }),
              back_template: JSON.stringify({
                word: "勉強",
                reading_kana: "べんきょう",
                meaning: "study (edited)",
                examples: [],
              }),
              tags_json: "[]",
              created_at: "2024-01-01T00:00:00Z",
            }),
        } as Response),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders vocab fields and saves PATCH payload", async () => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(
      <CardEditModal
        open
        onClose={onClose}
        onSaved={onSaved}
        card={{
          id: "card-1",
          card_type: "vocab_meaning_recall",
          front_template: JSON.stringify({ word: "勉強", reading_kana: "べんきょう" }),
          back_template: JSON.stringify({
            word: "勉強",
            reading_kana: "べんきょう",
            meaning: "study",
            examples: [],
          }),
        }}
      />,
    );

    expect(screen.getByRole("dialog", { name: /edit card/i })).toBeInTheDocument();
    const meaning = screen.getByLabelText(/^Meaning$/i);
    fireEvent.change(meaning, { target: { value: "study (edited)" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(fetch).toHaveBeenCalledWith(
      "/api/cards/card-1",
      expect.objectContaining({ method: "PATCH" }),
    );
    const init = (fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit;
    const body = JSON.parse(String(init.body)) as { back: { meaning: string } };
    expect(body.back.meaning).toBe("study (edited)");
    expect(onClose).toHaveBeenCalled();
  });

  it("shows API error without closing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 403,
          json: () => Promise.resolve({ detail: "not deck owner" }),
        } as Response),
      ),
    );
    const onClose = vi.fn();
    render(
      <CardEditModal
        open
        onClose={onClose}
        onSaved={vi.fn()}
        card={{
          id: "card-1",
          card_type: "grammar_meaning_recognition",
          front_template: JSON.stringify({ expression: "だ" }),
          back_template: JSON.stringify({ meaning: "is" }),
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/not deck owner/i));
    expect(onClose).not.toHaveBeenCalled();
  });
});
