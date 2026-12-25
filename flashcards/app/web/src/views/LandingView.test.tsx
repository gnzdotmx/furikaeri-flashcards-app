import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import { LandingView } from "./LandingView";
import * as api from "../api";

const baseAuth = {
  user: null,
  isAuthenticated: false,
  authLoading: false,
  authError: null as string | null,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  clearAuthError: vi.fn(),
};

function renderLanding(initialEntry = "/") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider value={baseAuth}>
        <LandingView />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("LandingView password reset", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    baseAuth.login.mockReset();
    baseAuth.register.mockReset();
    baseAuth.clearAuthError.mockReset();
    baseAuth.authError = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows Forgot password link on login and opens forgot form", () => {
    renderLanding();
    fireEvent.click(screen.getByRole("button", { name: /forgot password/i }));
    expect(screen.getByRole("heading", { name: /forgot password/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^email$/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send reset link/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /back to log in/i })).toBeInTheDocument();
  });

  it("submits forgot-password and shows generic success message", async () => {
    const spy = vi.spyOn(api, "forgotPasswordApi").mockResolvedValue({
      detail: "If an account exists for that email, a reset link has been sent.",
    });
    renderLanding();
    fireEvent.click(screen.getByRole("button", { name: /forgot password/i }));
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: "user@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith("user@example.com");
    });
    expect(
      await screen.findByText(/if an account exists for that email/i),
    ).toBeInTheDocument();
  });

  it("opens reset form when reset_token is in the URL", () => {
    renderLanding("/?reset_token=abc123token");
    expect(screen.getByRole("heading", { name: /reset password/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/new password/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
  });

  it("submits reset-password with token and new password", async () => {
    const spy = vi.spyOn(api, "resetPasswordApi").mockResolvedValue({
      detail: "Password updated. You can log in with your new password.",
    });
    renderLanding("/?reset_token=tokensecret");
    fireEvent.change(screen.getByLabelText(/new password/i), { target: { value: "newpass123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "newpass123" } });
    fireEvent.click(screen.getByRole("button", { name: /update password/i }));
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith("tokensecret", "newpass123");
    });
    expect(await screen.findByText(/password updated/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /sign in/i })).toBeInTheDocument();
  });

  it("rejects mismatched passwords on reset", async () => {
    const spy = vi.spyOn(api, "resetPasswordApi");
    renderLanding("/?reset_token=tokensecret");
    fireEvent.change(screen.getByLabelText(/new password/i), { target: { value: "newpass123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "different1" } });
    fireEvent.click(screen.getByRole("button", { name: /update password/i }));
    expect(await screen.findByText(/passwords do not match/i)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});
