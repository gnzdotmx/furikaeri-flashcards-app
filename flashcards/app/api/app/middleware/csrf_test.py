"""Tests for CSRF double-submit middleware."""

import os
import tempfile
from pathlib import Path

import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient

from app.auth.csrf import CSRF_COOKIE_NAME, CSRF_HEADER_NAME
from app.auth.dependencies import SESSION_COOKIE_NAME
from app.main import create_app

TEST_JWT_SECRET = "test-jwt-secret-at-least-32-bytes-for-hs256"


@pytest.fixture(autouse=True)
def _bypass_rate_limit_in_tests():
    old = os.environ.get("TESTING")
    os.environ["TESTING"] = "1"
    try:
        yield
    finally:
        if old is None:
            os.environ.pop("TESTING", None)
        else:
            os.environ["TESTING"] = old


def _test_client() -> TestClient:
    tmp = Path(tempfile.mkdtemp(prefix="furikaeri_csrf_"))
    os.environ["SQLITE_PATH"] = str(tmp / "test.sqlite")
    os.environ["DATA_DIR"] = str(tmp)
    os.environ["AUDIO_CACHE_DIR"] = str(tmp / "audio_cache")
    os.environ["JWT_SECRET"] = TEST_JWT_SECRET
    return TestClient(create_app())


def _register(client: TestClient, username: str = "csrfuser") -> dict:
    r = client.post(
        "/api/auth/register",
        json={
            "username": username,
            "email": f"{username}@example.com",
            "password": "pass123456",
        },
    )
    assert r.status_code == 200, (r.status_code, r.text)
    return r.json()


def test_cookie_auth_mutating_without_csrf_returns_403():
    client = _test_client()
    _register(client)
    # Session + CSRF cookies present from register; drop only CSRF so check fails.
    client.cookies.delete(CSRF_COOKIE_NAME)
    r = client.post("/api/auth/logout")
    assert r.status_code == 403
    assert "csrf" in (r.json().get("detail") or "").lower()


def test_cookie_auth_mutating_with_mismatched_csrf_returns_403():
    client = _test_client()
    _register(client)
    r = client.post(
        "/api/auth/logout",
        headers={CSRF_HEADER_NAME: "not-the-cookie-value"},
    )
    assert r.status_code == 403


def test_cookie_auth_mutating_with_matching_csrf_succeeds():
    client = _test_client()
    _register(client)
    csrf = client.cookies.get(CSRF_COOKIE_NAME)
    assert csrf
    r = client.post("/api/auth/logout", headers={CSRF_HEADER_NAME: csrf})
    assert r.status_code == 200


def test_bearer_only_bypasses_csrf():
    client = _test_client()
    data = _register(client)
    token = data["access_token"]
    client.cookies.delete(SESSION_COOKIE_NAME)
    client.cookies.delete(CSRF_COOKIE_NAME)
    r = client.post(
        "/api/auth/logout",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert r.status_code == 200


def test_register_sets_csrf_cookie_readable():
    client = _test_client()
    r = client.post(
        "/api/auth/register",
        json={"username": "csrfset", "email": "csrfset@example.com", "password": "pass123456"},
    )
    assert r.status_code == 200
    set_cookie = r.headers.get("set-cookie") or ""
    # Multiple Set-Cookie headers may be joined; csrf_token must be present and not HttpOnly.
    assert CSRF_COOKIE_NAME in set_cookie
    csrf = client.cookies.get(CSRF_COOKIE_NAME)
    assert csrf
    assert len(csrf) >= 20


def test_login_rotates_csrf_cookie():
    client = _test_client()
    _register(client, username="rotuser")
    first = client.cookies.get(CSRF_COOKIE_NAME)
    assert first
    r = client.post(
        "/api/auth/login",
        json={"username": "rotuser", "password": "pass123456"},
    )
    assert r.status_code == 200
    second = client.cookies.get(CSRF_COOKIE_NAME)
    assert second
    assert second != first


def test_get_does_not_require_csrf():
    client = _test_client()
    _register(client)
    client.cookies.delete(CSRF_COOKIE_NAME)
    r = client.get("/api/auth/me")
    assert r.status_code == 200
