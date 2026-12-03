-- Migration: runs lost for each all out (10 wickets). Additive and safe to repeat; nothing is charged for past sessions.
-- Run against the live D1 BEFORE deploying the matching code:
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2026-12-all-outs.sql
CREATE TABLE IF NOT EXISTS all_outs (
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id),
  outs       INTEGER NOT NULL,
  runs       INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
