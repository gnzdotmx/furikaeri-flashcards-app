"""Tests for app.routes (API endpoints)."""

import io
import os
import tempfile
import uuid
from pathlib import Path
import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient

from app.main import create_app
from app.routes import router as api_router


@pytest.fixture(autouse=True)
def _bypass_rate_limit_in_tests():
    """Set TESTING=1 so rate_limit_middleware skips limits (avoids 429 in import/sync tests)."""
    old = os.environ.get("TESTING")
    os.environ["TESTING"] = "1"
    try:
        yield
    finally:
        if old is None:
            os.environ.pop("TESTING", None)
        else:
            os.environ["TESTING"] = old


# JWT secret for tests (required by settings; at least 32 chars for HS256).
_TEST_JWT_SECRET = "test-jwt-secret-at-least-32-bytes-for-hs256"


class _AuthClient:
    """Wraps TestClient and injects Authorization header for protected API routes."""

    def __init__(self, client: TestClient, token: str):
        self._client = client
        self._headers = {"Authorization": f"Bearer {token}"}
        self._drop_session_cookie()

    def _drop_session_cookie(self) -> None:
        """Keep client Bearer-only so CSRF middleware stays exempt (e.g. after /me Set-Cookie)."""
        from app.auth.dependencies import SESSION_COOKIE_NAME

        self._client.cookies.delete(SESSION_COOKIE_NAME)

    def _merge_headers(self, kwargs):
        h = kwargs.get("headers") or {}
        return {**self._headers, **h}

    def get(self, url, **kwargs):
        kwargs["headers"] = self._merge_headers(kwargs)
        response = self._client.get(url, **kwargs)
        self._drop_session_cookie()
        return response

    def post(self, url, **kwargs):
        kwargs["headers"] = self._merge_headers(kwargs)
        response = self._client.post(url, **kwargs)
        self._drop_session_cookie()
        return response

    def put(self, url, **kwargs):
        kwargs["headers"] = self._merge_headers(kwargs)
        response = self._client.put(url, **kwargs)
        self._drop_session_cookie()
        return response

    def patch(self, url, **kwargs):
        kwargs["headers"] = self._merge_headers(kwargs)
        response = self._client.patch(url, **kwargs)
        self._drop_session_cookie()
        return response

    def delete(self, url, **kwargs):
        kwargs["headers"] = self._merge_headers(kwargs)
        response = self._client.delete(url, **kwargs)
        self._drop_session_cookie()
        return response

    @property
    def app(self):
        return self._client.app

    @property
    def cookies(self):
        return self._client.cookies


def _test_client():
    """Create a test client with a unique DB so the app and test use the same DB."""
    tmp = Path(tempfile.mkdtemp(prefix="furikaeri_routes_"))
    db_path = str(tmp / "test.sqlite")
    os.environ["SQLITE_PATH"] = db_path
    os.environ["DATA_DIR"] = str(tmp)
    os.environ["AUDIO_CACHE_DIR"] = str(tmp / "audio_cache")
    os.environ["JWT_SECRET"] = _TEST_JWT_SECRET
    app = create_app()
    return TestClient(app)


def _test_client_with_auth():
    """Client that has registered a user and sends Bearer token on every request."""
    client = _test_client()
    r = client.post(
        "/api/auth/register",
        json={"username": "testuser", "email": "test@example.com", "password": "pass123456"},
    )
    assert r.status_code == 200, (r.status_code, r.text)
    token = r.json()["access_token"]
    return _AuthClient(client, token)


def _test_client_same_db():
    """
    Client and DB path guaranteed to be the same; client is authenticated.
    Yields (client, sqlite_path).
    """
    client = _test_client()
    r = client.post(
        "/api/auth/register",
        json={"username": "testuser", "email": "test@example.com", "password": "pass123456"},
    )
    assert r.status_code == 200, (r.status_code, r.text)
    token = r.json()["access_token"]
    auth_client = _AuthClient(client, token)
    app = getattr(client, "app", None)
    db_path = getattr(app.state, "sqlite_path", None) if app else None
    if not db_path:
        db_path = str(Path(os.environ["SQLITE_PATH"]).resolve())
    yield auth_client, db_path


def _sqlite_path():
    return os.environ["SQLITE_PATH"]


# --- Routes package structure ---


def test_routes_package_exposes_expected_paths():
    """Ensure the modular routes package registers all expected API path prefixes."""
    # Paths that must exist when app is mounted with prefix /api
    expected_prefixes = (
        "/auth/register",
        "/auth/login",
        "/auth/logout",
        "/auth/me",
        "/sessions/start",
        "/sessions/{session_id}/next",
        "/sessions/{session_id}/answer",
        "/decks",
        "/decks/public",
        "/decks/{deck_id}",
        "/decks/{deck_id}/fork",
        "/decks/{deck_id}/cards",
        "/decks/{deck_id}/leeches",
        "/decks/{deck_id}/labels",
        "/folders",
        "/folders/{folder_id}",
        "/cards/{card_id}/suspend",
        "/cards/{card_id}/study-note",
        "/cards/{card_id}/star",
        "/cards/{card_id}",
        "/search/examples",
        "/notes",
        "/exports/decks/{deck_id}/cards.csv",
        "/events",
        "/users/settings",
        "/metrics/summary",
        "/tts/to-kana",
        "/tts",
        "/imports/sync",
        "/imports/grammar",
        "/imports/kanji",
        "/imports/vocabulary",
    )
    routes = [r.path for r in api_router.routes if hasattr(r, "path")]
    for prefix in expected_prefixes:
        assert any(prefix in p or p == prefix for p in routes), f"Expected path like {prefix!r} in registered routes: {routes[:5]}..."


# --- Decks & cards ---


def test_api_decks_require_auth() -> None:
    """Protected routes return 401 without Bearer token."""
    client = _test_client()
    res = client.get("/api/decks")
    assert res.status_code == 401


def test_api_decks_list() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/decks")
    assert res.status_code == 200
    data = res.json()
    assert "decks" in data


def test_api_delete_deck_success() -> None:
    from app.db import connection
    from app.repositories.decks import DeckRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="Delete Me", description="")
            conn.commit()
        res = client.delete(f"/api/decks/{deck_id}")
        assert res.status_code == 200
        assert res.json()["deleted"] is True
        with connection(db_path) as conn:
            assert DeckRepository(conn).get_deck(deck_id) is None
        break


