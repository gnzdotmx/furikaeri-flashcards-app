"""Decks, cards, notes, leeches, search."""

import json
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from ..auth import get_current_user_id
from ..cards.types import json_dumps
from ..db import connection
from ..repositories.card_stars import CardStarRepository
from ..repositories.card_study_notes import CardStudyNoteRepository
from ..repositories.cards import CardRepository
from ..repositories.decks import DeckRepository
from ..repositories.folders import FolderRepository
from ..repositories.notes import NoteRepository
from ..repositories.reviews import ReviewRepository
from ..services.card_edit import (
    dumps_template,
    parse_note_fields,
    sync_note_fields_from_card,
    template_payload_size_ok,
    validate_template_object,
)
from ..services.deck_fork import (
    fork_deck,
    normalize_visibility,
    slugify_deck_name,
    unique_slug,
)
from ..settings import Settings, get_settings
from ..study_config import get_study_config
from ..exports.deck_export import export_deck_csv

from .dependencies import get_sqlite_path, require_deck_owner, require_deck_owner_access

router = APIRouter()


@router.get("/decks")
def list_decks(
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    with connection(sqlite_path) as conn:
        decks = DeckRepository(conn)
        return {"decks": decks.list_decks(owner_user_id=user_id, include_shared=True)}


@router.get("/decks/public")
def list_public_decks(
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
    limit: int | None = None,
):
    """Browse public decks (read-only library). Requires auth; fork separately."""
    _ = user_id  # auth gate
    if limit is None:
        limit = get_study_config().limits.list_cards_limit
    limit = max(1, min(int(limit), 500))
    with connection(sqlite_path) as conn:
        decks = DeckRepository(conn)
        items = decks.list_public_decks(limit=limit)
        out = []
        for d in items:
            row = dict(d)
            row["card_count"] = decks.count_cards(str(d["id"]))
            out.append(row)
        return {"decks": out}


class DeckPatchReq(BaseModel):
    """Owner-only deck metadata update (visibility / slug / folder)."""

    visibility: Literal["private", "public"] | None = None
    slug: str | None = Field(default=None, max_length=80)
    # Use empty string in JSON to clear; omit to leave unchanged. None alone is ambiguous with omit.
    folder_id: str | None = Field(default=None, max_length=80)


@router.patch("/decks/{deck_id}")
def patch_deck(
    req: DeckPatchReq,
    deck: dict = Depends(require_deck_owner),
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    """Set deck visibility/slug and/or folder_id. Owner only.

    Clearing folder: send ``{"folder_id": ""}`` (empty string → uncategorized).
    """
    fields_set = req.model_fields_set
    if not fields_set:
        raise HTTPException(status_code=422, detail="visibility, slug, or folder_id required")
    if "visibility" not in fields_set and "slug" not in fields_set and "folder_id" not in fields_set:
        raise HTTPException(status_code=422, detail="visibility, slug, or folder_id required")

    deck_id = str(deck["id"])
    wants_visibility = "visibility" in fields_set or "slug" in fields_set
    wants_folder = "folder_id" in fields_set

    # Shared/legacy NULL-owner decks cannot be published (no single owner).
    if wants_visibility and deck.get("owner_user_id") is None:
        raise HTTPException(status_code=403, detail="shared decks cannot change visibility")

    with connection(sqlite_path) as conn:
        decks = DeckRepository(conn)
        updated = deck

        if wants_visibility:
            try:
                visibility = (
                    normalize_visibility(req.visibility)
                    if req.visibility is not None
                    else str(deck.get("visibility") or "private")
                )
            except ValueError as e:
                raise HTTPException(status_code=422, detail=str(e)) from e

            if req.slug is not None and visibility == "private":
                raise HTTPException(
                    status_code=422,
                    detail="slug only applies to public decks; set visibility=public",
                )

            slug: str | None = None
            if visibility == "public":
                raw_slug = (
                    req.slug or deck.get("slug") or slugify_deck_name(str(deck.get("name") or "deck"))
                ).strip()
                if not raw_slug:
                    raise HTTPException(status_code=422, detail="slug required for public decks")
                if len(raw_slug) > 80:
                    raise HTTPException(status_code=400, detail="slug too long")
                slug = unique_slug(
                    decks,
                    slugify_deck_name(raw_slug) if req.slug else raw_slug,
                    exclude_deck_id=deck_id,
                )
            updated = decks.update_visibility(deck_id, visibility=visibility, slug=slug)
            if not updated:
                raise HTTPException(status_code=404, detail="deck not found")

        if wants_folder:
            raw_folder = req.folder_id
            if raw_folder is None or str(raw_folder).strip() == "":
                folder_id: str | None = None
            else:
                folder_id = str(raw_folder).strip()
                if len(folder_id) > 80:
                    raise HTTPException(status_code=400, detail="folder_id too long")
                folders = FolderRepository(conn)
                folder = folders.get_folder(folder_id)
                if not folder:
                    raise HTTPException(status_code=404, detail="folder not found")
                if not folders.is_owner(folder, user_id):
                    raise HTTPException(status_code=403, detail="not folder owner")
            updated = decks.update_folder_id(deck_id, folder_id)
            if not updated:
                raise HTTPException(status_code=404, detail="deck not found")

        conn.commit()
        return updated


@router.post("/decks/{deck_id}/fork")
def fork_public_deck(
    deck_id: str,
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    """Clone a public deck into the caller's private library (no review_state)."""
    if len(deck_id) > 80:
        raise HTTPException(status_code=400, detail="deck_id too long")
    with connection(sqlite_path) as conn:
        try:
            result = fork_deck(conn=conn, source_deck_id=deck_id, owner_user_id=user_id)
        except LookupError:
            raise HTTPException(status_code=404, detail="deck not found") from None
        conn.commit()
        return result


@router.delete("/decks/{deck_id}")
def delete_deck(
    deck: dict = Depends(require_deck_owner),
    sqlite_path: str = Depends(get_sqlite_path),
):
    deck_id = str(deck["id"])
    with connection(sqlite_path) as conn:
        decks = DeckRepository(conn)
        deleted = decks.delete_deck(deck_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="deck not found")
        conn.commit()
        return {"deck_id": deck_id, "deleted": True}


@router.get("/decks/{deck_id}/cards")
def list_deck_cards(deck_id: str, limit: int | None = None, settings: Settings = Depends(get_settings)):
    if limit is None:
        limit = get_study_config().limits.list_cards_limit
    if len(deck_id) > 80:
        raise HTTPException(status_code=400, detail="deck_id too long")
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        items = cards.list_cards_for_deck(deck_id, limit=int(limit))
        counts: dict[str, int] = {}
        for c in items:
            ct = c.get("card_type") or "unknown"
            counts[ct] = counts.get(ct, 0) + 1
        return {"cards": items, "counts_by_type": counts}


@router.get("/decks/{deck_id}/leeches")
def list_deck_leeches(
    deck_id: str,
    user_id: str = Depends(get_current_user_id),
    limit: int | None = None,
    settings: Settings = Depends(get_settings),
):
    """Leeches for this deck (current user)."""
    if limit is None:
        limit = get_study_config().limits.list_cards_limit
    if len(deck_id) > 80:
        raise HTTPException(status_code=400, detail="deck_id too long")
    with connection(settings.sqlite_path) as conn:
        deck = DeckRepository(conn).get_deck(deck_id)
        if not deck:
            raise HTTPException(status_code=404, detail="deck not found")
        cards = CardRepository(conn)
        leeches = cards.get_leeches(deck_id=deck_id, user_id=user_id, limit=int(limit))
        return {"leeches": leeches, "deck_id": deck_id, "deck_name": deck["name"]}


@router.get("/decks/{deck_id}/labels")
def list_deck_labels(
    deck_id: str,
    settings: Settings = Depends(get_settings),
):
    """Distinct label tags for this deck (study filters)."""
    if len(deck_id) > 80:
        raise HTTPException(status_code=400, detail="deck_id too long")
    with connection(settings.sqlite_path) as conn:
        deck = DeckRepository(conn).get_deck(deck_id)
        if not deck:
            raise HTTPException(status_code=404, detail="deck not found")
        cards = CardRepository(conn)
        lim = get_study_config().limits.list_cards_limit
        labels = cards.list_labels_for_deck(deck_id, limit=int(lim))
        return {"deck_id": deck_id, "labels": labels}


class CardSuspendReq(BaseModel):
    suspended: bool = True


class CardPatchReq(BaseModel):
    """PATCH body: replace front and/or back template JSON objects."""

    front: dict[str, Any] | None = None
    back: dict[str, Any] | None = None


@router.patch("/cards/{card_id}")
def patch_card(
    card_id: str,
    req: CardPatchReq,
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    """Update a card's front/back JSON templates (deck owner only).

    Also best-effort syncs overlapping fields into the parent note for CSV export.
    Does not regenerate sibling cards from the same note.
    """
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    if req.front is None and req.back is None:
        raise HTTPException(status_code=422, detail="front or back required")

    max_chars = int(get_study_config().import_.max_cell_chars_default)
    try:
        front = (
            validate_template_object(req.front, max_chars=max_chars, label="front")
            if req.front is not None
            else None
        )
        back = (
            validate_template_object(req.back, max_chars=max_chars, label="back")
            if req.back is not None
            else None
        )
        template_payload_size_ok(front, back, max_chars=max_chars)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    with connection(sqlite_path) as conn:
        cards = CardRepository(conn)
        card = cards.get_card_full_by_id(card_id)
        if not card:
            raise HTTPException(status_code=404, detail="card not found")

        require_deck_owner_access(
            deck_id=str(card["deck_id"]),
            user_id=str(user_id),
            sqlite_path=sqlite_path,
        )

        updated = cards.update_card_templates(
            card_id,
            front_template=dumps_template(front) if front is not None else None,
            back_template=dumps_template(back) if back is not None else None,
        )
        if not updated:
            raise HTTPException(status_code=404, detail="card not found")

        note_id = card.get("note_id")
        if note_id:
            notes = NoteRepository(conn)
            note = notes.get_note(str(note_id))
            if note:
                # Merge with existing templates when only one side was patched.
                existing_front = front
                existing_back = back
                if existing_front is None and updated.get("front_template"):
                    try:
                        parsed = json.loads(updated["front_template"])
                        existing_front = parsed if isinstance(parsed, dict) else {}
                    except (json.JSONDecodeError, TypeError):
                        existing_front = {}
                if existing_back is None and updated.get("back_template"):
                    try:
                        parsed = json.loads(updated["back_template"])
                        existing_back = parsed if isinstance(parsed, dict) else {}
                    except (json.JSONDecodeError, TypeError):
                        existing_back = {}
                fields = parse_note_fields(note.get("fields_json"))
                synced = sync_note_fields_from_card(
                    source_type=str(note.get("source_type") or ""),
                    fields=fields,
                    front=existing_front,
                    back=existing_back,
                )
                notes.update_fields_json(str(note_id), json_dumps(synced))

        conn.commit()
        return {
            "id": updated["id"],
            "note_id": updated["note_id"],
            "deck_id": updated["deck_id"],
            "card_type": updated["card_type"],
            "front_template": updated["front_template"],
            "back_template": updated["back_template"],
            "tags_json": updated["tags_json"],
            "created_at": updated["created_at"],
        }


@router.post("/cards/{card_id}/suspend")
def set_card_suspended(
    card_id: str,
    req: CardSuspendReq,
    user_id: str = Depends(get_current_user_id),
    settings: Settings = Depends(get_settings),
):
    """Suspend or unsuspend a card (exclude or include in study sessions)."""
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    with connection(settings.sqlite_path) as conn:
        reviews = ReviewRepository(conn)
        updated = reviews.set_suspended(card_id=card_id, user_id=user_id, suspended=req.suspended)
        if not updated:
            raise HTTPException(status_code=404, detail="card or review state not found")
        return {"card_id": card_id, "suspended": req.suspended}


def _card_study_note_max_chars() -> int:
    return int(get_study_config().import_.max_cell_chars_default)


class CardStudyNoteUpsertReq(BaseModel):
    body: str = Field(..., max_length=100_000)

    def normalized_body(self, *, max_chars: int) -> str:
        text = (self.body or "").strip()
        if not text:
            raise ValueError("note body cannot be empty")
        if len(text) > max_chars:
            raise ValueError("note too long")
        return text


@router.get("/cards/{card_id}/study-note")
def get_card_study_note(
    card_id: str,
    user_id: str = Depends(get_current_user_id),
    settings: Settings = Depends(get_settings),
):
    """Return the current user's single study note for this card, or body null if none."""
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        if not cards.get_card_by_id(card_id):
            raise HTTPException(status_code=404, detail="card not found")
        row = CardStudyNoteRepository(conn).get_for_user(user_id=user_id, card_id=card_id)
        if not row:
            return {"card_id": card_id, "body": None, "updated_at": None}
        return {"card_id": card_id, "body": row["body"], "updated_at": row["updated_at"]}


@router.put("/cards/{card_id}/study-note")
def put_card_study_note(
    card_id: str,
    req: CardStudyNoteUpsertReq,
    user_id: str = Depends(get_current_user_id),
    settings: Settings = Depends(get_settings),
):
    """Create or replace the current user's study note for this card (one per user per card)."""
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    max_chars = _card_study_note_max_chars()
    try:
        body = req.normalized_body(max_chars=max_chars)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        if not cards.get_card_by_id(card_id):
            raise HTTPException(status_code=404, detail="card not found")
        row = CardStudyNoteRepository(conn).upsert(user_id=user_id, card_id=card_id, body=body)
        conn.commit()
        return {"card_id": card_id, "body": row["body"], "updated_at": row["updated_at"]}


@router.delete("/cards/{card_id}/study-note")
def delete_card_study_note(
    card_id: str,
    user_id: str = Depends(get_current_user_id),
    settings: Settings = Depends(get_settings),
):
    """Delete the current user's study note for this card."""
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        if not cards.get_card_by_id(card_id):
            raise HTTPException(status_code=404, detail="card not found")
        deleted = CardStudyNoteRepository(conn).delete_for_user(user_id=user_id, card_id=card_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="study note not found")
        conn.commit()
        return {"card_id": card_id, "deleted": True}


@router.get("/cards/{card_id}/star")
def get_card_star(
    card_id: str,
    user_id: str = Depends(get_current_user_id),
    settings: Settings = Depends(get_settings),
):
    """Return whether the current user has starred this card."""
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        if not cards.get_card_by_id(card_id):
            raise HTTPException(status_code=404, detail="card not found")
        starred = CardStarRepository(conn).is_starred(user_id=user_id, card_id=card_id)
        return {"card_id": card_id, "starred": starred}


@router.post("/cards/{card_id}/star")
def star_card(
    card_id: str,
    user_id: str = Depends(get_current_user_id),
    settings: Settings = Depends(get_settings),
):
    """Star (bookmark) a card for the current user."""
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        if not cards.get_card_by_id(card_id):
            raise HTTPException(status_code=404, detail="card not found")
        CardStarRepository(conn).star(user_id=user_id, card_id=card_id)
        conn.commit()
        return {"card_id": card_id, "starred": True}


@router.delete("/cards/{card_id}/star")
def unstar_card(
    card_id: str,
    user_id: str = Depends(get_current_user_id),
    settings: Settings = Depends(get_settings),
):
    """Remove the current user's star from a card."""
    if len(card_id) > 80:
        raise HTTPException(status_code=400, detail="card_id too long")
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        if not cards.get_card_by_id(card_id):
            raise HTTPException(status_code=404, detail="card not found")
        deleted = CardStarRepository(conn).unstar(user_id=user_id, card_id=card_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="star not found")
        conn.commit()
        return {"card_id": card_id, "starred": False}


@router.get("/search/examples")
def search_examples(q: str = "", limit: int | None = None, settings: Settings = Depends(get_settings)):
    """Search cards by word; matches front/back template text."""
    lim_cfg = get_study_config().limits
    limit = int(limit) if limit is not None else lim_cfg.search_examples_limit
    limit = max(1, min(limit, lim_cfg.search_examples_max))
    q = (q or "").strip()
    with connection(settings.sqlite_path) as conn:
        cards = CardRepository(conn)
        items = cards.search_cards_by_text(q, limit=limit)
    return {"cards": items, "query": q}


@router.get("/notes")
def list_notes(
    source_type: str | None = None,
    level: str | None = None,
    limit: int | None = None,
    settings: Settings = Depends(get_settings),
):
    if source_type and source_type not in ("grammar", "kanji", "vocabulary"):
        raise HTTPException(status_code=400, detail="invalid source_type")
    if level and len(level) > 16:
        raise HTTPException(status_code=400, detail="invalid level")
    if limit is None:
        limit = get_study_config().limits.list_cards_limit
    with connection(settings.sqlite_path) as conn:
        notes = NoteRepository(conn)
        return {"notes": notes.list_notes(source_type=source_type, level=level, limit=int(limit))}


@router.get("/exports/decks/{deck_id}/cards.csv")
def export_deck_cards_csv(
    deck: dict = Depends(require_deck_owner),
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    deck_id = str(deck["id"])
    with connection(sqlite_path) as conn:
        csv_text, _ = export_deck_csv(conn, deck_id, export_user_id=user_id)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="deck_{deck_id}_cards.csv"'},
    )
