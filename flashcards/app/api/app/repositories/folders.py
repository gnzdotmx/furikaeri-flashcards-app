import uuid

from .base import BaseRepository

_FOLDER_COLS = "id, name, owner_user_id, created_at, updated_at"


class FolderRepository(BaseRepository):
    def create_folder(self, *, name: str, owner_user_id: str, folder_id: str | None = None) -> str:
        fid = folder_id or str(uuid.uuid4())
        self._conn.execute(
            """
            INSERT INTO folders(id, name, owner_user_id, created_at, updated_at)
            VALUES(?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
            """,
            (fid, name, owner_user_id),
        )
        return fid

    def get_folder(self, folder_id: str) -> dict | None:
        row = self._conn.execute(
            f"SELECT {_FOLDER_COLS} FROM folders WHERE id = ?;",
            (folder_id,),
        ).fetchone()
        return dict(row) if row else None

    def get_folder_by_name(self, *, name: str, owner_user_id: str) -> dict | None:
        row = self._conn.execute(
            f"SELECT {_FOLDER_COLS} FROM folders WHERE name = ? AND owner_user_id = ? LIMIT 1;",
            (name, owner_user_id),
        ).fetchone()
        return dict(row) if row else None

    def list_folders(self, owner_user_id: str) -> list[dict]:
        rows = self._conn.execute(
            f"""
            SELECT {_FOLDER_COLS} FROM folders
            WHERE owner_user_id = ?
            ORDER BY name COLLATE NOCASE ASC;
            """,
            (owner_user_id,),
        ).fetchall()
        return [dict(r) for r in rows]

    def is_owner(self, folder: dict, user_id: str) -> bool:
        return folder.get("owner_user_id") == user_id

    def rename_folder(self, folder_id: str, *, name: str) -> dict | None:
        self._conn.execute(
            """
            UPDATE folders
            SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
            WHERE id = ?;
            """,
            (name, folder_id),
        )
        return self.get_folder(folder_id)

    def clear_deck_folder_refs(self, folder_id: str) -> int:
        """Move decks in this folder to uncategorized (folder_id NULL)."""
        cur = self._conn.execute(
            """
            UPDATE decks
            SET folder_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
            WHERE folder_id = ?;
            """,
            (folder_id,),
        )
        return int(cur.rowcount or 0)

    def delete_folder(self, folder_id: str) -> bool:
        """Delete folder after clearing deck refs (decks become uncategorized)."""
        self.clear_deck_folder_refs(folder_id)
        cur = self._conn.execute("DELETE FROM folders WHERE id = ?;", (folder_id,))
        return int(cur.rowcount or 0) > 0