def test_api_delete_deck_forbidden_for_non_owner() -> None:
    """Non-owner receives 403 on delete."""
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client()
    r1 = client.post(
        "/api/auth/register",
        json={"username": "owner1", "email": "owner1@example.com", "password": "pass123456"},
    )
    assert r1.status_code == 200
    owner = _AuthClient(client, r1.json()["access_token"])
    owner_id = r1.json()["user"]["id"]

    r2 = client.post(
        "/api/auth/register",
        json={"username": "other2", "email": "other2@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    other = _AuthClient(client, r2.json()["access_token"])

    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(
            name="Owned Deck", description="", owner_user_id=owner_id
        )
        conn.commit()

    res = other.delete(f"/api/decks/{deck_id}")
    assert res.status_code == 403
    assert "owner" in (res.json().get("detail") or "").lower()
    res_ok = owner.delete(f"/api/decks/{deck_id}")
    assert res_ok.status_code == 200


def test_api_decks_list_scoped_to_owner() -> None:
    """GET /decks returns owned decks and shared (NULL owner), not other users' decks."""
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client()
    r1 = client.post(
        "/api/auth/register",
        json={"username": "listowner", "email": "listowner@example.com", "password": "pass123456"},
    )
    assert r1.status_code == 200
    user_a = _AuthClient(client, r1.json()["access_token"])
    user_a_id = r1.json()["user"]["id"]

    r2 = client.post(
        "/api/auth/register",
        json={"username": "listother", "email": "listother@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    user_b = _AuthClient(client, r2.json()["access_token"])
    user_b_id = r2.json()["user"]["id"]

    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        decks = DeckRepository(conn)
        owned_a = decks.create_deck(name="A Private", description="", owner_user_id=user_a_id)
        owned_b = decks.create_deck(name="B Private", description="", owner_user_id=user_b_id)
        shared = decks.create_deck(name="Shared", description="", owner_user_id=None)
        conn.commit()

    res_a = user_a.get("/api/decks")
    assert res_a.status_code == 200
    ids_a = {d["id"] for d in res_a.json()["decks"]}
    assert owned_a in ids_a
    assert shared in ids_a
    assert owned_b not in ids_a

    res_b = user_b.get("/api/decks")
    assert res_b.status_code == 200
    ids_b = {d["id"] for d in res_b.json()["decks"]}
    assert owned_b in ids_b
    assert shared in ids_b
    assert owned_a not in ids_b


def test_api_import_assigns_owner_user_id() -> None:
    """New imports set owner_user_id to the current user."""
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client()
    r = client.post(
        "/api/auth/register",
        json={"username": "importer", "email": "importer@example.com", "password": "pass123456"},
    )
    assert r.status_code == 200
    auth = _AuthClient(client, r.json()["access_token"])
    user_id = r.json()["user"]["id"]

    csv_content = b"japanese_expression,english_meaning\nword1,meaning1\n"
    res = auth.post(
        "/api/imports/grammar",
        data={"level": "N5", "deck_name": "Owned Import"},
        files={"file": ("g.csv", io.BytesIO(csv_content), "text/csv")},
    )
    assert res.status_code == 200
    deck_id = res.json()["deck_id"]
    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        deck = DeckRepository(conn).get_deck(deck_id)
        assert deck is not None
        assert deck["owner_user_id"] == user_id


def test_api_export_deck_csv_forbidden_for_non_owner() -> None:
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client()
    r1 = client.post(
        "/api/auth/register",
        json={"username": "expowner", "email": "expowner@example.com", "password": "pass123456"},
    )
    assert r1.status_code == 200
    owner_id = r1.json()["user"]["id"]

    r2 = client.post(
        "/api/auth/register",
        json={"username": "expother", "email": "expother@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    other = _AuthClient(client, r2.json()["access_token"])

    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(
            name="Export Owned", description="", owner_user_id=owner_id
        )
        conn.commit()

    res = other.get(f"/api/exports/decks/{deck_id}/cards.csv")
    assert res.status_code == 403


def test_api_delete_deck_not_found() -> None:
    client = _test_client_with_auth()
    res = client.delete("/api/decks/nonexistent-deck-id")
    assert res.status_code == 404


def test_api_delete_deck_id_too_long() -> None:
    client = _test_client_with_auth()
    res = client.delete("/api/decks/" + "x" * 81)
    assert res.status_code == 400


def test_api_deck_cards_empty() -> None:
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client_with_auth()
    with connection(_sqlite_path()) as conn:
        deck_id = DeckRepository(conn).create_deck(name="RTest", description="")
        conn.commit()
    res = client.get(f"/api/decks/{deck_id}/cards")
    assert res.status_code == 200
    data = res.json()
    assert "cards" in data
    assert "counts_by_type" in data


def test_api_deck_labels_empty() -> None:
  from app.db import connection
  from app.repositories.decks import DeckRepository
  for client, db_path in _test_client_same_db():
      with connection(db_path) as conn:
          deck_id = DeckRepository(conn).create_deck(name="Labels", description="")
          conn.commit()
      res = client.get(f"/api/decks/{deck_id}/labels")
      break
  assert res.status_code == 200
  data = res.json()
  assert data["deck_id"] == deck_id
  assert data["labels"] == []


def test_api_deck_cards_deck_id_too_long() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/decks/" + "x" * 81 + "/cards")
    assert res.status_code == 400


def test_api_search_examples() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/search/examples?q=test&limit=10")
    assert res.status_code == 200
    data = res.json()
    assert "cards" in data
    assert data["query"] == "test"


def test_api_version() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/version")
    assert res.status_code == 200
    data = res.json()
    assert "app_version" in data


# --- Notes ---


def test_api_notes_list() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/notes")
    assert res.status_code == 200
    data = res.json()
    assert "notes" in data
    res2 = client.get("/api/notes?source_type=grammar&level=N5")
    assert res2.status_code == 200


def test_api_notes_invalid_source_type() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/notes?source_type=invalid")
    assert res.status_code == 400


def test_api_notes_level_too_long() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/notes?level=" + "x" * 17)
    assert res.status_code == 400


# --- Card study notes (per-user; separate from content `notes` table) ---


def test_api_card_study_note_requires_auth() -> None:
    client = _test_client()
    res = client.get("/api/cards/any-card-id/study-note")
    assert res.status_code == 401


def test_api_patch_card_requires_auth() -> None:
    client = _test_client()
    res = client.patch("/api/cards/any-card-id", json={"front": {"word": "x"}})
    assert res.status_code == 401


def test_api_patch_card_success_and_export() -> None:
    """Owner can PATCH front/back; changes persist and appear in CSV export."""
    import json

    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            me = client.get("/api/auth/me")
            assert me.status_code == 200
            owner_id = me.json()["id"]
            deck_id = DeckRepository(conn).create_deck(
                name="EditDeck", description="", owner_user_id=owner_id
            )
            note_id = NoteRepository(conn).upsert_note(
                source_type="vocabulary",
                level="N5",
                key="食べる",
                fields_json=json.dumps(
                    {"word": "食べる", "reading_kana": "たべる", "meaning": "to eat", "examples": []},
                    ensure_ascii=False,
                ),
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id,
                deck_id=deck_id,
                card_type="vocab_meaning_recall",
                front_template=json.dumps(
                    {"word": "食べる", "reading_kana": "たべる", "prompt": "Recall meaning."},
                    ensure_ascii=False,
                ),
                back_template=json.dumps(
                    {"word": "食べる", "reading_kana": "たべる", "meaning": "to eat", "examples": []},
                    ensure_ascii=False,
                ),
            )
            conn.commit()

        res = client.patch(
            f"/api/cards/{card_id}",
            json={
                "front": {"word": "食べる", "reading_kana": "たべる", "prompt": "Recall meaning."},
                "back": {
                    "word": "食べる",
                    "reading_kana": "たべる",
                    "meaning": "to eat (food)",
                    "notes": "hint: taberu",
                    "examples": ["ご飯を食べる。"],
                },
            },
        )
        assert res.status_code == 200, res.text
        body = res.json()
        back = json.loads(body["back_template"])
        assert back["meaning"] == "to eat (food)"
        assert back["notes"] == "hint: taberu"

        with connection(db_path) as conn:
            card = CardRepository(conn).get_card_full_by_id(card_id)
            assert card is not None
            assert "to eat (food)" in (card["back_template"] or "")
            note = NoteRepository(conn).get_note(note_id)
            assert note is not None
            fields = json.loads(note["fields_json"])
            assert fields["meaning"] == "to eat (food)"
            assert fields["notes"] == "hint: taberu"

        export = client.get(f"/api/exports/decks/{deck_id}/cards.csv")
        assert export.status_code == 200
        assert "to eat (food)" in export.text
        assert "hint: taberu" in export.text
        break


def test_api_patch_card_forbidden_for_non_owner() -> None:
    import json

    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    tmp = Path(tempfile.mkdtemp(prefix="furikaeri_patch_card_"))
    db_path = str(tmp / "test.sqlite")
    os.environ["SQLITE_PATH"] = db_path
    os.environ["DATA_DIR"] = str(tmp)
    os.environ["AUDIO_CACHE_DIR"] = str(tmp / "audio_cache")
    os.environ["JWT_SECRET"] = _TEST_JWT_SECRET
    app = create_app()
    shared = TestClient(app)

    r_owner = shared.post(
        "/api/auth/register",
        json={"username": "sharedowner", "email": "sharedowner@example.com", "password": "pass123456"},
    )
    assert r_owner.status_code == 200
    owner_tok = r_owner.json()["access_token"]
    owner_id = r_owner.json()["user"]["id"]
    owner = _AuthClient(shared, owner_tok)

    r_other = shared.post(
        "/api/auth/register",
        json={"username": "sharedother", "email": "sharedother@example.com", "password": "pass123456"},
    )
    assert r_other.status_code == 200
    other = _AuthClient(shared, r_other.json()["access_token"])

    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(
            name="Owned Edit", description="", owner_user_id=owner_id
        )
        note_id = NoteRepository(conn).upsert_note(
            source_type="grammar", level="N5", key="だ", fields_json="{}"
        )
        card_id = CardRepository(conn).upsert_card(
            note_id=note_id,
            deck_id=deck_id,
            card_type="grammar_meaning_recognition",
            front_template=json.dumps({"expression": "だ"}),
            back_template=json.dumps({"meaning": "is"}),
        )
        conn.commit()

    res_forbidden = other.patch(
        f"/api/cards/{card_id}",
        json={"back": {"meaning": "hacked"}},
    )
    assert res_forbidden.status_code == 403

    res_ok = owner.patch(
        f"/api/cards/{card_id}",
        json={"back": {"meaning": "copula"}},
    )
    assert res_ok.status_code == 200
    assert "copula" in res_ok.json()["back_template"]


def test_api_patch_card_invalid_json_422() -> None:
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="BadPatch", description="")
            note_id = NoteRepository(conn).upsert_note(
                source_type="grammar", level="N5", key="を", fields_json="{}"
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id,
                deck_id=deck_id,
                card_type="grammar_meaning_recognition",
                front_template="{}",
                back_template="{}",
            )
            conn.commit()

        # Non-object front → Pydantic 422
        res = client.patch(f"/api/cards/{card_id}", json={"front": "not-an-object"})
        assert res.status_code == 422

        # Nested object values rejected by our validator
        res2 = client.patch(
            f"/api/cards/{card_id}",
            json={"front": {"bad": {"nested": True}}},
        )
        assert res2.status_code == 422

        # Empty body (neither front nor back)
        res3 = client.patch(f"/api/cards/{card_id}", json={})
        assert res3.status_code == 422
        break


def test_api_patch_card_unknown_card() -> None:
    client = _test_client_with_auth()
    fake_id = str(uuid.uuid4())
    res = client.patch(f"/api/cards/{fake_id}", json={"front": {"word": "x"}})
    assert res.status_code == 404


def test_api_card_study_note_crud() -> None:
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="NoteDeck", description="")
            note_id = NoteRepository(conn).upsert_note(
                source_type="grammar", level="N5", key="expr", fields_json="{}"
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition"
            )
            conn.commit()
        break

    r0 = client.get(f"/api/cards/{card_id}/study-note")
    assert r0.status_code == 200
    assert r0.json()["body"] is None

    r_bad = client.put(f"/api/cards/{card_id}/study-note", json={"body": "   "})
    assert r_bad.status_code == 400

    r1 = client.put(f"/api/cards/{card_id}/study-note", json={"body": "  hello  "})
    assert r1.status_code == 200
    assert r1.json()["body"] == "hello"

    r2 = client.get(f"/api/cards/{card_id}/study-note")
    assert r2.status_code == 200
    assert r2.json()["body"] == "hello"

    r3 = client.delete(f"/api/cards/{card_id}/study-note")
    assert r3.status_code == 200

    r4 = client.get(f"/api/cards/{card_id}/study-note")
    assert r4.status_code == 200
    assert r4.json()["body"] is None

    r5 = client.delete(f"/api/cards/{card_id}/study-note")
    assert r5.status_code == 404


def test_api_card_study_note_unknown_card() -> None:
    client = _test_client_with_auth()
    fake_id = str(uuid.uuid4())
    res = client.put(f"/api/cards/{fake_id}/study-note", json={"body": "x"})
    assert res.status_code == 404


def test_api_card_star_requires_auth() -> None:
    client = _test_client()
    res = client.post("/api/cards/any-card-id/star")
    assert res.status_code == 401


def test_api_card_star_crud() -> None:
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="StarDeck", description="")
            note_id = NoteRepository(conn).upsert_note(
                source_type="grammar", level="N5", key="star-expr", fields_json="{}"
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition"
            )
            conn.commit()
        break

    r0 = client.get(f"/api/cards/{card_id}/star")
    assert r0.status_code == 200
    assert r0.json()["starred"] is False

    r1 = client.post(f"/api/cards/{card_id}/star")
    assert r1.status_code == 200
    assert r1.json()["starred"] is True

    r2 = client.get(f"/api/cards/{card_id}/star")
    assert r2.status_code == 200
    assert r2.json()["starred"] is True

    # Idempotent re-star
    r1b = client.post(f"/api/cards/{card_id}/star")
    assert r1b.status_code == 200
    assert r1b.json()["starred"] is True

    r3 = client.delete(f"/api/cards/{card_id}/star")
    assert r3.status_code == 200
    assert r3.json()["starred"] is False

    r4 = client.get(f"/api/cards/{card_id}/star")
    assert r4.status_code == 200
    assert r4.json()["starred"] is False

    r5 = client.delete(f"/api/cards/{card_id}/star")
    assert r5.status_code == 404


def test_api_card_star_unknown_card() -> None:
    client = _test_client_with_auth()
    fake_id = str(uuid.uuid4())
    res = client.post(f"/api/cards/{fake_id}/star")
    assert res.status_code == 404


def test_api_sessions_starred_only_filters_to_starred_cards() -> None:
    """starred_only session returns only cards the user has starred."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository

    for client, db_path in _test_client_same_db():
        me = client.get("/api/auth/me")
        assert me.status_code == 200
        user_id = me.json()["id"]
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="Stars", description="")
            note_a = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="a", fields_json="{}")
            note_b = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="b", fields_json="{}")
            card_starred = CardRepository(conn).upsert_card(
                note_id=note_a, deck_id=deck_id, card_type="grammar_meaning_recognition"
            )
            card_plain = CardRepository(conn).upsert_card(
                note_id=note_b, deck_id=deck_id, card_type="grammar_meaning_recognition"
            )
            ReviewRepository(conn).upsert_review_state(
                card_id=card_starred, user_id=user_id, due_at="2020-01-01T00:00:00Z"
            )
            ReviewRepository(conn).upsert_review_state(
                card_id=card_plain, user_id=user_id, due_at="2020-01-01T00:00:00Z"
            )
            conn.commit()

        star = client.post(f"/api/cards/{card_starred}/star")
        assert star.status_code == 200

        start = client.post("/api/sessions/start", json={"deck_id": deck_id, "starred_only": True})
        assert start.status_code == 200
        session_id = start.json()["session_id"]
        next_res = client.get(f"/api/sessions/{session_id}/next")
        assert next_res.status_code == 200
        data = next_res.json()
        assert data["kind"] in ("due", "new", "learning")
        assert data["card"]["id"] == card_starred
        break


def test_api_sessions_starred_only_empty_returns_done() -> None:
    """starred_only with no starred cards ends immediately (kind=done)."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository

    for client, db_path in _test_client_same_db():
        me = client.get("/api/auth/me")
        assert me.status_code == 200
        user_id = me.json()["id"]
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="NoStars", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="x", fields_json="{}")
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition"
            )
            ReviewRepository(conn).upsert_review_state(
                card_id=card_id, user_id=user_id, due_at="2020-01-01T00:00:00Z"
            )
            conn.commit()

        start = client.post("/api/sessions/start", json={"deck_id": deck_id, "starred_only": True})
        assert start.status_code == 200
        session_id = start.json()["session_id"]
        next_res = client.get(f"/api/sessions/{session_id}/next")
        assert next_res.status_code == 200
        assert next_res.json()["kind"] == "done"
        break


# --- Sessions ---


def test_api_sessions_start_success() -> None:
    from app.db import connection
    from app.repositories.decks import DeckRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="Study", description="")
            conn.commit()
        res = client.post("/api/sessions/start", json={"deck_id": deck_id, "mode": "mixed"})
        break
    assert res.status_code == 200
    data = res.json()
    assert "session_id" in data
    assert data["deck"]["id"] == deck_id
    assert "due_now" in data
    assert "new_available" in data


