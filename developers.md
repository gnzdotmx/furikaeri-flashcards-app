# Developer guide

For **normal use** (default settings), see [README.md](README.md). This guide is for **custom installs** (different ports, paths, study settings) and **contributors** (tech stack, APIs, testing).

---

## Run the app

**Prerequisites:** Docker and Docker Compose. From the **project root** (where `compose.yml` and `Makefile` are):

```bash
make run
```

- **App:** http://localhost:8000  
- **Health:** http://localhost:8000/health  

Stop: `make stop`.

### Environment variables

Copy `.env.example` to `.env` and edit. Common overrides:

| Variable | Purpose |
|----------|---------|
| `APP_ENV` | Environment name (e.g. `production`) |
| `SQLITE_PATH` | Path to SQLite database file |
| `CORS_ALLOW_ORIGINS` | Allowed origins for CORS (comma-separated) |
| `JWT_SECRET` | Secret for JWT (required; at least 32 characters in production) |
| `STUDY_CONFIG_PATH` | Path to optional `study_config.yaml` (scheduler/session/import limits) |
| `APP_PUBLIC_URL` | Base URL for password-reset links (default `http://localhost:8000`) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` / `SMTP_USE_TLS` | Optional SMTP for password-reset email; when `SMTP_HOST` is unset the reset link is logged |
| `PASSWORD_RESET_TTL_SECONDS` | Reset token lifetime (default 3600; clamped 300–86400) |

See `.env.example` for the full list.

- **Production:** Session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` when `APP_ENV=production`. CSRF uses a readable `csrf_token` cookie plus `X-CSRF-Token` on cookie-auth mutations (see `flashcards/app/api/AUTH.md`). Serve over **HTTPS** (e.g. reverse proxy with TLS).
- **CORS:** Same-origin deployment needs no CORS config. For a separate frontend origin, set `CORS_ALLOW_ORIGINS` to explicit origins (e.g. `https://app.example.com`). Do **not** use `*` in production. Allowed headers include `Authorization` and `X-CSRF-Token`.
- **Data (Docker):** Volume `flashcards_data` is mounted at `/data`. SQLite default: `/data/flashcards.sqlite`. Audio cache: `/data/audio_cache/`. When overriding `SQLITE_PATH`, use a path the container can read/write.

---

## Tech stack

| Layer | Stack |
|-------|--------|
| **Backend** | Python 3.12+, FastAPI, Uvicorn, SQLite (WAL), Pydantic |
| **Auth** | JWT (HS256), Argon2 password hashing, server-side sessions (`auth_sessions` table), CSRF double-submit for cookie mutations |
| **Frontend** | React 18, TypeScript, Vite 5, React Router 6, Vitest, Playwright (E2E) |
| **Scheduler** | FSRS-style spaced repetition (stability/difficulty, learning steps) |
| **TTS** | espeak-ng (cached audio for reading/listening cards) |
| **Config** | Env vars (`.env.example`); optional YAML (`study_config.yaml`) |

Backend deps: `flashcards/app/api/pyproject.toml`. Frontend deps: `flashcards/app/web/package.json`. One Dockerfile builds the API and serves the built web app when `SERVE_WEB=true`.

---

## Project structure

