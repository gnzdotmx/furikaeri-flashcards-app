import React, { useEffect, useId, useRef, useState } from "react";
import { patchCard } from "../api";
import { safeJson } from "../utils";

/** Aligned with API study_config import max cell chars default. */
const MAX_FIELD_CHARS = 20_000;

export type EditableCard = {
  id: string;
  card_type: string;
  front_template?: string | null;
  back_template?: string | null;
};

export type CardEditModalProps = {
  card: EditableCard;
  open: boolean;
  onClose: () => void;
  onSaved: (updated: {
    id: string;
    front_template?: string | null;
    back_template?: string | null;
  }) => void;
};

type FieldKey =
  | "expression"
  | "word"
  | "kanji"
  | "reading_kana"
  | "meaning"
  | "structure"
  | "onyomi"
  | "kunyomi"
  | "notes"
  | "front_example"
  | "examples";

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

function examplesToText(examples: unknown): string {
  if (!Array.isArray(examples)) return "";
  return examples
    .filter((ex): ex is string => typeof ex === "string" && ex.trim() !== "")
    .join("\n\n");
}

function textToExamples(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function getFocusable(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  return Array.from(nodes).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);
}

export function CardEditModal({ card, open, onClose, onSaved }: CardEditModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const cardType = typeof card.card_type === "string" ? card.card_type : "";
  const isKanji = cardType.startsWith("kanji_");
  const isGrammar = cardType.startsWith("grammar_");
  const isVocab = cardType.startsWith("vocab_");

  const [expression, setExpression] = useState("");
  const [word, setWord] = useState("");
  const [kanji, setKanji] = useState("");
  const [readingKana, setReadingKana] = useState("");
  const [meaning, setMeaning] = useState("");
  const [structure, setStructure] = useState("");
  const [onyomi, setOnyomi] = useState("");
  const [kunyomi, setKunyomi] = useState("");
  const [notes, setNotes] = useState("");
  const [frontExample, setFrontExample] = useState("");
  const [examples, setExamples] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);

  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);

  useEffect(() => {
    if (!open) return;
    const front = safeJson<Record<string, unknown>>(card.front_template) ?? {};
    const back = safeJson<Record<string, unknown>>(card.back_template) ?? {};
    setExpression(str(back.expression || front.expression));
    setWord(str(back.word || front.word));
    setKanji(str(front.kanji || back.kanji));
    setReadingKana(str(back.reading_kana || front.reading_kana));
    setMeaning(str(back.meaning));
    setStructure(str(back.structure));
    setOnyomi(str(back.onyomi));
    setKunyomi(str(back.kunyomi));
    setNotes(str(back.notes));
    setFrontExample(str(front.example));
    setExamples(examplesToText(back.examples));
    setError(null);
    setSaving(false);
  }, [open, card.id, card.front_template, card.back_template]);

  useEffect(() => {
    if (!open) return;

    previouslyFocused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const dialog = dialogRef.current;
    const focusables = dialog ? getFocusable(dialog) : [];
    focusables[0]?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!savingRef.current) onClose();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = getFocusable(dialogRef.current);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const front = safeJson<Record<string, unknown>>(card.front_template) ?? {};
  const back = safeJson<Record<string, unknown>>(card.back_template) ?? {};

  function clip(v: string): string {
    return v.slice(0, MAX_FIELD_CHARS);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const nextFront: Record<string, unknown> = { ...front };
      const nextBack: Record<string, unknown> = { ...back };

      if (isGrammar) {
        nextFront.expression = clip(expression).trim();
        nextBack.expression = clip(expression).trim();
        nextFront.example = clip(frontExample);
        nextBack.meaning = clip(meaning).trim();
        nextBack.structure = clip(structure).trim();
      } else if (isKanji) {
        nextFront.kanji = clip(kanji).trim();
        nextBack.meaning = clip(meaning).trim();
        nextBack.onyomi = clip(onyomi).trim();
        nextBack.kunyomi = clip(kunyomi).trim();
      } else if (isVocab) {
        nextFront.word = clip(word).trim();
        nextFront.reading_kana = clip(readingKana).trim();
        nextFront.example = clip(frontExample);
        nextBack.word = clip(word).trim();
        nextBack.reading_kana = clip(readingKana).trim();
        nextBack.meaning = clip(meaning).trim();
      } else {
        if (expression.trim()) {
          nextFront.expression = clip(expression).trim();
          nextBack.expression = clip(expression).trim();
        }
        if (word.trim()) {
          nextFront.word = clip(word).trim();
          nextBack.word = clip(word).trim();
        }
        nextBack.meaning = clip(meaning).trim();
      }

      const notesVal = clip(notes).trim();
      if (notesVal) nextBack.notes = notesVal;
      else delete nextBack.notes;

      nextBack.examples = textToExamples(clip(examples));

      const updated = await patchCard(card.id, { front: nextFront, back: nextBack });
      onSaved({
        id: updated.id,
        front_template: updated.front_template,
        back_template: updated.back_template,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save card");
    } finally {
      setSaving(false);
    }
  }

  function field(
    key: FieldKey,
    label: string,
    value: string,
    setValue: (v: string) => void,
    opts?: { multiline?: boolean; rows?: number },
  ) {
    const id = `card-edit-${key}`;
    return (
      <label className="label cardEditField" htmlFor={id}>
        {label}
        {opts?.multiline ? (
          <textarea
            id={id}
            className="input studyCardNoteTextarea"
            value={value}
            onChange={(e) => setValue(e.target.value.slice(0, MAX_FIELD_CHARS))}
            maxLength={MAX_FIELD_CHARS}
            rows={opts.rows ?? 4}
            disabled={saving}
          />
        ) : (
          <input
            id={id}
            className="input"
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value.slice(0, MAX_FIELD_CHARS))}
            maxLength={MAX_FIELD_CHARS}
            disabled={saving}
          />
        )}
      </label>
    );
  }

  return (
    <div className="cardEditOverlay" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className="cardEditDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cardEditHeader">
          <h2 id={titleId} className="cardEditTitle">
            Edit card
          </h2>
          <span className="muted cardEditType">{cardType || "unknown"}</span>
        </div>
        <p className="muted cardEditHint">
          Edits this card&apos;s front/back. Sibling cards from the same note are not regenerated.
          Export will include overlapping note fields when possible.
        </p>
        {error ? (
          <div className="alert" role="alert">
            {error}
          </div>
        ) : null}
        <form onSubmit={(e) => void onSubmit(e)} className="cardEditForm">
          <div className="cardEditFields">
            {isGrammar ? (
              <>
                {field("expression", "Expression", expression, setExpression)}
                {field("meaning", "Meaning", meaning, setMeaning, { multiline: true, rows: 3 })}
                {field("structure", "Structure", structure, setStructure, { multiline: true, rows: 3 })}
                {field("front_example", "Front example", frontExample, setFrontExample, {
                  multiline: true,
                  rows: 3,
                })}
              </>
            ) : null}
            {isKanji ? (
              <>
                {field("kanji", "Kanji", kanji, setKanji)}
                {field("meaning", "Meaning", meaning, setMeaning, { multiline: true, rows: 3 })}
                {field("onyomi", "Onyomi", onyomi, setOnyomi)}
                {field("kunyomi", "Kunyomi", kunyomi, setKunyomi)}
              </>
            ) : null}
            {isVocab ? (
              <>
                {field("word", "Word", word, setWord)}
                {field("reading_kana", "Reading (kana)", readingKana, setReadingKana)}
                {field("meaning", "Meaning", meaning, setMeaning, { multiline: true, rows: 3 })}
                {field("front_example", "Front example", frontExample, setFrontExample, {
                  multiline: true,
                  rows: 3,
                })}
              </>
            ) : null}
            {!isGrammar && !isKanji && !isVocab ? (
              <>
                {field("word", "Word / expression", word || expression, (v) => {
                  setWord(v);
                  setExpression(v);
                })}
                {field("meaning", "Meaning", meaning, setMeaning, { multiline: true, rows: 3 })}
              </>
            ) : null}
            {field("notes", "Deck note", notes, setNotes, { multiline: true, rows: 3 })}
            {field("examples", "Examples (separate with a blank line)", examples, setExamples, {
              multiline: true,
              rows: 6,
            })}
          </div>
          <div className="cardEditActions">
            <button type="submit" className="button buttonPrimary" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
            <button type="button" className="button buttonSecondary" disabled={saving} onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
