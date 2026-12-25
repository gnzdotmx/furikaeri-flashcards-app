"""Register, login, logout, me, password reset."""

import hashlib
import logging
import re
import secrets
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from ..auth import get_current_user_id, hash_password, verify_password
from ..auth.email import send_password_reset_email
from ..auth.csrf import (
    CSRF_COOKIE_NAME,
    clear_csrf_cookie,
    rotate_csrf_cookie,
    set_csrf_cookie,
)
from ..auth.session import clear_session_cookie, set_session_cookie, slide_session
from ..auth.jwt_utils import create_token, DEFAULT_EXPIRY_SECONDS
from ..db import connection, transaction
from ..repositories.auth_sessions import AuthSessionRepository
from ..repositories.password_reset_tokens import PasswordResetTokenRepository
from ..repositories.users import UserRepository
from ..settings import Settings, get_settings
from .dependencies import get_sqlite_path

router = APIRouter()
logger = logging.getLogger(__name__)

USERNAME_MIN = 2
USERNAME_MAX = 32
USERNAME_PATTERN = re.compile(r"^[a-zA-Z0-9_-]+$")
EMAIL_MAX = 254
# Basic email shape: local@domain.tld, 2+ char TLD
EMAIL_PATTERN = re.compile(
    r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$"
)
PASSWORD_MIN = 8
PASSWORD_MAX = 128

# Generic message: never reveal whether the email is registered.
FORGOT_PASSWORD_RESPONSE = {
    "detail": "If an account exists for that email, a reset link has been sent.",
}


class RegisterReq(BaseModel):
    username: str = Field(..., min_length=USERNAME_MIN, max_length=USERNAME_MAX)
    email: str = Field(..., max_length=EMAIL_MAX)
    password: str = Field(..., min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)


class LoginReq(BaseModel):
    username: str = Field(..., min_length=1, max_length=USERNAME_MAX)
    password: str = Field(..., min_length=1, max_length=PASSWORD_MAX)


class ForgotPasswordReq(BaseModel):
    email: str = Field(..., max_length=EMAIL_MAX)


class ResetPasswordReq(BaseModel):
    token: str = Field(..., min_length=1, max_length=256)
    password: str = Field(..., min_length=PASSWORD_MIN, max_length=PASSWORD_MAX)


