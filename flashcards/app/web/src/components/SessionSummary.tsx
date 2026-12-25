import React from "react";
import type { LearnSummary } from "../api/sessions";

export type ReviewSessionSummary = {
  mode: "review" | "write";
  cards_reviewed: number;
  again: number;
  hard: number;
  good: number;
  easy: number;
  duration_ms?: number;
  streak_days?: number | null;
  reviews_toward_daily_goal?: number;
};

export type SessionSummaryStat = {
  id: string;
  value: React.ReactNode;
  label: string;
};

export type SessionSummaryProps = {
  title: string;
  stats: SessionSummaryStat[];
  onEnd: () => void;
};

export function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

export function SessionSummary({ title, stats, onEnd }: SessionSummaryProps) {
  return (
    <div className="sessionSummary" role="status" aria-label="Session complete">
      <div className="sessionSummaryTitle">{title}</div>
      <ul className="sessionSummaryStats">
        {stats.map((s) => (
          <li key={s.id}>
            <strong>{s.value}</strong> {s.label}
          </li>
        ))}
      </ul>
      <button type="button" className="button buttonPrimary" onClick={onEnd}>
        Done
      </button>
    </div>
  );
}

export function learnSummaryStats(summary: LearnSummary): SessionSummaryStat[] {
  const accuracy =
    summary.answers > 0
      ? Math.round(((summary.answers - summary.retries) / summary.answers) * 100)
      : 100;
  const stats: SessionSummaryStat[] = [
    {
      id: "mastered",
      value: (
        <>
          {summary.mastered_count} / {summary.batch_total}
        </>
      ),
      label: "mastered",
    },
    { id: "seen", value: summary.answers, label: "cards seen" },
    { id: "retries", value: summary.retries, label: "retries" },
  ];
  if (summary.duration_ms != null && summary.duration_ms > 0) {
    stats.push({ id: "time", value: formatDuration(summary.duration_ms), label: "spent" });
  }
  stats.push({ id: "accuracy", value: `${accuracy}%`, label: "first-pass" });
  return stats;
}

export function reviewSummaryStats(summary: ReviewSessionSummary): SessionSummaryStat[] {
  const known = summary.good + summary.easy + summary.hard;
  const accuracy =
    summary.cards_reviewed > 0 ? Math.round((known / summary.cards_reviewed) * 100) : 100;
  const stats: SessionSummaryStat[] = [
    { id: "reviewed", value: summary.cards_reviewed, label: "cards reviewed" },
    { id: "accuracy", value: `${accuracy}%`, label: "accuracy" },
  ];
  if (summary.duration_ms != null && summary.duration_ms > 0) {
    stats.push({ id: "time", value: formatDuration(summary.duration_ms), label: "spent" });
  }
  if (summary.reviews_toward_daily_goal != null && summary.reviews_toward_daily_goal > 0) {
    stats.push({
      id: "daily",
      value: `+${summary.reviews_toward_daily_goal}`,
      label: "toward daily goal",
    });
  }
  if (summary.streak_days != null && summary.streak_days > 0) {
    stats.push({ id: "streak", value: `${summary.streak_days}d`, label: "streak" });
  }
  stats.push({
    id: "ratings",
    value: `${summary.again}/${summary.hard}/${summary.good}/${summary.easy}`,
    label: "Again / Hard / Good / Easy",
  });
  return stats;
}
