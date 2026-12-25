"""CSRF protection for cookie-authenticated mutating /api requests.

Double-submit: readable csrf_token cookie must match X-CSRF-Token header.
Bearer-only clients (no session cookie) are exempt. Public auth endpoints
(login/register/forgot/reset) are exempt.
"""

from __future__ import annotations

import secrets

from fastapi import Request, Response

from ..auth.csrf import CSRF_COOKIE_NAME, CSRF_HEADER_NAME, has_session_cookie

_MUTATING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

# Unauthenticated auth endpoints — no CSRF (login/register establish the token).
_CSRF_EXEMPT_PATHS = frozenset({
    "/api/auth/register",
    "/api/auth/login",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
})


def _csrf_required(request: Request) -> bool:
    method = (request.method or "").upper()
    if method not in _MUTATING_METHODS:
        return False
    path = (request.url.path or "").strip()
    if not path.startswith("/api"):
        return False
    if path in _CSRF_EXEMPT_PATHS:
        return False
    return has_session_cookie(request.cookies)


async def csrf_middleware(request: Request, call_next) -> Response:
    """Reject mutating cookie-auth requests without a matching CSRF header."""
    if _csrf_required(request):
        cookie_token = request.cookies.get(CSRF_COOKIE_NAME) or ""
        header_token = request.headers.get(CSRF_HEADER_NAME) or ""
        if (
            not cookie_token
            or not header_token
            or not secrets.compare_digest(cookie_token, header_token)
        ):
            return Response(
                content='{"detail":"CSRF token missing or invalid"}',
                status_code=403,
                media_type="application/json",
            )
    return await call_next(request)