```
flashcards/app/
├── api/                    # Backend (FastAPI)
│   ├── app/
│   │   ├── auth/           # JWT, password hashing, dependencies
│   │   ├── db.py           # SQLite connection, migrations, transaction helper
│   │   ├── logging_config.py
│   │   ├── main.py         # FastAPI app, middleware, static files, health/version
│   │   ├── migrations/    # SQL migrations (0001_init.sql, …)
│   │   ├── middleware/    # Auth session, CSRF, rate limit, security headers
│   │   ├── personalization/ # Bandit, user prefs, FSRS params
│   │   ├── repositories/  # Data access (users, decks, cards, notes, sessions, …)
│   │   ├── routes/        # API route modules (auth, sessions, cards, imports, metrics, tts, admin)
│   │   ├── scheduler/     # FSRS-style scheduler, clock, strategy
│   │   ├── settings.py
│   │   ├── study_config.py # Study/scheduler/session/limits/import config (defaults + YAML)
│   │   ├── tts/           # TTS strategy, espeak, cache, kana
│   │   ├── exports/       # CSV export
│   │   ├── imports/       # CSV import (grammar/kanji/vocab), adapters
│   │   ├── cards/         # Card factory, types
│   │   └── version.py
│   ├── scripts/           # reset_data.py, audit
│   ├── conftest.py        # Pytest: JWT_SECRET for tests
│   ├── pyproject.toml
│   └── AUTH.md            # Auth/sessions documentation
└── web/                   # Frontend (React, Vite)
    ├── src/
    │   ├── api/           # Hand-written client modules + OpenAPI types
    │   │   ├── openapi.json   # Committed FastAPI schema snapshot
    │   │   ├── generated.ts   # openapi-typescript output (do not edit)
    │   │   └── sessions.ts    # Example module using generated request types
    │   ├── App.tsx        # Tabs, routing, error boundary
    │   ├── context/       # AuthContext, AppContext, StudyContext
    │   ├── tabs/          # Study, Decks, Import, Search, Metrics, Leeches, Account
    │   ├── views/         # LandingView (login/register)
    │   └── components/    # StudyCard, ErrorBoundary, ErrorFallback
    ├── scripts/
    │   └── generate-api-types.sh  # curl /openapi.json → generated.ts
    ├── package.json       # Exact versions; package-lock.json is source of truth
    ├── playwright.config.ts
    ├── e2e/               # Playwright critical-path specs (make e2e)
    └── vite.config.ts
```

### OpenAPI client types (web)

Frontend request types are generated from the FastAPI OpenAPI schema so `src/api/*.ts` stays aligned with the backend.

1. Start the app (`make run` or `docker compose up -d --wait`).
2. From project root: **`make generate-api`** (or from `flashcards/app/web/`: `npm run generate:api`).
3. Commit both `src/api/openapi.json` and `src/api/generated.ts`.

Offline regen from the committed schema (CI): `OPENAPI_OFFLINE=1 npm run generate:api`.

`sessions.ts` is the reference consumer: it imports `components` / `paths` from `generated.ts` for `SessionStartReq`, `SessionAnswerReq`, and next-card query params. Response shapes are still hand-typed until routes gain `response_model`s. CI fails if the committed generated files are stale (lint job offline; E2E job against the running container).


### Frontend dependencies (web)

- `package.json` uses **exact versions** (no `^` or `~`). **`package-lock.json`** is the source of truth; use **`npm ci`** in CI and Docker (Dockerfile already does).
- To upgrade: change the version in `package.json`, then from `flashcards/app/web/` run `rm -rf node_modules && npm install` and commit both files. **Always delete `node_modules` first** — otherwise npm can prune other platforms’ optional packages (e.g. `@rollup/rollup-linux-x64-musl`) from the lockfile and break the Alpine Docker build on CI.
- To inspect versions: from `flashcards/app/web/` run `npm run versions` (or `npm ls`).

### Study by label

- Cards can have **label tags** (e.g. `label:foo`) in `tags_json`. Grammar, Kanji, and Vocabulary CSV imports support an optional **`labels`** column (values split on `;` or `,`, then normalized). Kanji and Grammar cards get the same `label:*` tags when `labels` is present.
- **Study by label:** In the Study tab, pick a deck, optionally a label, then “Start label session”. Backend: `nextCard` accepts `?label=label:...`; labels at `GET /api/decks/{deck_id}/labels`. Frontend: `StudyContext` keeps `studyLabel` and `activeLabelFilter`.

### CSV import and deck export formats

Imports are implemented in `app/imports/adapters.py` (`GrammarCsvAdapter`, `KanjiCsvAdapter`, `VocabularyCsvAdapter`). Rows are validated with per-cell length limits from `study_config` (`import.max_cell_chars_default`, default 20_000). UTF-8 (with BOM allowed); use `csv` quoting for cells that contain commas or newlines.

**Optional columns (all types that support them):**

| Column | Purpose |
|--------|--------|
| `labels` | Short tags; split on `;` or `,`; stored in note `fields_json` and emitted as `label:*` card tags. |
| `notes` | Longer free text; stored in note `fields_json`; copied into card `back_template` as `notes` when non-empty; shown in the UI as “Deck note”. Normalized with NFKC; internal newlines preserved (unlike `norm_text` on other fields). Only read if a `notes` header exists. When exporting a deck, this `notes` cell may also include your per-card **My note** text (from `card_study_notes`) merged for the authenticated account. |

**Recommended header order** (matches **deck export** in `app/exports/deck_export.py` for round-trip):

