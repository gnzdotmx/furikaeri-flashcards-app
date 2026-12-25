import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { ErrorFallback } from "./ErrorFallback";

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional fallback UI; defaults to <ErrorFallback /> with retry. */
  fallback?: ReactNode;
  /** Optional user-safe message (never pass error details here). */
  fallbackMessage?: string;
  /** Optional name for logging (e.g. tab or section name). */
  name?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  /** Short safe message for local debugging (not a stack trace). */
  errorMessage: string | null;
}

const LOG_PREFIX = "[ErrorBoundary]";

/** Catches render/lifecycle errors, logs to console, shows fallback. No stack traces to user. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error);
    const errorMessage = raw.replace(/\s+/g, " ").trim().slice(0, 200) || "Unknown render error";
    return { hasError: true, errorMessage };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    const name = this.props.name ? ` ${this.props.name}` : "";
    // Log for developers only; never render stack traces in UI
    if (typeof console !== "undefined" && console.error) {
      console.error(`${LOG_PREFIX}${name}`, error, errorInfo.componentStack);
    }
    try {
      sessionStorage.setItem(
        "furikaeri_last_error",
        JSON.stringify({
          name: this.props.name ?? null,
          message: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack?.split("\n").slice(0, 8) : null,
          at: new Date().toISOString(),
        }),
      );
    } catch {
      /* ignore quota / private mode */
    }
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback != null) {
        return this.props.fallback;
      }
      const detail = this.state.errorMessage;
      const message =
        this.props.fallbackMessage ??
        (detail
          ? `${DEFAULT_FALLBACK} (${detail})`
          : DEFAULT_FALLBACK);
      return (
        <ErrorFallback
          message={message}
          onRetry={this.handleRetry}
          retryLabel="Try again"
        />
      );
    }
    return this.props.children;
  }
}

const DEFAULT_FALLBACK =
  "Something went wrong in this section. You can try again or switch to another tab.";
