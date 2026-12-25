"""Password reset tokens (hashed); validated once then marked used."""

import time
import uuid

from .base import BaseRepository


class PasswordResetTokenRepository(BaseRepository):
    """Store and consume hashed password-reset tokens."""

    def create(self, user_id: str, token_hash: str, expires_at: int) -> str:
        """Insert a new reset token. Returns token row id."""
        token_id = str(uuid.uuid4())
        now = int(time.time())
        self._conn.execute(
            """
            INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at, used_at)
            VALUES (?, ?, ?, ?, ?, NULL);
            """,
            (token_id, user_id, token_hash, now, expires_at),
        )
        return token_id

    def invalidate_unused_for_user(self, user_id: str) -> None:
        """Mark all unused tokens for the user as used (superseded)."""
        now = int(time.time())
        self._conn.execute(
            """
            UPDATE password_reset_tokens
            SET used_at = ?
            WHERE user_id = ? AND used_at IS NULL;
            """,
            (now, user_id),
        )

    def get_valid_by_hash(self, token_hash: str) -> dict | None:
        """Return unused, unexpired token row for hash, else None."""
        now = int(time.time())
        row = self._conn.execute(
            """
            SELECT id, user_id, token_hash, created_at, expires_at, used_at
            FROM password_reset_tokens
            WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?;
            """,
            (token_hash, now),
        ).fetchone()
        return dict(row) if row else None

    def mark_used(self, token_id: str) -> bool:
        """Mark token used. Returns True if a row was updated."""
        now = int(time.time())
        cur = self._conn.execute(
            """
            UPDATE password_reset_tokens
            SET used_at = ?
            WHERE id = ? AND used_at IS NULL;
            """,
            (now, token_id),
        )
        return cur.rowcount > 0
