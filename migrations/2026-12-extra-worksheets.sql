-- Migration: extra worksheets. An extra worksheet is not a week's Match: he can play it any time, on screen or on
-- paper, and it never counts toward runs, wickets, the streak, byes or badges. Its sessions carry sessions.extra = 1.
-- Run once against an existing database BEFORE deploying the matching code:
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2026-12-extra-worksheets.sql
-- Each ALTER fails if its column already exists (it means this was already run).
ALTER TABLE worksheets ADD COLUMN extra INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN extra INTEGER NOT NULL DEFAULT 0;
