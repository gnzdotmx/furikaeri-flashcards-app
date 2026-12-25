/** Landing: login/register/forgot/reset. Tabbed app is shown after auth. */
import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { forgotPasswordApi, resetPasswordApi } from "../api";
import { useAuth } from "../context/AuthContext";

type LandingMode = "login" | "register" | "forgot" | "reset";

export function LandingView() {
  const { authLoading, authError, login, register, clearAuthError } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const resetTokenFromUrl = searchParams.get("reset_token")?.trim() || "";

  const [mode, setMode] = useState<LandingMode>(resetTokenFromUrl ? "reset" : "login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resetToken, setResetToken] = useState(resetTokenFromUrl);

  useEffect(() => {
    if (resetTokenFromUrl) {
      setResetToken(resetTokenFromUrl);
      setMode("reset");
    }
  }, [resetTokenFromUrl]);

  const switchMode = (newMode: LandingMode) => {
    setMode(newMode);
    clearAuthError();
    setConfirmError(null);
    setLocalError(null);
    setSuccessMessage(null);
    setConfirmPassword("");
    if (newMode !== "reset") {
      setPassword("");
    }
  };

  const clearResetTokenFromUrl = () => {
    if (!searchParams.has("reset_token")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("reset_token");
    setSearchParams(next, { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    setConfirmError(null);
    setLocalError(null);
    setSuccessMessage(null);

    if (mode === "register" || mode === "reset") {
      if (password !== confirmPassword) {
        setConfirmError("Passwords do not match.");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(username.trim(), password);
        setUsername("");
        setPassword("");
      } else if (mode === "register") {
        await register(username.trim(), email.trim(), password);
        setUsername("");
        setEmail("");
        setPassword("");
        setConfirmPassword("");
      } else if (mode === "forgot") {
        const result = await forgotPasswordApi(email.trim());
        setSuccessMessage(
          result.detail ||
            "If an account exists for that email, a reset link has been sent.",
        );
        setEmail("");
      } else {
        if (!resetToken) {
          setLocalError("Missing reset token. Request a new reset link.");
          return;
        }
        const result = await resetPasswordApi(resetToken, password);
        setSuccessMessage(result.detail || "Password updated. You can log in with your new password.");
        setPassword("");
        setConfirmPassword("");
        setResetToken("");
        clearResetTokenFromUrl();
        setMode("login");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Request failed";
      if (mode === "forgot" || mode === "reset") {
        setLocalError(message);
      }
      // login/register errors surface via authError
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="page landingPage">
        <main id="main-content" className="landingMain">
          <div className="panel">
            <p className="muted">Loading…</p>
          </div>
        </main>
      </div>
    );
  }

  const panelTitle =
    mode === "forgot"
      ? "Forgot password"
      : mode === "reset"
        ? "Reset password"
        : "Sign in";

  const panelSubtitle =
    mode === "forgot"
      ? "Enter your account email. If it exists, we will send a reset link."
      : mode === "reset"
        ? "Choose a new password for your account."
        : "Log in or create an account to use the app.";

  const displayError = authError || localError || confirmError;

  return (
    <div className="page landingPage">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="appHeader landingHeader">
        <div>
          <div className="title">Furikaeri</div>
          <div className="subtitle">Local JLPT flashcards app</div>
        </div>
      </header>
      <main id="main-content" className="landingMain">
        <div className="panel landingPanel">
          <h1 className="panelTitle">{panelTitle}</h1>
          <p className="panelSubtitle">{panelSubtitle}</p>

          {mode === "login" || mode === "register" ? (
            <div className="row" style={{ marginTop: 16, gap: 8 }}>
              <button
                type="button"
                className={`button ${mode === "login" ? "buttonPrimary" : "buttonSecondary"}`}
                onClick={() => switchMode("login")}
                aria-pressed={mode === "login"}
                disabled={submitting}
              >
                Log in
              </button>
              <button
                type="button"
                className={`button ${mode === "register" ? "buttonPrimary" : "buttonSecondary"}`}
                onClick={() => switchMode("register")}
                aria-pressed={mode === "register"}
                disabled={submitting}
              >
                Register
              </button>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} style={{ marginTop: 20 }} aria-busy={submitting}>
            {displayError ? (
              <div
                id="landing-form-error"
                className="alert"
                role="alert"
                style={{ marginBottom: 12 }}
              >
                {displayError}
              </div>
            ) : null}
            {successMessage ? (
              <div className="alert alertSuccess" role="status" style={{ marginBottom: 12 }}>
                {successMessage}
              </div>
            ) : null}

            {mode === "login" || mode === "register" ? (
              <div className="label" style={{ marginBottom: 10 }}>
                <label htmlFor="landing-username">Username</label>
                <input
                  id="landing-username"
                  type="text"
                  className="input"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  minLength={2}
                  maxLength={32}
                  disabled={submitting}
                />
              </div>
            ) : null}

            {mode === "register" || mode === "forgot" ? (
              <div className="label" style={{ marginBottom: 10 }}>
                <label htmlFor="landing-email">Email</label>
                <input
                  id="landing-email"
                  type="email"
                  className="input"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={submitting}
                />
              </div>
            ) : null}

            {mode === "login" || mode === "register" || mode === "reset" ? (
              <div
                className="label"
                style={{
                  marginBottom: mode === "register" || mode === "reset" ? 10 : 16,
                }}
              >
                <label htmlFor="landing-password">
                  {mode === "reset" ? "New password" : "Password"}
                </label>
                <input
                  id="landing-password"
                  type="password"
                  className="input"
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={mode === "login" ? 1 : 8}
                  aria-invalid={confirmError ? true : undefined}
                  disabled={submitting}
                />
                {mode === "register" || mode === "reset" ? (
                  <span className="muted" style={{ fontSize: 12, marginTop: 4, display: "block" }}>
                    At least 8 characters
                  </span>
                ) : null}
              </div>
            ) : null}

            {mode === "register" || mode === "reset" ? (
              <div className="label" style={{ marginBottom: 16 }}>
                <label htmlFor="landing-password-confirm">Confirm password</label>
                <input
                  id="landing-password-confirm"
                  type="password"
                  className="input"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setConfirmError(null);
                  }}
                  required
                  minLength={8}
                  aria-invalid={confirmError ? true : undefined}
                  aria-describedby={confirmError ? "landing-form-error" : undefined}
                  disabled={submitting}
                />
              </div>
            ) : null}

            {mode === "forgot" ? <div style={{ marginBottom: 16 }} /> : null}

            <button type="submit" className="button buttonPrimary" disabled={submitting}>
              {submitting
                ? "…"
                : mode === "login"
                  ? "Log in"
                  : mode === "register"
                    ? "Register"
                    : mode === "forgot"
                      ? "Send reset link"
                      : "Update password"}
            </button>
          </form>

          {mode === "login" ? (
            <p style={{ marginTop: 16 }}>
              <button
                type="button"
                className="buttonLink"
                onClick={() => switchMode("forgot")}
                disabled={submitting}
              >
                Forgot password?
              </button>
            </p>
          ) : null}

          {mode === "forgot" || mode === "reset" ? (
            <p style={{ marginTop: 16 }}>
              <button
                type="button"
                className="buttonLink"
                onClick={() => {
                  clearResetTokenFromUrl();
                  switchMode("login");
                }}
                disabled={submitting}
              >
                Back to log in
              </button>
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