def _hash_reset_token(token: str) -> str:
    """SHA-256 hex digest of the plaintext reset token (store hash only)."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _validate_username(username: str) -> None:
    if not USERNAME_PATTERN.match(username):
        raise HTTPException(
            status_code=400,
            detail="Username may only contain letters, numbers, underscore and hyphen.",
        )


def _validate_email(email: str) -> None:
    if not email or len(email) > EMAIL_MAX:
        raise HTTPException(status_code=400, detail="Invalid email format.")
    if not EMAIL_PATTERN.match(email):
        raise HTTPException(status_code=400, detail="Invalid email format.")


def _user_public(user_row: dict) -> dict:
    """Strip to id, username, email (no password_hash)."""
    return {
        "id": user_row["id"],
        "username": user_row.get("username"),
        "email": user_row.get("email"),
    }


def _auth_response(
    user_id: str,
    user_row: dict,
    settings: Settings,
    sqlite_path: str,
) -> dict:
    """Create auth_sessions row, build JWT, return {access_token, token_type, user}."""
    jti = uuid.uuid4().hex
    now = int(time.time())
    expires_at = now + DEFAULT_EXPIRY_SECONDS
    token = create_token(
        user_id,
        settings.jwt_secret,
        settings.jwt_algorithm,
        expires_seconds=DEFAULT_EXPIRY_SECONDS,
        jti=jti,
    )
    with connection(sqlite_path) as conn:
        with transaction(conn):
            AuthSessionRepository(conn).create(jti, user_id, expires_at)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _user_public(user_row),
    }


def _auth_response_with_cookie(
    body: dict,
    token: str,
    settings: Settings,
) -> JSONResponse:
    """JSON response plus HttpOnly session cookie and rotated CSRF cookie."""
    response = JSONResponse(content=body)
    set_session_cookie(response, token, settings)
    rotate_csrf_cookie(response, settings)
    return response


@router.post("/auth/register")
def register(
    req: RegisterReq,
    sqlite_path: str = Depends(get_sqlite_path),
    settings: Settings = Depends(get_settings),
):
    """Create user, create session, return JWT and user."""
    _validate_username(req.username)
    _validate_email(req.email)

    with connection(sqlite_path) as conn:
        repo = UserRepository(conn)
        if repo.get_user_by_username(req.username):
            raise HTTPException(status_code=409, detail="Username already taken.")
        if repo.get_user_by_email(req.email):
            raise HTTPException(status_code=409, detail="Email already registered.")

        with transaction(conn):
            user_id = repo.create_user_with_password(
                username=req.username,
                email=req.email,
                password_hash=hash_password(req.password),
            )
        user = repo.get_user(user_id)
        assert user is not None

    body = _auth_response(user_id, user, settings, sqlite_path)
    return _auth_response_with_cookie(body, body["access_token"], settings)


@router.post("/auth/login")
def login(
    req: LoginReq,
    sqlite_path: str = Depends(get_sqlite_path),
    settings: Settings = Depends(get_settings),
):
    """Validate credentials, create session, return JWT and user."""
    with connection(sqlite_path) as conn:
        repo = UserRepository(conn)
        user = repo.get_user_by_username(req.username)
        if not user or not user.get("password_hash"):
            raise HTTPException(status_code=401, detail="Invalid username or password.")
        if not verify_password(req.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid username or password.")
        user_id = user["id"]

    body = _auth_response(user_id, user, settings, sqlite_path)
    return _auth_response_with_cookie(body, body["access_token"], settings)


@router.get("/auth/me")
def me(
    request: Request,
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
    settings: Settings = Depends(get_settings),
):
    """Current user profile (requires auth). Slides session expiry on each access."""
    jti = getattr(request.state, "session_jti", None)
    if not jti:
        raise HTTPException(status_code=401, detail="Not authenticated")
    with connection(sqlite_path) as conn:
        user = UserRepository(conn).get_user(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    token = slide_session(sqlite_path, jti, user_id, settings)
    if not token:
        raise HTTPException(status_code=401, detail="Session invalid or expired")
    response = JSONResponse(content=_user_public(user))
    set_session_cookie(response, token, settings)
    # Ensure SPA has a CSRF cookie after refresh (issue if missing, keep if present).
    existing_csrf = request.cookies.get(CSRF_COOKIE_NAME)
    if existing_csrf:
        set_csrf_cookie(response, existing_csrf, settings)
    else:
        rotate_csrf_cookie(response, settings)
    return response


@router.post("/auth/logout")
def logout(
    request: Request,
    sqlite_path: str = Depends(get_sqlite_path),
):
    """Delete session by jti, clear session and CSRF cookies."""
    jti = getattr(request.state, "session_jti", None)
    if not jti:
        raise HTTPException(status_code=401, detail="Not authenticated")
    with connection(sqlite_path) as conn:
        AuthSessionRepository(conn).delete_by_jti(jti)
        conn.commit()
    response = JSONResponse(content={})
    clear_session_cookie(response)
    clear_csrf_cookie(response)
    return response


@router.post("/auth/forgot-password")
def forgot_password(
    req: ForgotPasswordReq,
    sqlite_path: str = Depends(get_sqlite_path),
    settings: Settings = Depends(get_settings),
):
    """
    Request a password reset. Always returns the same generic message.
    When SMTP is unset, the reset link is logged (self-hosted recovery).
    """
    email = (req.email or "").strip().lower()
    try:
        _validate_email(email)
    except HTTPException:
        # Same response for invalid shape to avoid enumeration via 400 vs 200.
        return FORGOT_PASSWORD_RESPONSE

    with connection(sqlite_path) as conn:
        user = UserRepository(conn).get_user_by_email(email)
        if not user or not user.get("password_hash"):
            return FORGOT_PASSWORD_RESPONSE

        plaintext = secrets.token_urlsafe(32)
        token_hash = _hash_reset_token(plaintext)
        expires_at = int(time.time()) + settings.password_reset_ttl_seconds
        with transaction(conn):
            tokens = PasswordResetTokenRepository(conn)
            tokens.invalidate_unused_for_user(user["id"])
            tokens.create(user["id"], token_hash, expires_at)

    reset_url = f"{settings.app_public_url}/?reset_token={plaintext}"
    try:
        send_password_reset_email(settings, to_email=email, reset_url=reset_url)
    except Exception:
        # Do not reveal delivery failure to the client (enumeration / probing).
        logger.warning("Password reset email delivery failed for a valid account")
    return FORGOT_PASSWORD_RESPONSE


@router.post("/auth/reset-password")
def reset_password(
    req: ResetPasswordReq,
    sqlite_path: str = Depends(get_sqlite_path),
):
    """Consume a reset token and set a new password; invalidates all sessions."""
    token = (req.token or "").strip()
    if not token:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token.")

    token_hash = _hash_reset_token(token)
    with connection(sqlite_path) as conn:
        tokens = PasswordResetTokenRepository(conn)
        row = tokens.get_valid_by_hash(token_hash)
        if not row:
            raise HTTPException(status_code=400, detail="Invalid or expired reset token.")

        user_id = row["user_id"]
        with transaction(conn):
            if not tokens.mark_used(row["id"]):
                raise HTTPException(status_code=400, detail="Invalid or expired reset token.")
            UserRepository(conn).update_password_hash(user_id, hash_password(req.password))
            AuthSessionRepository(conn).delete_all_for_user(user_id)
            tokens.invalidate_unused_for_user(user_id)

    return {"detail": "Password updated. You can log in with your new password."}
