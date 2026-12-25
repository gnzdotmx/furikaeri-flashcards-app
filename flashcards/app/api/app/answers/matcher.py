"""Fuzzy answer matching for Write study mode.

Normalizes full/half width (NFKC), converts katakana→hiragana, and
compares case-insensitively for Latin text. Maps match quality to FSRS ratings.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Literal

from ..cards.types import CardType

MatchKind = Literal["correct", "partial", "wrong"]

RATING_FOR_MATCH: dict[MatchKind, str] = {
    "correct": "good",
    "partial": "hard",
    "wrong": "again",
}

TYPED_ANSWER_MAX_LEN = 500

_ALT_SPLIT_RE = re.compile(r"[,;/、・]+")
_WS_RE = re.compile(r"\s+")
_PAREN_RE = re.compile(r"\([^)]*\)|（[^）]*）")


def katakana_to_hiragana(s: str) -> str:
    """Convert full-width katakana to hiragana (Unicode: 0x60 offset)."""
    return "".join(chr(ord(c) - 0x60) if "\u30a1" <= c <= "\u30f6" else c for c in s)


def normalize_answer(s: str) -> str:
    """NFKC + strip + collapse whitespace + kana unify + lowercase Latin."""
    if not s:
        return ""
    t = unicodedata.normalize("NFKC", s)
    t = t.strip()
    t = _WS_RE.sub(" ", t)
    t = katakana_to_hiragana(t)
    return t.casefold()


def _split_alternatives(s: str) -> list[str]:
    parts = [p.strip() for p in _ALT_SPLIT_RE.split(s) if p.strip()]
    return parts if parts else ([s.strip()] if s.strip() else [])


def _similarity_ratio(a: str, b: str) -> float:
    """Simple character-set Jaccard-ish ratio for short strings; prefers length overlap."""
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    # Contained substring with reasonable length
    shorter, longer = (a, b) if len(a) <= len(b) else (b, a)
    if shorter in longer and len(shorter) >= max(2, int(len(longer) * 0.5)):
        return len(shorter) / len(longer)
    # Edit-distance-lite via SequenceMatcher would need difflib
    import difflib

    return difflib.SequenceMatcher(None, a, b).ratio()


@dataclass(frozen=True)
class MatchResult:
    match: MatchKind
    rating: str
    expected_answer: str
    expected_candidates: tuple[str, ...]


def collect_expected_answers(*, card_type: str, front: dict[str, Any], back: dict[str, Any]) -> list[str]:
    """Pick acceptable typed answers from card templates by card type."""
    meaning = str(back.get("meaning") or "").strip()
    reading = str(back.get("reading_kana") or front.get("reading_kana") or "").strip()
    word = str(back.get("word") or front.get("word") or "").strip()

    if card_type == CardType.GRAMMAR_STRUCTURE_PRODUCTION:
        structure = str(back.get("structure") or "").strip()
        return _split_alternatives(structure) if structure else []

    if card_type == CardType.GRAMMAR_CLOZE:
        answers: list[str] = []
        blank = str(front.get("blank") or "").strip()
        if blank:
            answers.append(blank)
        expr = str(back.get("expression") or front.get("expression") or "").strip()
        # Strip (romaji) notes then split だ / です style alternatives
        if expr:
            cleaned = _PAREN_RE.sub("", expr).strip()
            answers.extend(_split_alternatives(cleaned) if cleaned else [])
        # Dedupe preserving order
        seen: set[str] = set()
        out: list[str] = []
        for a in answers:
            if a and a not in seen:
                seen.add(a)
                out.append(a)
        return out

    if card_type in (
        CardType.VOCAB_MEANING_RECALL,
        CardType.KANJI_MEANING_RECALL,
        CardType.GRAMMAR_MEANING_RECOGNITION,
        CardType.KANJI_USAGE,
    ):
        return _split_alternatives(meaning) if meaning else []

    if card_type == CardType.VOCAB_READING_RECALL:
        return [reading] if reading else ([word] if word else [])

    if card_type == CardType.KANJI_READING_RECALL:
        answers = []
        for field in ("onyomi", "kunyomi"):
            raw = str(back.get(field) or "").strip()
            if raw:
                answers.extend(_split_alternatives(raw))
        return answers

    if card_type == CardType.VOCAB_LISTENING:
        out = []
        for v in (word, reading, meaning):
            if v:
                out.extend(_split_alternatives(v) if v == meaning else [v])
        return out

    # Fallback: meaning then reading
    if meaning:
        return _split_alternatives(meaning)
    if reading:
        return [reading]
    return []


def expected_display(candidates: list[str]) -> str:
    return ", ".join(c for c in candidates if c) if candidates else ""


def match_typed_answer(typed: str, expected: list[str]) -> MatchResult:
    """Compare typed input to expected answers; return match kind + rating."""
    expanded: list[str] = []
    for e in expected:
        if not e or not str(e).strip():
            continue
        alts = _split_alternatives(str(e))
        expanded.extend(alts if alts else [str(e).strip()])
    candidates = tuple(expanded)
    display = expected_display(list(candidates))
    typed_n = normalize_answer(typed)

    if not typed_n:
        return MatchResult(match="wrong", rating=RATING_FOR_MATCH["wrong"], expected_answer=display, expected_candidates=candidates)

    norms = [(raw, normalize_answer(raw)) for raw in candidates]
    norms = [(raw, n) for raw, n in norms if n]

    for _raw, n in norms:
        if typed_n == n:
            return MatchResult(
                match="correct",
                rating=RATING_FOR_MATCH["correct"],
                expected_answer=display,
                expected_candidates=candidates,
            )

    for _raw, n in norms:
        ratio = _similarity_ratio(typed_n, n)
        if ratio >= 0.85:
            return MatchResult(
                match="partial",
                rating=RATING_FOR_MATCH["partial"],
                expected_answer=display,
                expected_candidates=candidates,
            )
        # One side contained in the other (typo / incomplete English synonym)
        shorter, longer = (typed_n, n) if len(typed_n) <= len(n) else (n, typed_n)
        if len(shorter) >= 2 and shorter in longer and len(shorter) / len(longer) >= 0.5:
            return MatchResult(
                match="partial",
                rating=RATING_FOR_MATCH["partial"],
                expected_answer=display,
                expected_candidates=candidates,
            )

    return MatchResult(
        match="wrong",
        rating=RATING_FOR_MATCH["wrong"],
        expected_answer=display,
        expected_candidates=candidates,
    )


def parse_card_templates(front_template: str | None, back_template: str | None) -> tuple[dict[str, Any], dict[str, Any]]:
    def _parse(raw: str | None) -> dict[str, Any]:
        if not raw:
            return {}
        try:
            data = json.loads(raw)
        except (json.JSONDecodeError, TypeError):
            return {}
        return data if isinstance(data, dict) else {}

    return _parse(front_template), _parse(back_template)


def match_card_typed_answer(*, card_type: str, front_template: str | None, back_template: str | None, typed_answer: str) -> MatchResult:
    front, back = parse_card_templates(front_template, back_template)
    expected = collect_expected_answers(card_type=card_type, front=front, back=back)
    return match_typed_answer(typed_answer, expected)
