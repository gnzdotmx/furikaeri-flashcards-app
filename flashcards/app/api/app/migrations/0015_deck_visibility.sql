-- 0015_deck_visibility.sql
-- Public/shared decks: visibility flag and optional browse slug.

PRAGMA foreign_keys = ON;

ALTER TABLE decks ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private';
ALTER TABLE decks ADD COLUMN slug TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_decks_visibility ON decks (visibility);
CREATE UNIQUE INDEX IF NOT EXISTS idx_decks_slug ON decks (slug) WHERE slug IS NOT NULL;
