-- 0013_deck_ownership.sql
-- Per-user deck ownership: private decks for multi-user deployments.

PRAGMA foreign_keys = ON;

ALTER TABLE decks ADD COLUMN owner_user_id TEXT NULL REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_decks_owner_user_id ON decks (owner_user_id);

-- Backfill: prefer first registered user, else first user (bootstrap).
-- Decks remain shared (NULL) only when no users exist yet.
UPDATE decks
SET owner_user_id = COALESCE(
  (SELECT id FROM users WHERE username IS NOT NULL ORDER BY created_at ASC LIMIT 1),
  (SELECT id FROM users ORDER BY created_at ASC LIMIT 1)
)
WHERE owner_user_id IS NULL;