def test_api_sessions_start_deck_not_found() -> None:
    client = _test_client_with_auth()
    res = client.post("/api/sessions/start", json={"deck_id": "nonexistent-deck-id"})
    assert res.status_code == 404


def test_api_sessions_next_not_found() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/sessions/nonexistent-session-id/next")
    assert res.status_code == 404


def test_api_sessions_next_id_too_long() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/sessions/" + "x" * 81 + "/next")
    assert res.status_code == 400


def test_api_sessions_next_returns_done_when_no_cards() -> None:
    from app.db import connection
    from app.repositories.decks import DeckRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="Empty", description="")
            conn.commit()
        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        break
    assert start.status_code == 200
    session_id = start.json()["session_id"]
    res = client.get(f"/api/sessions/{session_id}/next")
    assert res.status_code == 200
    assert res.json()["kind"] == "done"


def test_api_sessions_answer_not_found() -> None:
    client = _test_client_with_auth()
    res = client.post(
        "/api/sessions/fake-session/answer",
        json={"card_id": "fake-card", "rating": "good", "time_ms": 1000},
    )
    assert res.status_code == 404


def test_api_sessions_answer_session_id_too_long() -> None:
    client = _test_client_with_auth()
    res = client.post(
        "/api/sessions/" + "x" * 81 + "/answer",
        json={"card_id": "some-card", "rating": "good", "time_ms": 1000},
    )
    assert res.status_code == 400
    assert "session_id" in (res.json().get("detail") or "").lower()


