import { apiFetchInit } from "./core";

export type AuthUser = { id: string; username: string | null; email: string | null };

export type LoginResponse = {
  access_token: string;
  token_type: string;
  user: AuthUser;
};

export type RegisterResponse = LoginResponse;

export async function loginApi(username: string, password: string): Promise<LoginResponse> {
  const res = await fetch(
    "/api/auth/login",
    apiFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),
  );
  const data = await res.json();
  if (!res.ok) throw new Error((data as { detail?: string })?.detail ?? `login failed: ${res.status}`);
  return data as LoginResponse;
}

export async function registerApi(
  username: string,
  email: string,
  password: string,
): Promise<RegisterResponse> {
  const res = await fetch(
    "/api/auth/register",
    apiFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, email, password }),
    }),
  );
  const data = await res.json();
  if (!res.ok) throw new Error((data as { detail?: string })?.detail ?? `register failed: ${res.status}`);
  return data as RegisterResponse;
}

export async function fetchMe(): Promise<AuthUser> {
  const res = await fetch("/api/auth/me", apiFetchInit());
  const data = await res.json();
  if (!res.ok) throw new Error((data as { detail?: string })?.detail ?? `me failed: ${res.status}`);
  return data as AuthUser;
}

export async function logoutApi(): Promise<void> {
  const res = await fetch("/api/auth/logout", apiFetchInit({ method: "POST" }));
  if (!res.ok && res.status !== 401) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { detail?: string })?.detail ?? `logout failed: ${res.status}`);
  }
}

export async function forgotPasswordApi(email: string): Promise<{ detail: string }> {
  const res = await fetch(
    "/api/auth/forgot-password",
    apiFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }),
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { detail?: string })?.detail ?? `forgot password failed: ${res.status}`);
  }
  return data as { detail: string };
}

export async function resetPasswordApi(token: string, password: string): Promise<{ detail: string }> {
  const res = await fetch(
    "/api/auth/reset-password",
    apiFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    }),
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { detail?: string })?.detail ?? `reset password failed: ${res.status}`);
  }
  return data as { detail: string };
}

export type HealthResponse = {
  status: "ok";
  db: { ok: boolean; path: string; exists: boolean; writable_dir: boolean };
};

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(
    "/api/health",
    apiFetchInit({
      method: "GET",
      headers: { "Content-Type": "application/json" },
    }),
  );
  if (!res.ok) throw new Error(`health failed: ${res.status}`);
  return (await res.json()) as HealthResponse;
}
