"""Unit tests for deck fork helpers."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from app.db import connection, run_migrations
from app.repositories.cards import CardRepository
from app.repositories.decks import DeckRepository
from app.repositories.notes import NoteRepository
from app.repositories.reviews import ReviewRepository
from app.repositories.users import UserRepository
from app.services.deck_fork import (
    fork_deck,
    normalize_visibility,
    slugify_deck_name,
    unique_fork_name,
    unique_slug,
)


@pytest.fixture()
def db_path(tmp_path: Path) -> str:
    path = str(tmp_path / "fork.sqlite")
    os.environ["SQLITE_PATH"] = path
    run_migrations(path)
    return path


def test_normalize_visibility() -> None:
    assert normalize_visibility("PUBLIC") == "public"
    assert normalize_visibility("private") == "private"
    with pytest.raises(ValueError):
        normalize_visibility("friends")


def test_slugify_deck_name() -> None:
    assert slugify_deck_name("N5 Grammar!") == "n5-grammar"
    assert slugify_deck_name("  ") == "deck"


def test_unique_fork_name_and_slug(db_path: str) -> None:
    with connection(db_path) as conn:
        users = UserRepository(conn)
        u1 = users.create_user()
        decks = DeckRepository(conn)
        decks.create_deck(name="N5 Grammar (copy)", owner_user_id=u1)
        assert unique_fork_name(decks, "N5 Grammar", u1) == "N5 Grammar (copy 2)"
        decks.create_deck(name="Other", owner_user_id=u1, visibility="public", slug="other")
        assert unique_slug(decks, "other") != "other"
        conn.commit()


def test_fork_deck_does_not_copy_review_state(db_path: str) -> None:
    with connection(db_path) as conn:
        users = UserRepository(conn)
        owner = users.create_user()
        forker = users.create_user()
        decks = DeckRepository(conn)
        notes = NoteRepository(conn)
        cards = CardRepository(conn)
        reviews = ReviewRepository(conn)

        src = decks.create_deck(name="Src", owner_user_id=owner, visibility="public", slug="src")
        note_id = notes.upsert_note(source_type="grammar", level="N5", key="は", fields_json="{}")
        card_id = cards.upsert_card(
            note_id=note_id,
            deck_id=src,
            card_type="grammar_meaning_recognition",
            front_template=json.dumps({"e": "は"}),
            back_template=json.dumps({"m": "topic"}),
        )
        reviews.upsert_review_state(card_id=card_id, user_id=owner, due_at="2099-01-01T00:00:00Z", reps=5)

        result = fork_deck(conn=conn, source_deck_id=src, owner_user_id=forker)
        assert result["copied_cards"] == 1
        forked_cards = cards.list_cards_for_deck(result["deck_id"], limit=10)
        assert len(forked_cards) == 1
        assert reviews.get_review_state(forked_cards[0]["id"], forker) is None
        assert reviews.get_review_state(forked_cards[0]["id"], owner) is None
        conn.commit()

    with connection(db_path) as conn:
        users = UserRepository(conn)
        # reuse existing users from prior connection — look up via decks
        decks = DeckRepository(conn)
        owner_deck = decks.list_decks(owner_user_id=None)
        owner_id = next(d["owner_user_id"] for d in owner_deck if d["name"] == "Src")
        forker_id = next(d["owner_user_id"] for d in owner_deck if "(copy)" in (d["name"] or ""))
        with pytest.raises(LookupError):
            fork_deck(
                conn=conn,
                source_deck_id=decks.create_deck(name="Priv", owner_user_id=owner_id),
                owner_user_id=forker_id,
            )