- **Grammar:** `japanese_expression`, `english_meaning`, `grammar_structure`, `labels`, `notes`, `example_1` … `example_5` (more `example_*` columns are still collected as examples).
- **Kanji:** `rank`, `kanji`, `onyomi`, `kunyomi`, `meaning`, `labels`, `notes`, `example_1` …
- **Vocabulary:** `rank`, `word`, `reading_kana`, `reading_romaji`, `part_of_speech`, `labels`, `notes`, `meaning`, `example_1` …

**Vocabulary column order:** `meaning` may appear before or after `labels`/`notes` in the file; `DictReader` matches by name. Repo JLPT vocab CSVs under `data/jlpt/` use `…, part_of_speech, meaning, labels, notes, example_1, …`.

**Export:** `export_deck_csv` writes one row per content note using the same field names; cells are passed through `sanitize_csv_cell` in `app/exports/csv_export.py` to reduce spreadsheet formula injection when opened in Excel/Sheets.
For authenticated exports, deck CSV `notes` is composed of the deck note plus distinct per-card **My note** bodies for cards that share the same note (merged into a single CSV cell). Re-import stores that merged text back into the deck CSV `notes` field (shown as **Deck note**), not as separate per-card `card_study_notes` rows.

### Sync / merge behavior
When syncing/importing with **Merge examples into existing**, examples are merged/deduped while deck `notes` are preserved unless the incoming CSV row has a non-empty `notes` cell.

---

## Auth and API

See **`flashcards/app/api/AUTH.md`** for full details. Summary:

