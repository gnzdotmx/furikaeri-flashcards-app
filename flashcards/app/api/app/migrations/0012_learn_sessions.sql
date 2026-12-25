-- 0012_learn_sessions.sql
-- Learn mode session state (Quizlet-style mastery batch)

PRAGMA foreign_keys = ON;

ALTER TABLE study_sessions ADD COLUMN learn_state_json TEXT;
