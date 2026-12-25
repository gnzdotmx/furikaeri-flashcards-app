import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { AuthProvider, useAuth } from "./AuthContext";

const mockUser = { id: "u1", username: "alice", email: "alice@example.com" };

function AuthProbe() {
  const { user, isAuthenticated, authLoading } = useAuth();
  if (authLoading) return <div>loading</div>;
  return (
    <div>
      <span data-testid="authenticated">{String(isAuthenticated)}</span>
      <span data-testid="username">{user?.username ?? ""}</span>
    </div>
  );
}

describe("AuthProvider session restore", () => {
  beforeEach(() => {
    sessionStorage.setItem("furikaeri_access_token", "legacy-should-be-ignored");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it("restores user from HttpOnly session cookie via GET /api/auth/me", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url === "/api/auth/me") {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(mockUser),
          } as Response);
        }
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
      }),
    );

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
      expect(screen.getByTestId("username")).toHaveTextContent("alice");
    });

    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/me",
      expect.objectContaining({ credentials: "include" }),
    );
    expect(sessionStorage.getItem("furikaeri_access_token")).toBeNull();
  });

  it("shows unauthenticated when /api/auth/me returns 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 401,
          json: () => Promise.resolve({ detail: "Not authenticated" }),
        } as Response),
      ),
    );

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
    });
  });
});
