#!/usr/bin/env sh
# Generate TypeScript types from the FastAPI OpenAPI schema.
#
# Usage:
#   ./scripts/generate-api-types.sh
#     Fetch from OPENAPI_URL (default http://localhost:8000/openapi.json),
#     save schema to src/api/openapi.json, write src/api/generated.ts.
#
#   OPENAPI_OFFLINE=1 ./scripts/generate-api-types.sh
#     Regenerate from the committed src/api/openapi.json (no network).
#
#   OPENAPI_SCHEMA=/path/to/openapi.json ./scripts/generate-api-types.sh
#     Copy that schema into src/api/openapi.json, then generate.
set -eu

ROOT="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

OUT_SCHEMA="src/api/openapi.json"
OUT_TS="src/api/generated.ts"
URL="${OPENAPI_URL:-http://localhost:8000/openapi.json}"

mkdir -p src/api

if [ -n "${OPENAPI_SCHEMA:-}" ]; then
  if [ ! -f "$OPENAPI_SCHEMA" ]; then
    echo "error: OPENAPI_SCHEMA not found: $OPENAPI_SCHEMA" >&2
    exit 1
  fi
  cp "$OPENAPI_SCHEMA" "$OUT_SCHEMA"
  echo "Using schema from $OPENAPI_SCHEMA"
elif [ "${OPENAPI_OFFLINE:-}" = "1" ]; then
  if [ ! -f "$OUT_SCHEMA" ]; then
    echo "error: OPENAPI_OFFLINE=1 but $OUT_SCHEMA is missing" >&2
    exit 1
  fi
  echo "Using committed schema $OUT_SCHEMA"
else
  echo "Fetching OpenAPI schema from $URL"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$URL" -o "$OUT_SCHEMA"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$OUT_SCHEMA" "$URL"
  else
    echo "error: need curl or wget to fetch $URL (or set OPENAPI_OFFLINE=1 / OPENAPI_SCHEMA)" >&2
    exit 1
  fi
fi

# Prefer local binary when node_modules is present; fall back to npx.
if [ -x "node_modules/.bin/openapi-typescript" ]; then
  node_modules/.bin/openapi-typescript "$OUT_SCHEMA" -o "$OUT_TS"
else
  npx --yes openapi-typescript "$OUT_SCHEMA" -o "$OUT_TS"
fi

echo "Wrote $OUT_TS"
