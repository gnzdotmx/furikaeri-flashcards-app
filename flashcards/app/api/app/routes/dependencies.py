"""Route dependencies: sqlite path, settings, deck ownership."""

from fastapi import Depends, HTTPException, Request

from ..db import connection
from ..repositories.decks import DeckRepository
from ..settings import Settings, get_settings


def get_sqlite_path(request: Request, settings: Settings = Depends(get_settings)) -> str:
    """DB path from app.state or settings (tests can inject via app.state)."""
    return getattr(request.app.state, "sqlite_path", None) or settings.sqlite_path


def require_deck_owner_access(*, deck_id: str, user_id: str, sqlite_path: str) -> dict:
    """Load deck and ensure caller may mutate it (owner, or shared NULL owner).

    Raises 400 if deck_id too long, 404 if missing, 403 if not owner.
    """
    if len(deck_id) > 80:
        raise HTTPException(status_code=400, detail="deck_id too long")
    with connection(sqlite_path) as conn:
        decks = DeckRepository(conn)
        deck = decks.get_deck(deck_id)
        if not deck:
            raise HTTPException(status_code=404, detail="deck not found")
        if not decks.is_owner(deck, user_id):
            raise HTTPException(status_code=403, detail="not deck owner")
        return deck


def require_deck_owner(
    deck_id: str,
    request: Request,
    sqlite_path: str = Depends(get_sqlite_path),
) -> dict:
    """FastAPI dependency: path-param deck_id must be owned by the current user."""
    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return require_deck_owner_access(deck_id=deck_id, user_id=str(user_id), sqlite_path=sqlite_path)
