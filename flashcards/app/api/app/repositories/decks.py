import uuid

from .base import BaseRepository

_DECK_COLS = "id, name, description, created_at, updated_at, owner_user_id, visibility, slug, folder_id"


class DeckRepository(BaseRepository):
    def get_deck_by_name(self, name: str, owner_user_id: str | None = None) -> dict | None:
        """Lookup by name within an owner scope (NULL owner = shared/legacy)."""
        if owner_user_id is None:
            row = self._conn.execute(
                f"SELECT {_DECK_COLS} FROM decks WHERE name = ? AND owner_user_id IS NULL "
                "ORDER BY created_at ASC LIMIT 1;",
                (name,),
            ).fetchone()
        else:
            row = self._conn.execute(
                f"SELECT {_DECK_COLS} FROM decks WHERE name = ? AND owner_user_id = ? "
                "ORDER BY created_at ASC LIMIT 1;",
                (name, owner_user_id),
            ).fetchone()
        return dict(row) if row else None

    def get_deck_by_slug(self, slug: str) -> dict | None:
        row = self._conn.execute(
            f"SELECT {_DECK_COLS} FROM decks WHERE slug = ? LIMIT 1;",
            (slug,),
        ).fetchone()
        return dict(row) if row else None

    def create_deck(
        self,
        name: str,
        description: str | None = None,
        deck_id: str | None = None,
        owner_user_id: str | None = None,
        visibility: str = "private",
        slug: str | None = None,
    ) -> str:
        existing = self.get_deck_by_name(name, owner_user_id=owner_user_id)
        if existing:
            return str(existing["id"])
        did = deck_id or str(uuid.uuid4())
        vis = (visibility or "private").strip().lower()
        if vis not in ("private", "public"):
            vis = "private"
        self._conn.execute(
            """
            INSERT INTO decks(id, name, description, created_at, updated_at, owner_user_id, visibility, slug)
            VALUES(?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?, ?, ?);
            """,
            (did, name, description, owner_user_id, vis, slug),
        )
        return did

    def list_decks(
        self,
        owner_user_id: str | None = None,
        *,
        include_shared: bool = True,
    ) -> list[dict]:
        """List decks visible to a user: owned (+ optional shared with NULL owner).

        When owner_user_id is None, returns all decks (admin/legacy).
        """
        if owner_user_id is None:
            rows = self._conn.execute(
                f"SELECT {_DECK_COLS} FROM decks ORDER BY created_at DESC;"
            ).fetchall()
            return [dict(r) for r in rows]

        if include_shared:
            rows = self._conn.execute(
                f"""
                SELECT {_DECK_COLS} FROM decks
                WHERE owner_user_id = ? OR owner_user_id IS NULL
                ORDER BY created_at DESC;
                """,
                (owner_user_id,),
            ).fetchall()
        else:
            rows = self._conn.execute(
                f"""
                SELECT {_DECK_COLS} FROM decks
                WHERE owner_user_id = ?
                ORDER BY created_at DESC;
                """,
                (owner_user_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def list_public_decks(self, *, limit: int = 200) -> list[dict]:
        """List decks with visibility=public, newest first."""
        rows = self._conn.execute(
            f"""
            SELECT {_DECK_COLS} FROM decks
            WHERE visibility = 'public'
            ORDER BY created_at DESC
            LIMIT ?;
            """,
            (int(limit),),
        ).fetchall()
        return [dict(r) for r in rows]

    def count_cards(self, deck_id: str) -> int:
        row = self._conn.execute(
            "SELECT COUNT(*) AS n FROM cards WHERE deck_id = ?;",
            (deck_id,),
        ).fetchone()
        return int(row["n"]) if row else 0

    def get_deck(self, deck_id: str) -> dict | None:
        row = self._conn.execute(
            f"SELECT {_DECK_COLS} FROM decks WHERE id = ?;",
            (deck_id,),
        ).fetchone()
        return dict(row) if row else None

    def is_owner(self, deck: dict, user_id: str) -> bool:
        """True if user owns the deck, or deck is shared (owner_user_id IS NULL)."""
        owner = deck.get("owner_user_id")
        return owner is None or owner == user_id

    def update_visibility(
        self,
        deck_id: str,
        *,
        visibility: str,
        slug: str | None = None,
    ) -> dict | None:
        """Set visibility (and optional slug). Clears slug when becoming private."""
        vis = (visibility or "private").strip().lower()
        if vis not in ("private", "public"):
            raise ValueError("invalid visibility")
        if vis == "private":
            self._conn.execute(
                """
                UPDATE decks
                SET visibility = ?, slug = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                WHERE id = ?;
                """,
                (vis, deck_id),
            )
        else:
            self._conn.execute(
                """
                UPDATE decks
                SET visibility = ?, slug = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                WHERE id = ?;
                """,
                (vis, slug, deck_id),
            )
        return self.get_deck(deck_id)

    def update_folder_id(self, deck_id: str, folder_id: str | None) -> dict | None:
        """Assign deck to a folder, or NULL for uncategorized."""
        self._conn.execute(
            """
            UPDATE decks
            SET folder_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
            WHERE id = ?;
            """,
            (folder_id, deck_id),
        )
        return self.get_deck(deck_id)

    def delete_deck(self, deck_id: str) -> bool:
        cur = self._conn.execute("DELETE FROM decks WHERE id = ?;", (deck_id,))
        return int(cur.rowcount or 0) > 0
