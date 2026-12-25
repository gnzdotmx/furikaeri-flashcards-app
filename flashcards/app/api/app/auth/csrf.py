"""CSRF double-submit cookie helpers for cookie-authenticated mutations."""

from __future__ import annotations

import secrets

from fastapi.responses import Response

from ..settings import Settings
from .dependencies import SESSION_COOKIE_NAME

CSRF_COOKIE_NAME = "csrf_token"
CSRF_HEADER_NAME = "X-CSRF-Token"
CSRF_COOKIE_MAX_AGE = 60 * 60 * 24 * 14  # align with long-lived session UX


def new_csrf_token() -> str:
    """Unpredictable CSRF token for the double-submit cookie."""
    return secrets.token_urlsafe(32)


def set_csrf_cookie(response: Response, token: str, settings: Settings) -> None:
    """
    Attach readable CSRF cookie (not HttpOnly) so the SPA can send X-CSRF-Token.
    SameSite/Secure mirror the session cookie.
    """
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=token,
        max_age=CSRF_COOKIE_MAX_AGE,
        httponly=False,
        samesite="lax",
        secure=settings.app_env == "production",
        path="/",
    )


def clear_csrf_cookie(response: Response) -> None:
    response.delete_cookie(key=CSRF_COOKIE_NAME, path="/")


def rotate_csrf_cookie(response: Response, settings: Settings) -> str:
    """Issue a fresh CSRF token cookie; return the plaintext token."""
    token = new_csrf_token()
    set_csrf_cookie(response, token, settings)
    return token


def has_session_cookie(cookies) -> bool:
    """True when the HttpOnly session cookie is present (cookie-auth path)."""
    if cookies is None:
        return False
    value = cookies.get(SESSION_COOKIE_NAME)
    return bool(value)