def test_api_sessions_answer_logs_warning_when_bandit_fails_but_returns_200() -> None:
    """When Bandit/FSRS update raises, answer is still saved and we log a warning."""
    from unittest.mock import patch

    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            deck_id = DeckRepository(conn).create_deck(name="LogTest", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="k", fields_json="{}")
            card_id = CardRepository(conn).upsert_card(note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition")
            ReviewRepository(conn).upsert_review_state(card_id=card_id, user_id=user_id, due_at="2020-01-01T00:00:00Z")
            conn.commit()
        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        assert start.status_code == 200
        session_id = start.json()["session_id"]
        next_res = client.get(f"/api/sessions/{session_id}/next")
        assert next_res.status_code == 200
        if next_res.json().get("kind") == "done":
            pytest.skip("no card in session")
        card_id = next_res.json()["card"]["id"]
        with patch("app.services.session_service.logger") as mock_log:
            with patch("app.services.session_service.BanditRepository") as mock_bandit_cls:
                mock_repo = mock_bandit_cls.return_value
                mock_repo.update_arm.side_effect = RuntimeError("Bandit update failed")
                res = client.post(
                    f"/api/sessions/{session_id}/answer",
                    json={"card_id": card_id, "rating": "good", "time_ms": 1000},
                )
        assert res.status_code == 200
        assert res.json().get("ok") is True
        mock_log.warning.assert_called_once()
        call_msg = mock_log.warning.call_args[0][0]
        assert "Bandit" in call_msg or "answer still saved" in call_msg
        break


def test_api_sessions_full_flow_one_card() -> None:
    """Start session, get next (one card), submit answer."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            deck_id = DeckRepository(conn).create_deck(name="Flow", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="k", fields_json="{}")
            card_id = CardRepository(conn).upsert_card(note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition")
            ReviewRepository(conn).upsert_review_state(card_id=card_id, user_id=user_id, due_at="2020-01-01T00:00:00Z")
            conn.commit()
        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        break
    assert start.status_code == 200
    session_id = start.json()["session_id"]
    next_res = client.get(f"/api/sessions/{session_id}/next")
    assert next_res.status_code == 200
    data = next_res.json()
    if data["kind"] == "done":
        return
    assert data["kind"] in ("due", "new", "learning")
    card_id = data["card"]["id"]
    answer = client.post(
        f"/api/sessions/{session_id}/answer",
        json={"card_id": card_id, "rating": "good", "time_ms": 1500},
    )
    assert answer.status_code == 200
    assert answer.json()["ok"] is True
    assert "next_due_at" in answer.json()


def test_api_sessions_integration_start_next_answer_next_or_done() -> None:
    """Integration: start session → get next card → submit answer → get next (card or done)."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            deck_id = DeckRepository(conn).create_deck(name="Integration", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="int1", fields_json="{}")
            card_id = CardRepository(conn).upsert_card(note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition")
            ReviewRepository(conn).upsert_review_state(card_id=card_id, user_id=user_id, due_at="2020-01-01T00:00:00Z")
            conn.commit()
        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        assert start.status_code == 200, start.text
        session_id = start.json()["session_id"]

        next1 = client.get(f"/api/sessions/{session_id}/next")
        assert next1.status_code == 200
        data1 = next1.json()
        assert data1["kind"] in ("done", "due", "new", "learning")

        if data1["kind"] == "done":
            return

        card_id = data1["card"]["id"]
        answer = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card_id, "rating": "good", "time_ms": 1000},
        )
        assert answer.status_code == 200
        assert answer.json().get("ok") is True

        next2 = client.get(f"/api/sessions/{session_id}/next")
        assert next2.status_code == 200
        data2 = next2.json()
        assert data2["kind"] in ("done", "due", "new", "learning")
        break


def test_api_sessions_next_with_label_filter_does_not_error() -> None:
    """Start a session and call /sessions/{id}/next with a label filter; must not raise SQL ESCAPE errors."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            deck_id = DeckRepository(conn).create_deck(name="LabelDeck", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="k", fields_json="{}")
            # Store a label:* tag in tags_json so label filter has a match target.
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id,
                deck_id=deck_id,
                card_type="grammar_meaning_recognition",
                tags_json='["source:grammar","level:N5","type:grammar_meaning_recognition","label:test_label"]',
            )
            ReviewRepository(conn).upsert_review_state(
                card_id=card_id,
                user_id=user_id,
                due_at="2020-01-01T00:00:00Z",
            )
            conn.commit()
        # Start a session normally
        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        assert start.status_code == 200
        session_id = start.json()["session_id"]
        # Request next card with label filter; this used to surface a sqlite ESCAPE error if SQL was invalid.
        next_res = client.get(f"/api/sessions/{session_id}/next?label=label:test_label")
        assert next_res.status_code == 200
        data = next_res.json()
        if data["kind"] != "done":
            assert data["card"]["id"] == card_id
        break


def test_api_sessions_start_include_listening_false_excludes_listening_cards() -> None:
    """When include_listening is false, vocab_listening cards are not shown in the session."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            deck_id = DeckRepository(conn).create_deck(name="Listen", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="vocab", level="N5", key="k", fields_json="{}")
            card_id = CardRepository(conn).upsert_card(note_id=note_id, deck_id=deck_id, card_type="vocab_listening")
            ReviewRepository(conn).upsert_review_state(card_id=card_id, user_id=user_id, due_at="2020-01-01T00:00:00Z")
            conn.commit()
        start = client.post("/api/sessions/start", json={"deck_id": deck_id, "include_listening": False})
        break
    assert start.status_code == 200
    session_id = start.json()["session_id"]
    next_res = client.get(f"/api/sessions/{session_id}/next")
    assert next_res.status_code == 200
    # Only card is listening and we excluded it, so session is done
    assert next_res.json()["kind"] == "done"


def test_api_sessions_start_include_listening_true_includes_listening_cards() -> None:
    """When include_listening is true (default), listening cards can be shown."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            deck_id = DeckRepository(conn).create_deck(name="Mix", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="vocab", level="N5", key="k", fields_json="{}")
            card_id = CardRepository(conn).upsert_card(note_id=note_id, deck_id=deck_id, card_type="vocab_listening")
            ReviewRepository(conn).upsert_review_state(card_id=card_id, user_id=user_id, due_at="2020-01-01T00:00:00Z")
            conn.commit()
        start = client.post("/api/sessions/start", json={"deck_id": deck_id, "include_listening": True})
        break
    assert start.status_code == 200
    session_id = start.json()["session_id"]
    next_res = client.get(f"/api/sessions/{session_id}/next")
    assert next_res.status_code == 200
    data = next_res.json()
    assert data["kind"] in ("due", "new", "learning")
    assert data["card"]["card_type"] == "vocab_listening"


def _create_deck_with_cards(client, db_path, *, count: int = 3):
    """Helper: create deck with `count` grammar cards. Returns (deck_id, card_ids)."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(name="LearnDeck", description="")
        card_ids = []
        for i in range(count):
            note_id = NoteRepository(conn).upsert_note(
                source_type="grammar", level="N5", key=f"learn-{i}", fields_json="{}"
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition"
            )
            card_ids.append(card_id)
        conn.commit()
    return deck_id, card_ids


def test_api_sessions_learn_start_requires_batch_size() -> None:
    for client, db_path in _test_client_same_db():
        deck_id, _ = _create_deck_with_cards(client, db_path, count=2)
        res = client.post("/api/sessions/start", json={"deck_id": deck_id, "mode": "learn"})
        assert res.status_code == 400
        assert "batch_size" in (res.json().get("detail") or "").lower()
        break


