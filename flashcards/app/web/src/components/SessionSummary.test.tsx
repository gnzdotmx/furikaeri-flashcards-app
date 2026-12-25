import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import {
  SessionSummary,
  formatDuration,
  learnSummaryStats,
  reviewSummaryStats,
} from "./SessionSummary";

describe("SessionSummary helpers", () => {
  it("formats duration", () => {
    expect(formatDuration(500)).toBe("1s");
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(60_000)).toBe("1m");
    expect(formatDuration(90_000)).toBe("1m 30s");
  });

  it("builds learn summary stats", () => {
    const stats = learnSummaryStats({
      mastered_count: 8,
      batch_total: 10,
      answers: 12,
      retries: 4,
      duration_ms: 90_000,
    });
    expect(stats.map((s) => s.id)).toEqual(["mastered", "seen", "retries", "time", "accuracy"]);
    expect(stats.find((s) => s.id === "accuracy")?.value).toBe("67%");
  });

  it("builds review summary stats with streak contribution", () => {
    const stats = reviewSummaryStats({
      mode: "review",
      cards_reviewed: 10,
      again: 2,
      hard: 1,
      good: 5,
      easy: 2,
      duration_ms: 120_000,
      streak_days: 3,
      reviews_toward_daily_goal: 10,
    });
    expect(stats.find((s) => s.id === "accuracy")?.value).toBe("80%");
    expect(stats.find((s) => s.id === "streak")?.value).toBe("3d");
    expect(stats.find((s) => s.id === "daily")?.value).toBe("+10");
  });
});

describe("SessionSummary", () => {
  it("renders title, stats, and Done action", () => {
    const onEnd = vi.fn();
    render(
      <SessionSummary
        title="Review session complete"
        stats={[
          { id: "reviewed", value: 5, label: "cards reviewed" },
          { id: "accuracy", value: "80%", label: "accuracy" },
        ]}
        onEnd={onEnd}
      />,
    );
    expect(screen.getByRole("status", { name: /session complete/i })).toBeInTheDocument();
    expect(screen.getByText("Review session complete")).toBeInTheDocument();
    expect(screen.getByText("cards reviewed")).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^done$/i }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
