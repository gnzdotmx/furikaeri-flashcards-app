/** Bearer token, CSRF header, and auth headers for API calls. */

let authToken: string | null = null;

const CSRF_COOKIE_NAME = "csrf_token";
const CSRF_HEADER_NAME = "X-CSRF-Token";
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function authHeaders(): Record<string, string> {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

/** Read the double-submit CSRF cookie (not HttpOnly). */
export function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${CSRF_COOKIE_NAME}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length)) || null;
    }
  }
  return null;
}

function csrfHeaders(method: string): Record<string, string> {
  if (!MUTATING_METHODS.has(method.toUpperCase())) return {};
  const token = getCsrfToken();
  return token ? { [CSRF_HEADER_NAME]: token } : {};
}

/**
 * Default fetch init for same-origin API calls: always send the HttpOnly session
 * cookie. Bearer header is included when set (e.g. unit tests); browser sessions
 * rely on the cookie set at login/register. Mutating requests include X-CSRF-Token
 * from the readable csrf_token cookie when present.
 */
export function apiFetchInit(init: RequestInit = {}): RequestInit {
  const method = (init.method || "GET").toUpperCase();
  return {
    ...init,
    credentials: "include",
    headers: {
      ...authHeaders(),
      ...csrfHeaders(method),
      ...(init.headers as Record<string, string> | undefined),
    },
  };
}

export function isDev(): boolean {
  const meta = import.meta as { env?: { DEV?: boolean; MODE?: string } };
  if (typeof meta === "undefined" || !meta.env) return false;
  // Vitest runs with DEV true; avoid noisy client debug logs during npm test.
  if (meta.env.MODE === "test") return false;
  return !!meta.env.DEV;
}
