-- Per-user starred/bookmarked cards + session filter for starred-only study.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS card_stars (
  user_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, card_id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (card_id) REFERENCES cards (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_card_stars_user ON card_stars (user_id);
CREATE INDEX IF NOT EXISTS idx_card_stars_card ON card_stars (card_id);

ALTER TABLE study_sessions ADD COLUMN starred_only INTEGER NOT NULL DEFAULT 0;
