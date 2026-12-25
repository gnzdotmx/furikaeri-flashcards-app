-- 0016_deck_folders.sql
-- User-scoped folders for organizing decks (flat; one level).

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (owner_user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_folders_owner_user_id ON folders (owner_user_id);

ALTER TABLE decks ADD COLUMN folder_id TEXT NULL REFERENCES folders (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_decks_folder_id ON decks (folder_id);
