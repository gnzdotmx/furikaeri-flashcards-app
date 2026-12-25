"""Per-user starred / bookmarked flashcards."""

from .base import BaseRepository


class CardStarRepository(BaseRepository):
    def is_starred(self, *, user_id: str, card_id: str) -> bool:
        row = self._conn.execute(
            "SELECT 1 FROM card_stars WHERE user_id = ? AND card_id = ? LIMIT 1;",
            (user_id, card_id),
        ).fetchone()
        return bool(row)

    def star(self, *, user_id: str, card_id: str) -> None:
        self._conn.execute(
            """
            INSERT INTO card_stars(user_id, card_id, created_at)
            VALUES(?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
            ON CONFLICT(user_id, card_id) DO NOTHING;
            """,
            (user_id, card_id),
        )

    def unstar(self, *, user_id: str, card_id: str) -> bool:
        cur = self._conn.execute(
            "DELETE FROM card_stars WHERE user_id = ? AND card_id = ?;",
            (user_id, card_id),
        )
        return int(cur.rowcount or 0) > 0
