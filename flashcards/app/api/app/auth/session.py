"""Session sliding expiry and HttpOnly cookie helpers."""

from __future__ import annotations

import time

from fastapi.responses import Response

from ..db import connection, transaction
from ..repositories.auth_sessions import AuthSessionRepository
from ..settings import Settings
from .dependencies import SESSION_COOKIE_NAME
from .jwt_utils import DEFAULT_EXPIRY_SECONDS, create_token

SESSION_COOKIE_MAX_AGE = DEFAULT_EXPIRY_SECONDS


def slide_session(sqlite_path: str, jti: str, user_id: str, settings: Settings) -> str | None:
    """Extend session to now + DEFAULT_EXPIRY_SECONDS; return fresh JWT (same jti) or None."""
    now = int(time.time())
    expires_at = now + DEFAULT_EXPIRY_SECONDS
    with connection(sqlite_path) as conn:
        with transaction(conn):
            updated = AuthSessionRepository(conn).extend_expiry(jti, expires_at, now)
    if not updated:
        return None
    return create_token(
        user_id,
        settings.jwt_secret,
        settings.jwt_algorithm,
        expires_seconds=DEFAULT_EXPIRY_SECONDS,
        jti=jti,
    )


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    """Attach HttpOnly session cookie (middleware accepts cookie or Bearer header)."""
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_COOKIE_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=settings.app_env == "production",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
