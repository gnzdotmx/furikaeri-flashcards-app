import React, { useCallback, useEffect, useState } from "react";
import { fetchDeckCards } from "../api";
import type { SessionCard } from "../api";
import { StudyCard } from "../StudyCard";
import type { FuriganaMode } from "../studyCardUtils";
import {
  nextFlashcardIndex,
  prepareFlashcardDeck,
  prevFlashcardIndex,
  type FlashcardInput,
} from "../utils/flashcardsBrowse";
import { CardEditModal } from "./CardEditModal";

export type FlashcardsBrowseProps = {
  deckId: string;
  shuffle: boolean;
  labelFilter?: string | null;
  onEnd: () => void;
};

type Phase = "loading" | "browsing" | "empty" | "error";

function toSessionCard(card: FlashcardInput): SessionCard {
  return {
    id: card.id,
    note_id: card.note_id,
    deck_id: card.deck_id,
    card_type: card.card_type,
    front_template: card.front_template,
    back_template: card.back_template,
    tags_json: card.tags_json,
    created_at: card.created_at,
  };
}

export function FlashcardsBrowse({
  deckId,
  shuffle,
  labelFilter = null,
  onEnd,
}: FlashcardsBrowseProps) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<FlashcardInput[]>([]);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>("hover");
  const [reloadKey, setReloadKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);

  const load = useCallback(async () => {
    setPhase("loading");
    setError(null);
    setCards([]);
    setIndex(0);
    setRevealed(false);
    try {
      const res = await fetchDeckCards(deckId);
      const prepared = prepareFlashcardDeck(res.cards, {
        shuffle,
        label: labelFilter,
      });
      if (prepared.length === 0) {
        setPhase("empty");
        return;
      }
      setCards(prepared);
      setPhase("browsing");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load cards");
      setPhase("error");
    }
  }, [deckId, labelFilter, shuffle]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    setRevealed(false);
    setEditOpen(false);
  }, [index]);

  const goPrev = useCallback(() => {
    setIndex((i) => prevFlashcardIndex(i, cards.length));
  }, [cards.length]);

  const goNext = useCallback(() => {
    setIndex((i) => nextFlashcardIndex(i, cards.length));
  }, [cards.length]);

  const onRevealToggle = useCallback(() => {
    setRevealed((v) => !v);
  }, []);

  useEffect(() => {
    if (phase !== "browsing" || editOpen) return;
    function handler(e: KeyboardEvent) {
      const el = document.activeElement;
      const isTyping = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
      if (isTyping) return;
      if (e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        setRevealed((v) => !v);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [phase, editOpen, goPrev, goNext]);

  if (phase === "loading") {
    return (
      <div className="flashcardsBrowse" role="status" aria-live="polite">
        <div className="muted">Loading flashcards…</div>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="flashcardsBrowse" role="alert">
        <div className="flashcardsError">{error}</div>
        <div className="row flashcardsActions">
          <button type="button" className="button buttonSecondary" onClick={() => setReloadKey((k) => k + 1)}>
            Try again
          </button>
          <button type="button" className="button buttonPrimary" onClick={onEnd}>
            Done
          </button>
        </div>
      </div>
    );
  }

  if (phase === "empty") {
    return (
      <div className="flashcardsBrowse" role="status">
        <div className="muted">
          {labelFilter
            ? "No cards match the selected label."
            : "This deck has no cards to browse."}
        </div>
        <div className="row flashcardsActions">
          <button type="button" className="button buttonPrimary" onClick={onEnd}>
            Done
          </button>
        </div>
      </div>
    );
  }

  const card = cards[index];
  if (!card) {
    return null;
  }

  const atStart = index <= 0;
  const atEnd = index >= cards.length - 1;

  return (
    <div className="flashcardsBrowse" role="region" aria-label="Flashcards browse">
      <div className="flashcardsStats" aria-live="polite">
        <span>
          Card <strong>{index + 1}</strong> / {cards.length}
        </span>
        {shuffle ? <span className="muted">Shuffled</span> : null}
        {labelFilter ? (
          <span className="muted">
            Label {labelFilter.startsWith("label:") ? labelFilter.slice("label:".length) : labelFilter}
          </span>
        ) : null}
      </div>

      <StudyCard
        current={{ kind: "due", new_remaining: 0, card: toSessionCard(card) }}
        revealed={revealed}
        furiganaMode={furiganaMode}
        busy={false}
        hintsUsed={0}
        answerSavedFlash={false}
        answerSavedTotal={null}
        audioError={null}
        studyMode="flashcards"
        onRevealToggle={onRevealToggle}
        onRate={() => {
          /* no SRS in flashcards mode */
        }}
        onPlayAudio={() => {
          /* TTS optional; flashcards browse is read-only */
        }}
        onFuriganaChange={setFuriganaMode}
        onEditCard={() => setEditOpen(true)}
      />

      <div className="row flashcardsActions">
        <button
          type="button"
          className="button buttonSecondary"
          onClick={goPrev}
          disabled={atStart}
          aria-label="Previous card"
        >
          Previous
        </button>
        <button
          type="button"
          className="button buttonSecondary"
          onClick={goNext}
          disabled={atEnd}
          aria-label="Next card"
        >
          Next
        </button>
        <button type="button" className="button buttonPrimary" onClick={onEnd}>
          Done
        </button>
      </div>

      {editOpen ? (
        <CardEditModal
          card={card}
          open={editOpen}
          onClose={() => setEditOpen(false)}
          onSaved={(updated) => {
            setCards((prev) =>
              prev.map((c) =>
                c.id === updated.id
                  ? {
                      ...c,
                      front_template: updated.front_template,
                      back_template: updated.back_template,
                    }
                  : c,
              ),
            );
            setEditOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
