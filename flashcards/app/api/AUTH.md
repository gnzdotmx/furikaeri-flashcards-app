# Auth (register / login / sessions / password reset / CSRF)

The API requires authentication for all endpoints except health, version, and auth (register/login/forgot/reset). Each login or register creates a server-side session; every protected request is validated by middleware against that session.

## Environment

- **JWT_SECRET** (required): Must be set in the environment (e.g. in `.env`). Use a strong secret (at least 32 characters for HS256). The app will not start without it. See `.env.example`.
- **JWT_ALGORITHM** (default: `HS256`): Algorithm for signing JWTs.
- **APP_PUBLIC_URL** (default: `http://localhost:8000`): Base URL used in password-reset links.
- **SMTP_*** (optional): When `SMTP_HOST` is set, forgot-password emails are sent via SMTP. When unset, the reset link is logged so self-hosted operators can recover access without mail. See `.env.example` and `developers.md`.
- **PASSWORD_RESET_TTL_SECONDS** (default: `3600`): Reset token lifetime (clamped 5 minutes–24 hours).

## Endpoints

- `POST /api/auth/register` — body: `{ "username", "email", "password" }`. Creates user and session. Returns `{ "access_token", "token_type": "bearer", "user" }`. Sets session + CSRF cookies.
- `POST /api/auth/login` — body: `{ "username", "password" }`. Creates session. Returns same shape. Rotates the CSRF cookie.
- `POST /api/auth/logout` — invalidates the current session (requires auth; CSRF if using the session cookie). Clears session and CSRF cookies.
- `GET /api/auth/me` — returns current user (requires valid session). Refreshes the session cookie and ensures a CSRF cookie is present.
- `POST /api/auth/forgot-password` — body: `{ "email" }`. Always returns a generic message (does not reveal whether the email exists). Creates a time-limited token (SHA-256 hash stored in `password_reset_tokens`).
- `POST /api/auth/reset-password` — body: `{ "token", "password" }`. Consumes a valid unused token, updates the password, and invalidates all sessions for that user.

## Middleware (onion)

Outer → inner for each request: security headers → rate limit → CSRF → auth session → route.

- **Public paths** (no auth): `/health`, `/api/health`, `/api/version`, `/api/auth/register`, `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`.
- **Protected paths**: all other `/api/*` routes require a valid `Authorization: Bearer <token>` and a matching valid session in the DB. Invalid or missing token/session returns 401.

Sessions are stored in `auth_sessions` (migration 0010). Login/register create a session and put its id (`jti`) in the JWT; logout deletes the session so the token cannot be reused. Password reset deletes all of the user’s sessions.

## Session cookie

Login and register responses set an HttpOnly cookie (`furikaeri_session`) with the same token. The middleware accepts the token from either the `Authorization: Bearer` header or this cookie, so same-origin requests can rely on the cookie (e.g. after a refresh). Logout clears the cookie.

## CSRF (double-submit)

Defense in depth beyond `SameSite=Lax` for cookie-authenticated mutations:

- Login/register set a readable (not HttpOnly) `csrf_token` cookie and rotate it on each login.
- For `POST` / `PUT` / `PATCH` / `DELETE` on protected `/api/*` routes, if the session cookie is present, the request must send `X-CSRF-Token` matching `csrf_token` (compared with `secrets.compare_digest`). Mismatch or missing token → **403**.
- **Bearer-only** clients (Authorization header, no `furikaeri_session` cookie) are exempt — prefer Bearer for scripts/API clients; do not rely on cookies for third-party clients.
- Public auth endpoints (register/login/forgot/reset) and all `GET`s are exempt.
- `GET /api/auth/me` issues a CSRF cookie if missing so a refreshed SPA can mutate safely.

## Frontend

The web app uses a **landing page** (login/register/forgot/reset) when not authenticated; there are no tabs until the user signs in. After login, the user sees the tabbed app (Study, Import, Decks, etc.) with Study as the default tab. The token is stored in `sessionStorage` and sent as `Authorization: Bearer`; requests use `credentials: "include"` so the session cookie is also sent. Mutating requests include `X-CSRF-Token` from the `csrf_token` cookie. Logout calls `POST /api/auth/logout` to invalidate the server session and clear cookies, then clears the stored token. Reset links open `/?reset_token=…` on the landing page.
