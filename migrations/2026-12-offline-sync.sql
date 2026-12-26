-- Migration: offline play. Innings played on the phone with no connection sync back with a client id; this table
-- remembers each id so a retried sync never counts an innings twice. Additive and safe to repeat.
-- Run once against the live database (before or after deploying; until it runs, syncing answers back fails with a
-- message naming this file, and the phone keeps the innings to try again):
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2026-12-offline-sync.sql
CREATE TABLE IF NOT EXISTS offline_innings (
  client_id  TEXT PRIMARY KEY,
  session_id INTEGER,
  status     TEXT NOT NULL,   -- pending | saved | practice | rejected
  created_at TEXT NOT NULL
);