- **Required env:** `JWT_SECRET` (at least 32 characters). Optional: `JWT_ALGORITHM` (default `HS256`).
- **Endpoints:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`. All other `/api/*` routes require a valid Bearer token and matching row in `auth_sessions`.
- **Middleware:** Auth session (outer) → rate limit → security headers. Public paths: `/health`, `/api/health`, `/api/version`, `/api/auth/register`, `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`. Forgot-password is rate-limited more strictly than login/register.
- **Password reset:** Tokens are stored as SHA-256 hashes in `password_reset_tokens` (migration `0014`). Forgot-password always returns a generic message. Reset updates the password and invalidates all sessions for that user. Without SMTP, the API logs the reset link (self-hosted recovery). With SMTP, configure `SMTP_*` and `APP_PUBLIC_URL`.
- **Frontend:** Token in `sessionStorage`; sent as `Authorization: Bearer`; optional HttpOnly cookie `furikaeri_session` for same-origin. Landing page supports forgot/reset (`/?reset_token=…`).
- **Validation:** Path/query/body IDs are length-limited (e.g. 80 chars). Enums allowlisted. CSV upload size capped (default 50 MiB).

---

## Scheduler and study config

- **Scheduler:** FSRS-style in `app/scheduler/` (`fsrs.py`, `strategy.py`, `clock.py`). Cards have stability, difficulty, learning step; new cards go through learning steps then intervals. Target retention and learning steps come from study config.
- **Study config:** `app/study_config.py` loads defaults and optional YAML. Path: env `STUDY_CONFIG_PATH` or `{DATA_DIR}/study_config.yaml` or `./study_config.yaml`. See `study_config.yaml.example` for keys (SchedulerConfig, SessionConfig, LimitsConfig, ImportConfig, CardsConfig). Values are validated and clamped; invalid or missing keys fall back to defaults.
- **Grammar card types:** By default, grammar import emits `grammar_meaning_recognition` plus optional `grammar_structure_production` (when `grammar_structure` looks like a pattern) and `grammar_cloze` (when an example contains the expression). Toggle via `cards.grammar_structure_production` / `cards.grammar_cloze` in study_config. Existing decks are unchanged until reimported.
- **Custom study config:** Copy `flashcards/app/api/study_config.yaml.example` to `study_config.yaml` in your data directory (e.g. `/data` in Docker) or set `STUDY_CONFIG_PATH`; restart the app after changes.

---

## API routes (prefix `/api`)

| Router | Purpose |
|--------|---------|
| **auth** | register, login, logout, me, forgot-password, reset-password |
| **sessions** | start session, submit rating, end session, session state |
| **cards** | decks list, deck detail, cards list, notes, leeches, suspend/unsuspend, PATCH card front/back, export CSV, delete deck |
| **imports** | import CSV (grammar/kanji/vocab), merge/skip options |
| **metrics** | retention proxy, streak, daily goal, rating distribution, time per card |
| **tts** | generate/cache audio for text |
| **admin** | debug/health-style endpoints if needed |

Routes use repositories for DB access; auth dependency injects current user. See `app/routes/__init__.py` for inclusion.

---

## Database

- **SQLite** with WAL; path from env `SQLITE_PATH` (default `{DATA_DIR}/flashcards.sqlite`). Migrations in `app/migrations/` applied on startup; version in `schema_migrations`.
- **Key tables:** `users`, `auth_sessions`, `password_reset_tokens`, `decks` (with `owner_user_id`, `visibility`, optional `slug`), `notes`, `cards`, `review_state`, `study_sessions`, `session_seen`, `events`, `bandit_state`, `user_prefs`, `user_fsrs_params`. Foreign keys enabled; scripts (e.g. `reset_data.py`) respect delete order.
- **Multi-user decks:** Each imported deck is owned by the creating user (`decks.owner_user_id`). `GET /api/decks` returns the current user’s decks plus shared decks (`owner_user_id IS NULL`). Delete, export, and sync require ownership (shared/NULL decks remain editable by any authenticated user). Migration `0013_deck_ownership.sql` backfills existing decks to the first registered user when present. Owners can set `visibility` to `public` (`PATCH /api/decks/{id}`); `GET /api/decks/public` lists the library and `POST /api/decks/{id}/fork` clones a public deck into the caller’s private library without copying `review_state` (migration `0015_deck_visibility.sql`).

---

## Testing and lint

- **Run:** From project root, `make run`. App at http://localhost:8000.
- **Tests (recommended):** From the **project root**, `make test` — runs API pytest and web Vitest **in Docker** (same as CI).
- **E2E:** From the **project root**, `make e2e` — builds/starts the app with Docker Compose, then runs Playwright (`flashcards/app/web/e2e/`) against the compose `api` service. Projects: Desktop Chrome (`study-flow`) and iPhone 13 (`mobile-study` smoke: mode picker, review reveal/rate, card edit sheet, Match). Specs use a unique username/deck per run (no shared fixtures in the DB). Override base URL with `PLAYWRIGHT_BASE_URL` if needed. CI runs the same flow in the **E2E** job.
- **OpenAPI types:** After changing API request models, run `make generate-api` and commit `flashcards/app/web/src/api/openapi.json` + `generated.ts`. CI regenerates offline in **Lint** and re-fetches from the running container in **E2E**.
- **Lint:** API: Ruff (`make lint`). Web: ESLint, Prettier (`npm run lint`, `npm run fmt` in `flashcards/app/web/` or via `make lint` / `make fmt`).

---

## Useful commands

From the **project root** unless noted.

| Command | Description |
|--------|-------------|
| `make run` | Build (if needed), start containers. App at http://localhost:8000 |
| `make stop` | Stop containers |
| `make test` | Run API tests (pytest) and web tests (Vitest) **in containers** (CI-style) |
| `make e2e` | Start Docker Compose app, run Playwright E2E against it |
| `make generate-api` | Fetch `/openapi.json` from the running app, regenerate web API types |
| `make lint` | Lint API (Ruff) and web (ESLint) |
| `make fmt` | Format API (Ruff) and web (Prettier) |
| `make audit` | Run API and web security audits (e.g. pip-audit, npm audit) |
| `make reset-data` | Reset all deck/user data. Prompts for `yes` to confirm |
| `make logs` | Follow container logs (tail 200 lines) |
| `docker compose build --no-cache` | Rebuild API image from scratch (after Dockerfile or dependency changes) |

For reproducible web installs in CI/Docker, use **`npm ci`** (see `flashcards/app/web/package.json` and lockfile).

---

## Reset data

To clear all decks, cards, and review state:

1. **Reset script (recommended):** From project root, `make reset-data` (prompts for `yes`).
2. **Remove volume:** `make stop`, then `docker compose down -v`, then `make run`.

---

## Deploy / sync to server

From project root, sync repo to a server (excluding `./data` and `.gitignore`):

```bash
rsync -avz --exclude-from=.gitignore --exclude=data ./ user@YOUR_SERVER:/path/to/furikaeri-flashcards-app/
```

Replace `user@YOUR_SERVER` and the target path. The trailing `/` after `./` copies the **contents** of the current directory into the target path.

**Never commit `.env` or real secrets.** In production, serve over **HTTPS** so the session cookie’s `Secure` flag takes effect.
