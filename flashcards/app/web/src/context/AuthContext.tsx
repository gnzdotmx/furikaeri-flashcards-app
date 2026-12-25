import React, { useCallback, useEffect, useState } from "react";
import { fetchMe, loginApi, logoutApi, registerApi } from "../api";
import type { AuthUser } from "../api";
import { AuthContext, useAuth, type AuthContextValue } from "./contextAuth";

// eslint-disable-next-line react-refresh/only-export-components
export { AuthContext, useAuth, type AuthContextValue };

/** Legacy key from tab-scoped sessionStorage auth; cleared on startup. */
const LEGACY_TOKEN_KEY = "furikaeri_access_token";

function clearLegacyStoredToken(): void {
  try {
    sessionStorage?.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    clearLegacyStoredToken();
    fetchMe()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setAuthLoading(false));
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    setAuthError(null);
    try {
      const data = await loginApi(username, password);
      setUser(data.user);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Login failed";
      setAuthError(message);
      throw e;
    }
  }, []);

  const register = useCallback(async (username: string, email: string, password: string) => {
    setAuthError(null);
    try {
      const data = await registerApi(username, email, password);
      setUser(data.user);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Registration failed";
      setAuthError(message);
      throw e;
    }
  }, []);

  const logout = useCallback(() => {
    logoutApi().catch(() => { /* best-effort invalidate server session */ });
    setUser(null);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value: AuthContextValue = {
    user,
    isAuthenticated: user != null && (user.username != null || user.email != null),
    authLoading,
    authError,
    login,
    register,
    logout,
    clearAuthError,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