def test_api_sessions_learn_requeues_failed_cards() -> None:
    """Learn mode: failed cards reappear until all pass once; FSRS is not updated."""
    from app.db import connection
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        deck_id, card_ids = _create_deck_with_cards(client, db_path, count=2)
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            before = {
                cid: ReviewRepository(conn).get_review_state(cid, user_id)
                for cid in card_ids
            }

        start = client.post(
            "/api/sessions/start",
            json={"deck_id": deck_id, "mode": "learn", "batch_size": 2},
        )
        assert start.status_code == 200, start.text
        body = start.json()
        assert body.get("mode") == "learn"
        assert body.get("batch_total") == 2
        session_id = body["session_id"]

        next1 = client.get(f"/api/sessions/{session_id}/next")
        assert next1.status_code == 200
        data1 = next1.json()
        assert data1["kind"] == "learn"
        assert data1["learn_progress"]["mastered_count"] == 0
        card1 = data1["card"]["id"]

        ans1 = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card1, "rating": "again", "know": False, "time_ms": 500},
        )
        assert ans1.status_code == 200
        assert ans1.json()["know"] is False
        assert ans1.json()["learn_progress"]["retries"] == 1

        next2 = client.get(f"/api/sessions/{session_id}/next")
        assert next2.status_code == 200
        card2 = next2.json()["card"]["id"]
        assert card2 != card1 or len(card_ids) == 1

        ans2 = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card2, "rating": "good", "know": True, "time_ms": 500},
        )
        assert ans2.status_code == 200

        next3 = client.get(f"/api/sessions/{session_id}/next")
        assert next3.status_code == 200
        data3 = next3.json()
        assert data3["kind"] == "learn"
        assert data3["card"]["id"] == card1

        ans3 = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card1, "rating": "good", "know": True, "time_ms": 500},
        )
        assert ans3.status_code == 200
        assert ans3.json().get("session_complete") is True

        next4 = client.get(f"/api/sessions/{session_id}/next")
        assert next4.status_code == 200
        assert next4.json()["kind"] == "done"

        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            after = {
                cid: ReviewRepository(conn).get_review_state(cid, user_id)
                for cid in card_ids
            }
        assert before == after
        break


def test_api_sessions_write_typed_answer_maps_to_rating() -> None:
    """Write mode: typed_answer is validated server-side and mapped to FSRS rating; typed text not stored."""
    import json

    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="WriteDeck", description="")
            note_id = NoteRepository(conn).upsert_note(
                source_type="vocabulary", level="N5", key="write-1", fields_json="{}"
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id,
                deck_id=deck_id,
                card_type="vocab_meaning_recall",
                front_template=json.dumps({"word": "日", "reading_kana": "ひ"}, ensure_ascii=False),
                back_template=json.dumps(
                    {"word": "日", "reading_kana": "ひ", "meaning": "day, sun"},
                    ensure_ascii=False,
                ),
            )
            conn.commit()

        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        assert start.status_code == 200, start.text
        session_id = start.json()["session_id"]
        nxt = client.get(f"/api/sessions/{session_id}/next")
        assert nxt.status_code == 200
        assert nxt.json()["card"]["id"] == card_id

        ans = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card_id, "typed_answer": "Day", "time_ms": 800},
        )
        assert ans.status_code == 200, ans.text
        body = ans.json()
        assert body["match"] == "correct"
        assert body["rating"] == "good"
        assert "day" in body["expected_answer"].lower()
        assert "typed_answer" not in body

        with connection(db_path) as conn:
            row = conn.execute(
                """
                SELECT payload_json FROM events
                WHERE event_type = 'answer_submitted'
                ORDER BY ts DESC LIMIT 1;
                """,
            ).fetchone()
            assert row is not None
            payload = json.loads(row["payload_json"])
            assert payload["rating"] == "good"
            assert "typed_answer" not in payload
            assert "Day" not in row["payload_json"]
        break


def test_api_sessions_write_typed_answer_wrong_maps_to_again() -> None:
    import json

    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="WriteDeck2", description="")
            note_id = NoteRepository(conn).upsert_note(
                source_type="vocabulary", level="N5", key="write-2", fields_json="{}"
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id,
                deck_id=deck_id,
                card_type="vocab_reading_recall",
                front_template=json.dumps({"word": "食べる"}, ensure_ascii=False),
                back_template=json.dumps(
                    {"word": "食べる", "reading_kana": "たべる", "meaning": "to eat"},
                    ensure_ascii=False,
                ),
            )
            conn.commit()

        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        session_id = start.json()["session_id"]
        client.get(f"/api/sessions/{session_id}/next")
        ans = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card_id, "typed_answer": "のむ", "time_ms": 400},
        )
        assert ans.status_code == 200
        body = ans.json()
        assert body["match"] == "wrong"
        assert body["rating"] == "again"
        break


def test_api_sessions_answer_requires_rating_or_typed_answer() -> None:
    for client, db_path in _test_client_same_db():
        deck_id, card_ids = _create_deck_with_cards(client, db_path, count=1)
        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        session_id = start.json()["session_id"]
        nxt = client.get(f"/api/sessions/{session_id}/next").json()
        res = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": nxt["card"]["id"], "time_ms": 100},
        )
        assert res.status_code == 400
        break


def test_api_sessions_learn_does_not_modify_fsrs() -> None:
    from app.db import connection
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        deck_id, card_ids = _create_deck_with_cards(client, db_path, count=1)
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            cid = card_ids[0]
            ReviewRepository(conn).upsert_review_state(
                card_id=cid,
                user_id=user_id,
                due_at="2025-01-01T00:00:00Z",
                stability=2.5,
                difficulty=5.0,
                reps=3,
            )
            conn.commit()
            rs_before = dict(ReviewRepository(conn).get_review_state(cid, user_id))

        start = client.post(
            "/api/sessions/start",
            json={"deck_id": deck_id, "mode": "learn", "batch_size": 1},
        )
        assert start.status_code == 200
        session_id = start.json()["session_id"]
        nxt = client.get(f"/api/sessions/{session_id}/next").json()
        card_id = nxt["card"]["id"]
        client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card_id, "rating": "good", "know": True, "time_ms": 100},
        )

        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            rs_after = dict(ReviewRepository(conn).get_review_state(cid, user_id))
        assert rs_before == rs_after
        break


def _create_vocab_deck_with_templates(client, db_path, *, count: int = 5):
    """Helper: vocab cards with meaning/reading templates for Test mode."""
    import json

    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository

    words = [
        ("食べる", "たべる", "to eat"),
        ("飲む", "のむ", "to drink"),
        ("寝る", "ねる", "to sleep"),
        ("走る", "はしる", "to run"),
        ("書く", "かく", "to write"),
        ("読む", "よむ", "to read"),
        ("見る", "みる", "to see"),
        ("聞く", "きく", "to hear"),
    ]
    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(name="TestDeck", description="")
        card_ids = []
        for i in range(count):
            word, reading, meaning = words[i % len(words)]
            note_id = NoteRepository(conn).upsert_note(
                source_type="vocabulary", level="N5", key=f"test-{i}-{word}", fields_json="{}"
            )
            card_id = CardRepository(conn).upsert_card(
                note_id=note_id,
                deck_id=deck_id,
                card_type="vocab_meaning_recall",
                front_template=json.dumps(
                    {"word": word, "reading_kana": reading, "prompt": "Recall meaning."},
                    ensure_ascii=False,
                ),
                back_template=json.dumps(
                    {"word": word, "reading_kana": reading, "meaning": meaning},
                    ensure_ascii=False,
                ),
            )
            card_ids.append(card_id)
        conn.commit()
    return deck_id, card_ids


def test_api_sessions_test_start_requires_question_count() -> None:
    for client, db_path in _test_client_same_db():
        deck_id, _ = _create_vocab_deck_with_templates(client, db_path, count=4)
        res = client.post("/api/sessions/start", json={"deck_id": deck_id, "mode": "test"})
        assert res.status_code == 400
        assert "question_count" in (res.json().get("detail") or "").lower()
        break


