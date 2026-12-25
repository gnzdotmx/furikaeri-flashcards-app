"""Fork (clone) a public deck into the current user's private library."""

from __future__ import annotations

import re
import uuid

from ..repositories.cards import CardRepository
from ..repositories.decks import DeckRepository
from ..repositories.notes import NoteRepository

_VISIBILITY_PRIVATE = "private"
_VISIBILITY_PUBLIC = "public"
_VALID_VISIBILITIES = frozenset({_VISIBILITY_PRIVATE, _VISIBILITY_PUBLIC})


def normalize_visibility(value: str) -> str:
    v = (value or "").strip().lower()
    if v not in _VALID_VISIBILITIES:
        raise ValueError(f"visibility must be one of: {', '.join(sorted(_VALID_VISIBILITIES))}")
    return v


def slugify_deck_name(name: str) -> str:
    """Build a URL-safe slug from a deck name."""
    s = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")
    return (s[:80] if s else "deck")


def unique_slug(decks: DeckRepository, base: str, *, exclude_deck_id: str | None = None) -> str:
    """Return a unique slug, appending a short suffix on collision."""
    candidate = base or "deck"
    existing = decks.get_deck_by_slug(candidate)
    if not existing or (exclude_deck_id and existing.get("id") == exclude_deck_id):
        return candidate
    for _ in range(20):
        suffix = uuid.uuid4().hex[:6]
        candidate = f"{base[:70]}-{suffix}"
        existing = decks.get_deck_by_slug(candidate)
        if not existing or (exclude_deck_id and existing.get("id") == exclude_deck_id):
            return candidate
    return f"{base[:60]}-{uuid.uuid4().hex}"


def unique_fork_name(decks: DeckRepository, source_name: str, owner_user_id: str) -> str:
    """Pick a name that does not collide within the owner's library."""
    base = (source_name or "Deck").strip() or "Deck"
    candidate = f"{base} (copy)"
    if not decks.get_deck_by_name(candidate, owner_user_id=owner_user_id):
        return candidate
    i = 2
    while True:
        candidate = f"{base} (copy {i})"
        if not decks.get_deck_by_name(candidate, owner_user_id=owner_user_id):
            return candidate
        i += 1
        if i > 10_000:
            return f"{base} (copy {uuid.uuid4().hex[:8]})"


def fork_deck(
    *,
    conn,
    source_deck_id: str,
    owner_user_id: str,
) -> dict:
    """Clone a public deck's notes/cards into a new private deck for owner_user_id.

    Reuses existing notes by (source_type, level, key) — same as import — and creates
    new cards on the forked deck. Does **not** copy review_state or card_study_notes.
    """
    decks = DeckRepository(conn)
    notes = NoteRepository(conn)
    cards = CardRepository(conn)

    source = decks.get_deck(source_deck_id)
    if not source or source.get("visibility") != _VISIBILITY_PUBLIC:
        raise LookupError("deck not found")

    fork_name = unique_fork_name(decks, str(source.get("name") or "Deck"), owner_user_id)
    source_desc = (source.get("description") or "").strip()
    fork_note = f"Forked from: {source.get('name')}"
    desc = f"{source_desc}\n\n{fork_note}" if source_desc else fork_note

    new_deck_id = decks.create_deck(
        name=fork_name,
        description=desc,
        owner_user_id=owner_user_id,
        visibility=_VISIBILITY_PRIVATE,
    )

    source_cards = cards.list_cards_for_deck(source_deck_id, limit=50_000)
    note_cache: dict[str, str] = {}
    copied = 0
    for card in source_cards:
        note_id = str(card["note_id"])
        if note_id not in note_cache:
            note = notes.get_note(note_id)
            if not note:
                continue
            # Reuse by natural key; do not overwrite fields_json of an existing note.
            existing = notes.get_note_by_key(
                source_type=str(note["source_type"]),
                level=str(note["level"]),
                key=str(note["key"]),
            )
            if existing:
                note_cache[note_id] = str(existing["id"])
            else:
                new_note_id = notes.upsert_note(
                    source_type=str(note["source_type"]),
                    level=str(note["level"]),
                    key=str(note["key"]),
                    fields_json=str(note.get("fields_json") or "{}"),
                    source_url=note.get("source_url"),
                )
                note_cache[note_id] = new_note_id
        target_note_id = note_cache[note_id]
        cards.upsert_card(
            note_id=target_note_id,
            deck_id=new_deck_id,
            card_type=str(card["card_type"]),
            front_template=card.get("front_template"),
            back_template=card.get("back_template"),
            tags_json=str(card.get("tags_json") or "[]"),
            card_id=str(uuid.uuid4()),
        )
        copied += 1

    return {
        "deck_id": new_deck_id,
        "deck_name": fork_name,
        "source_deck_id": source_deck_id,
        "copied_cards": copied,
        "visibility": _VISIBILITY_PRIVATE,
    }
