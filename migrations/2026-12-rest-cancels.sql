-- Migration: the parent can cancel a weekly rest day on that day (Parent > Overview > Due today), making it a normal day.
-- One row per cancelled day. Additive and safe to repeat.
-- Run once against the live database (before or after deploying; until it runs, the Cancel button shows an error):
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2026-12-rest-cancels.sql
CREATE TABLE IF NOT EXISTS rest_cancels (
  day        TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