def test_api_sessions_test_mcq_flow_and_no_correct_leak() -> None:
    """Test mode: GET next has choices without correct_index; answer grades selected_option; no FSRS."""
    from app.db import connection
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        deck_id, card_ids = _create_vocab_deck_with_templates(client, db_path, count=5)
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            before = {cid: ReviewRepository(conn).get_review_state(cid, user_id) for cid in card_ids}

        start = client.post(
            "/api/sessions/start",
            json={"deck_id": deck_id, "mode": "test", "question_count": 3},
        )
        assert start.status_code == 200, start.text
        body = start.json()
        assert body.get("mode") == "test"
        assert body.get("question_count") == 3
        session_id = body["session_id"]

        answered = 0
        while answered < 3:
            nxt = client.get(f"/api/sessions/{session_id}/next")
            assert nxt.status_code == 200
            data = nxt.json()
            assert data["kind"] == "test"
            assert "question" in data
            q = data["question"]
            assert "correct_index" not in q
            assert "correct_index" not in data
            choices = q["choices"]
            assert isinstance(choices, list) and len(choices) >= 2
            assert data["card"]["id"]
            card_id = data["card"]["id"]

            # Pick option 0; server reveals correctness only after submit
            ans = client.post(
                f"/api/sessions/{session_id}/answer",
                json={"card_id": card_id, "selected_option": 0, "time_ms": 200},
            )
            assert ans.status_code == 200, ans.text
            ans_body = ans.json()
            assert "correct" in ans_body
            assert "correct_index" in ans_body
            assert ans_body["mode"] == "test"
            answered += 1
            if ans_body.get("session_complete"):
                assert "test_summary" in ans_body
                summary = ans_body["test_summary"]
                assert summary["total"] == 3
                assert "percent" in summary
                assert "mistakes" in summary
                break

        done = client.get(f"/api/sessions/{session_id}/next")
        assert done.status_code == 200
        assert done.json()["kind"] == "done"

        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            for cid in card_ids:
                assert ReviewRepository(conn).get_review_state(cid, user_id) == before[cid]
        break


def test_api_sessions_test_rejects_out_of_range_option() -> None:
    for client, db_path in _test_client_same_db():
        deck_id, _ = _create_vocab_deck_with_templates(client, db_path, count=4)
        start = client.post(
            "/api/sessions/start",
            json={"deck_id": deck_id, "mode": "test", "question_count": 1},
        )
        assert start.status_code == 200
        session_id = start.json()["session_id"]
        nxt = client.get(f"/api/sessions/{session_id}/next").json()
        card_id = nxt["card"]["id"]
        res = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card_id, "selected_option": 10, "time_ms": 100},
        )
        assert res.status_code == 400
        assert "out of range" in (res.json().get("detail") or "").lower()
        break


# --- Events ---


def test_api_events_success() -> None:
    client = _test_client_with_auth()
    res = client.post(
        "/api/events",
        json={"event_type": "hint_toggled", "payload": {}},
    )
    assert res.status_code == 200
    assert res.json()["ok"] is True
    res2 = client.post("/api/events", json={"event_type": "audio_played", "card_id": "c1"})
    assert res2.status_code == 200
    res3 = client.post("/api/events", json={"event_type": "reveal_toggled"})
    assert res3.status_code == 200


def test_api_events_unsupported_type() -> None:
    client = _test_client_with_auth()
    res = client.post("/api/events", json={"event_type": "invalid_type"})
    assert res.status_code == 400


# --- Export CSV ---


def test_api_export_deck_csv_requires_auth() -> None:
    """Export CSV is under /api and must return 401 without Bearer token."""
    client = _test_client()
    res = client.get("/api/exports/decks/some-deck-id/cards.csv")
    assert res.status_code == 401


def test_api_export_deck_csv_success() -> None:
    from app.db import connection
    from app.repositories.decks import DeckRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            deck_id = DeckRepository(conn).create_deck(name="Export", description="")
            conn.commit()
        res = client.get(f"/api/exports/decks/{deck_id}/cards.csv")
        break
    assert res.status_code == 200
    assert "text/csv" in res.headers.get("content-type", "")
    assert "id,card_type" in res.text or "id," in res.text


def test_api_export_deck_csv_not_found() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/exports/decks/nonexistent-deck-id/cards.csv")
    assert res.status_code == 404


def test_api_export_deck_csv_deck_id_too_long() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/exports/decks/" + "x" * 81 + "/cards.csv")
    assert res.status_code == 400


# --- Metrics ---


def test_api_metrics_summary() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/metrics/summary")
    assert res.status_code == 200
    data = res.json()
    assert "n" in data
    assert "by_rating" in data
    assert "again_rate" in data


def test_api_metrics_summary_after_answer_shows_data() -> None:
    """Submit an answer then GET metrics/summary; must see n >= 1 (same DB as request)."""
    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository
    from app.repositories.users import UserRepository

    for client, db_path in _test_client_same_db():
        with connection(db_path) as conn:
            user_id = UserRepository(conn).ensure_single_user()
            deck_id = DeckRepository(conn).create_deck(name="MetricsDeck", description="")
            note_id = NoteRepository(conn).upsert_note(source_type="grammar", level="N5", key="m1", fields_json="{}")
            card_id = CardRepository(conn).upsert_card(note_id=note_id, deck_id=deck_id, card_type="grammar_meaning_recognition")
            ReviewRepository(conn).upsert_review_state(card_id=card_id, user_id=user_id, due_at="2020-01-01T00:00:00Z")
            conn.commit()
        start = client.post("/api/sessions/start", json={"deck_id": deck_id})
        assert start.status_code == 200
        session_id = start.json()["session_id"]
        next_res = client.get(f"/api/sessions/{session_id}/next")
        assert next_res.status_code == 200
        next_data = next_res.json()
        if next_data["kind"] == "done":
            pytest.skip("no card in session")
        card_id = next_data["card"]["id"]
        answer = client.post(
            f"/api/sessions/{session_id}/answer",
            json={"card_id": card_id, "rating": "good", "time_ms": 1000},
        )
        assert answer.status_code == 200
        metrics = client.get("/api/metrics/summary")
        assert metrics.status_code == 200
        m = metrics.json()
        assert m["n"] >= 1, "metrics should show at least one answer after submitting (same DB)"
        assert (m.get("by_rating") or {}).get("good", 0) >= 1
        break


# --- TTS ---


def test_api_tts_to_kana() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/tts/to-kana?text=日本語&lang=ja")
    assert res.status_code == 200
    data = res.json()
    assert "kana" in data
    assert len(data["kana"]) >= 1


def test_api_tts_to_kana_empty_text() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/tts/to-kana?text=&lang=ja")
    assert res.status_code == 400


def test_api_tts_to_kana_text_too_long() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/tts/to-kana?text=" + "x" * 501 + "&lang=ja")
    assert res.status_code == 400


def test_api_tts_to_kana_non_ja_passthrough() -> None:
    client = _test_client_with_auth()
    res = client.get("/api/tts/to-kana?text=hello&lang=en")
    assert res.status_code == 200
    assert res.json()["kana"] == "hello"


def test_api_tts_post() -> None:
    """POST /api/tts returns 200 when TTS engine available; 500 when not (no handler)."""
    from unittest.mock import patch

    from app.tts.strategy import TtsResult

    client = _test_client_with_auth()
    # Mock so route runs without requiring espeak; route does not catch RuntimeError so we avoid 500
    with patch("app.routes.tts.TtsService") as mock_svc_cls:
        mock_svc_cls.return_value.synthesize.return_value = TtsResult(
            cache_key="abc12",
            file_path="/tmp/abc12.wav",
            mime_type="audio/wav",
            cache_hit=False,
        )
        res = client.post("/api/tts", json={"text": "test", "lang": "en", "rate": 1.0})
    assert res.status_code == 200
    data = res.json()
    assert "url" in data
    assert data.get("cache_key") == "abc12"


# --- Imports (grammar CSV) ---


def test_api_import_grammar_minimal_csv() -> None:
    client = _test_client_with_auth()
    csv_content = b"japanese_expression,english_meaning\nword,meaning\n"
    res = client.post(
        "/api/imports/grammar",
        data={
            "level": "N5",
            "deck_name": "Imported Grammar",
            "merge_policy": "overwrite",
        },
        files={"file": ("grammar.csv", io.BytesIO(csv_content), "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["created_notes"] >= 1
    assert data["created_cards"] >= 1


def test_api_import_grammar_level_too_long() -> None:
    client = _test_client_with_auth()
    csv_content = b"japanese_expression,english_meaning\nx,y\n"  # ASCII-only
    res = client.post(
        "/api/imports/grammar",
        data={"level": "x" * 17},
        files={"file": ("g.csv", io.BytesIO(csv_content), "text/csv")},
    )
    assert res.status_code == 400


def test_api_import_grammar_missing_required_columns() -> None:
    """Grammar import fails when CSV lacks required header columns."""
    client = _test_client_with_auth()
    csv_content = b"a,b\n1,2\n"
    res = client.post(
        "/api/imports/grammar",
        data={"level": "N5"},
        files={"file": ("g.csv", io.BytesIO(csv_content), "text/csv")},
    )
    assert res.status_code == 400


def test_api_import_grammar_n3_style() -> None:
    """N3-style columns: japanese_expression, english_meaning, grammar_structure, example_1..5."""
    client = _test_client_with_auth()
    csv_content = (
        b"japanese_expression,english_meaning,grammar_structure,example_1,example_2,example_3\n"
        b"ageru,to finish doing,Verb stem + ageru,Ex1 sentence.,Ex2 sentence.,Ex3.\n"
    )
    res = client.post(
        "/api/imports/grammar",
        data={
            "level": "N3",
            "deck_name": "N3 Grammar Import",
            "merge_policy": "overwrite",
        },
        files={"file": ("grammar.csv", io.BytesIO(csv_content), "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["created_notes"] == 1
    assert data["created_cards"] >= 1


def test_api_import_vocabulary_header_format() -> None:
    """Vocabulary import uses header-based CSV (rank, word, reading_kana, meaning, example_1, ...)."""
    client = _test_client_with_auth()
    csv_content = (
        b"rank,word,reading_kana,reading_romaji,part_of_speech,meaning,example_1,example_2\n"
        b"1,\xe5\xa4\xa7\xe5\x88\x87,\xe3\x81\x9f\xe3\x81\x84\xe3\x81\x9b\xe3\x81\xa4,taisetsu,Adjective,important,ex1 sentence,ex2\n"
    )
    res = client.post(
        "/api/imports/vocabulary",
        data={
            "level": "N5",
            "deck_name": "N5 Vocab Import",
            "merge_policy": "overwrite",
        },
        files={"file": ("vocab.csv", io.BytesIO(csv_content), "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["created_notes"] == 1
    assert data["created_cards"] >= 1


# --- Imports (sync / reimport) ---


def test_api_sync_import_success() -> None:
    """Create deck with one grammar row, then sync same-format CSV with one existing + one new row."""
    client = _test_client_with_auth()
    csv1 = b"japanese_expression,english_meaning\nword1,meaning1\n"
    res1 = client.post(
        "/api/imports/grammar",
        data={"level": "N5", "deck_name": "Sync Test Deck"},
        files={"file": ("g.csv", io.BytesIO(csv1), "text/csv")},
    )
    assert res1.status_code == 200
    deck_id = res1.json()["deck_id"]
    csv2 = b"japanese_expression,english_meaning\nword1,meaning1\nword2,meaning2\n"
    res2 = client.post(
        "/api/imports/sync",
        data={"deck_id": deck_id, "level": "N5", "source_type": "grammar", "format": "default", "merge_existing": "skip"},
        files={"file": ("g2.csv", io.BytesIO(csv2), "text/csv")},
    )
    assert res2.status_code == 200
    data = res2.json()
    assert data["ok"] is True
    assert data["deck_id"] == deck_id
    assert data["created_notes"] == 1
    assert data["skipped"] == 1
    assert data["created_cards"] >= 1


def test_api_sync_import_deck_not_found() -> None:
    client = _test_client_with_auth()
    csv_content = b"japanese_expression,english_meaning\nx,y\n"
    res = client.post(
        "/api/imports/sync",
        data={"deck_id": "nonexistent-deck-id", "level": "N5", "source_type": "grammar", "format": "default"},
        files={"file": ("g.csv", io.BytesIO(csv_content), "text/csv")},
    )
    assert res.status_code == 404
    assert "deck" in (res.json().get("detail") or "").lower()


def test_api_sync_import_forbidden_for_non_owner() -> None:
    client = _test_client()
    r1 = client.post(
        "/api/auth/register",
        json={"username": "syncowner", "email": "syncowner@example.com", "password": "pass123456"},
    )
    assert r1.status_code == 200
    owner = _AuthClient(client, r1.json()["access_token"])

    r2 = client.post(
        "/api/auth/register",
        json={"username": "syncother", "email": "syncother@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    other = _AuthClient(client, r2.json()["access_token"])

    csv1 = b"japanese_expression,english_meaning\nword1,meaning1\n"
    res1 = owner.post(
        "/api/imports/grammar",
        data={"level": "N5", "deck_name": "Sync Owned"},
        files={"file": ("g.csv", io.BytesIO(csv1), "text/csv")},
    )
    assert res1.status_code == 200
    deck_id = res1.json()["deck_id"]

    csv2 = b"japanese_expression,english_meaning\nword1,meaning1\nword2,meaning2\n"
    res2 = other.post(
        "/api/imports/sync",
        data={"deck_id": deck_id, "level": "N5", "source_type": "grammar", "format": "default", "merge_existing": "skip"},
        files={"file": ("g2.csv", io.BytesIO(csv2), "text/csv")},
    )
    assert res2.status_code == 403


def test_api_sync_import_replace_existing_updates_existing_note() -> None:
    client = _test_client_with_auth()
    csv1 = b"japanese_expression,english_meaning,labels,notes,example_1\nword1,old meaning,old,old note,old ex\n"
    res1 = client.post(
        "/api/imports/grammar",
        data={"level": "N5", "deck_name": "Sync Replace Test"},
        files={"file": ("g.csv", io.BytesIO(csv1), "text/csv")},
    )
    assert res1.status_code == 200
    deck_id = res1.json()["deck_id"]
    csv2 = b"japanese_expression,english_meaning,labels,notes,example_1\nword1,new meaning,new-a;new-b,,new ex\n"
    res2 = client.post(
        "/api/imports/sync",
        data={"deck_id": deck_id, "level": "N5", "source_type": "grammar", "format": "default", "merge_existing": "replace_existing"},
        files={"file": ("g2.csv", io.BytesIO(csv2), "text/csv")},
    )
    assert res2.status_code == 200
    data = res2.json()
    assert data["ok"] is True
    assert (data["updated_notes"] + data["created_notes"]) == 1
    assert data["skipped"] == 0


def test_api_sync_import_invalid_source_type() -> None:
    client = _test_client_with_auth()
    res = client.post(
        "/api/imports/sync",
        data={"deck_id": "any", "level": "N5", "source_type": "invalid", "format": "default"},
        files={"file": ("g.csv", io.BytesIO(b"a,b\n1,2\n"), "text/csv")},
    )
    assert res.status_code == 400


def test_api_import_csv_file_too_large_rejected() -> None:
    """CSV uploads over CSV_UPLOAD_MAX_BYTES (from env) are rejected to avoid DoS."""
    one_mib = 1024 * 1024
    old = os.environ.get("CSV_UPLOAD_MAX_BYTES")
    try:
        os.environ["CSV_UPLOAD_MAX_BYTES"] = str(one_mib)
        client = _test_client_with_auth()
        # Upload 1 MiB + 1 byte (over the limit)
        res = client.post(
            "/api/imports/grammar",
            data={"level": "N5", "merge_policy": "overwrite"},
            files={"file": ("big.csv", io.BytesIO(b"x" * (one_mib + 1)), "text/csv")},
        )
        assert res.status_code == 400
        assert "too large" in (res.json().get("detail") or "").lower()
    finally:
        if old is None:
            os.environ.pop("CSV_UPLOAD_MAX_BYTES", None)
        else:
            os.environ["CSV_UPLOAD_MAX_BYTES"] = old


# --- Public decks / fork ---


def test_api_patch_deck_visibility_owner_only() -> None:
    """Owner can set visibility; non-owner gets 403; private decks stay hidden from public list."""
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client()
    r1 = client.post(
        "/api/auth/register",
        json={"username": "visowner", "email": "visowner@example.com", "password": "pass123456"},
    )
    assert r1.status_code == 200
    owner = _AuthClient(client, r1.json()["access_token"])
    owner_id = r1.json()["user"]["id"]

    r2 = client.post(
        "/api/auth/register",
        json={"username": "visother", "email": "visother@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    other = _AuthClient(client, r2.json()["access_token"])

    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(
            name="Vis Deck", description="", owner_user_id=owner_id
        )
        conn.commit()

    forbidden = other.patch(f"/api/decks/{deck_id}", json={"visibility": "public"})
    assert forbidden.status_code == 403

    res = owner.patch(f"/api/decks/{deck_id}", json={"visibility": "public"})
    assert res.status_code == 200
    body = res.json()
    assert body["visibility"] == "public"
    assert body.get("slug")

    pub = other.get("/api/decks/public")
    assert pub.status_code == 200
    ids = {d["id"] for d in pub.json()["decks"]}
    assert deck_id in ids

    private = owner.patch(f"/api/decks/{deck_id}", json={"visibility": "private"})
    assert private.status_code == 200
    assert private.json()["visibility"] == "private"
    assert private.json().get("slug") is None

    pub2 = other.get("/api/decks/public")
    assert deck_id not in {d["id"] for d in pub2.json()["decks"]}


def test_api_fork_public_deck_copies_cards_not_review_state() -> None:
    """Fork clones cards into a new owned private deck without copying review_state."""
    import json

    from app.db import connection
    from app.repositories.cards import CardRepository
    from app.repositories.decks import DeckRepository
    from app.repositories.notes import NoteRepository
    from app.repositories.reviews import ReviewRepository

    client = _test_client()
    r1 = client.post(
        "/api/auth/register",
        json={"username": "forkowner", "email": "forkowner@example.com", "password": "pass123456"},
    )
    assert r1.status_code == 200
    owner_id = r1.json()["user"]["id"]

    r2 = client.post(
        "/api/auth/register",
        json={"username": "forker", "email": "forker@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    forker = _AuthClient(client, r2.json()["access_token"])
    forker_id = r2.json()["user"]["id"]

    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        decks = DeckRepository(conn)
        deck_id = decks.create_deck(name="Public Grammar", description="src", owner_user_id=owner_id)
        decks.update_visibility(deck_id, visibility="public", slug="public-grammar")
        note_id = NoteRepository(conn).upsert_note(
            source_type="grammar", level="N5", key="だ", fields_json="{}"
        )
        card_id = CardRepository(conn).upsert_card(
            note_id=note_id,
            deck_id=deck_id,
            card_type="grammar_meaning_recognition",
            front_template=json.dumps({"expression": "だ"}),
            back_template=json.dumps({"meaning": "is"}),
        )
        ReviewRepository(conn).upsert_review_state(
            card_id=card_id,
            user_id=owner_id,
            due_at="2099-01-01T00:00:00.000Z",
            stability=10.0,
            difficulty=5.0,
            last_rating="good",
            lapses=0,
            reps=3,
        )
        conn.commit()

    # Private source must not fork
    with connection(db_path) as conn:
        private_id = DeckRepository(conn).create_deck(
            name="Secret", description="", owner_user_id=owner_id, visibility="private"
        )
        conn.commit()
    deny = forker.post(f"/api/decks/{private_id}/fork")
    assert deny.status_code == 404

    res = forker.post(f"/api/decks/{deck_id}/fork")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["copied_cards"] == 1
    assert body["visibility"] == "private"
    assert body["deck_id"] != deck_id
    assert "(copy)" in body["deck_name"]

    with connection(db_path) as conn:
        forked = DeckRepository(conn).get_deck(body["deck_id"])
        assert forked is not None
        assert forked["owner_user_id"] == forker_id
        assert forked["visibility"] == "private"
        forked_cards = CardRepository(conn).list_cards_for_deck(body["deck_id"], limit=50)
        assert len(forked_cards) == 1
        assert forked_cards[0]["id"] != card_id
        # Owner's review_state must not appear on the forked card
        rs = ReviewRepository(conn).get_review_state(forked_cards[0]["id"], forker_id)
        assert rs is None
        rs_owner_on_fork = ReviewRepository(conn).get_review_state(forked_cards[0]["id"], owner_id)
        assert rs_owner_on_fork is None
        # Original review_state intact
        rs_orig = ReviewRepository(conn).get_review_state(card_id, owner_id)
        assert rs_orig is not None


def test_api_patch_deck_visibility_forbidden_for_shared_null_owner() -> None:
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client()
    r = client.post(
        "/api/auth/register",
        json={"username": "sharedvis", "email": "sharedvis@example.com", "password": "pass123456"},
    )
    assert r.status_code == 200
    auth = _AuthClient(client, r.json()["access_token"])
    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(name="Legacy Shared", description="", owner_user_id=None)
        conn.commit()
    res = auth.patch(f"/api/decks/{deck_id}", json={"visibility": "public"})
    assert res.status_code == 403


# --- Folders ---


def test_api_folders_crud_scoped_to_owner() -> None:
    """Create/list/rename/delete folders; other users cannot mutate."""
    client = _test_client()
    r1 = client.post(
        "/api/auth/register",
        json={"username": "foldera", "email": "foldera@example.com", "password": "pass123456"},
    )
    assert r1.status_code == 200
    user_a = _AuthClient(client, r1.json()["access_token"])

    r2 = client.post(
        "/api/auth/register",
        json={"username": "folderb", "email": "folderb@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    user_b = _AuthClient(client, r2.json()["access_token"])

    created = user_a.post("/api/folders", json={"name": "  N3  "})
    assert created.status_code == 200
    folder = created.json()
    assert folder["name"] == "N3"
    folder_id = folder["id"]

    listed = user_a.get("/api/folders")
    assert listed.status_code == 200
    assert any(f["id"] == folder_id for f in listed.json()["folders"])

    other_list = user_b.get("/api/folders")
    assert other_list.status_code == 200
    assert all(f["id"] != folder_id for f in other_list.json()["folders"])

    forbidden = user_b.patch(f"/api/folders/{folder_id}", json={"name": "Hijacked"})
    assert forbidden.status_code == 403

    renamed = user_a.patch(f"/api/folders/{folder_id}", json={"name": "N2 Grammar"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "N2 Grammar"

    dup = user_a.post("/api/folders", json={"name": "N2 Grammar"})
    assert dup.status_code == 409

    deleted = user_a.delete(f"/api/folders/{folder_id}")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True

    gone = user_a.get("/api/folders")
    assert all(f["id"] != folder_id for f in gone.json()["folders"])


def test_api_assign_deck_folder_and_delete_uncategorizes() -> None:
    """PATCH deck folder_id; deleting folder clears folder_id on decks."""
    from app.db import connection
    from app.repositories.decks import DeckRepository

    client = _test_client()
    r = client.post(
        "/api/auth/register",
        json={"username": "deckfold", "email": "deckfold@example.com", "password": "pass123456"},
    )
    assert r.status_code == 200
    auth = _AuthClient(client, r.json()["access_token"])
    user_id = r.json()["user"]["id"]

    folder_res = auth.post("/api/folders", json={"name": "JLPT N3"})
    assert folder_res.status_code == 200
    folder_id = folder_res.json()["id"]

    db_path = client.app.state.sqlite_path
    with connection(db_path) as conn:
        deck_id = DeckRepository(conn).create_deck(
            name="N3 Vocab", description="", owner_user_id=user_id
        )
        conn.commit()

    assigned = auth.patch(f"/api/decks/{deck_id}", json={"folder_id": folder_id})
    assert assigned.status_code == 200
    assert assigned.json()["folder_id"] == folder_id

    r2 = client.post(
        "/api/auth/register",
        json={"username": "deckfold2", "email": "deckfold2@example.com", "password": "pass123456"},
    )
    assert r2.status_code == 200
    other = _AuthClient(client, r2.json()["access_token"])
    other_folder = other.post("/api/folders", json={"name": "Other"})
    assert other_folder.status_code == 200
    steal = auth.patch(f"/api/decks/{deck_id}", json={"folder_id": other_folder.json()["id"]})
    assert steal.status_code == 403

    cleared = auth.patch(f"/api/decks/{deck_id}", json={"folder_id": ""})
    assert cleared.status_code == 200
    assert cleared.json()["folder_id"] in (None, "")

    reassigned = auth.patch(f"/api/decks/{deck_id}", json={"folder_id": folder_id})
    assert reassigned.status_code == 200

    deleted = auth.delete(f"/api/folders/{folder_id}")
    assert deleted.status_code == 200

    with connection(db_path) as conn:
        deck = DeckRepository(conn).get_deck(deck_id)
        assert deck is not None
        assert deck["folder_id"] is None


def test_api_folders_require_auth() -> None:
    client = _test_client()
    assert client.get("/api/folders").status_code == 401
    assert client.post("/api/folders", json={"name": "X"}).status_code == 401
