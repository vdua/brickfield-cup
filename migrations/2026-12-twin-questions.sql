-- Twin questions for Replay: a twin has kind 'twin' and twin_of = the question it mirrors (same method, new numbers).
-- Run once on an existing D1, before deploying the matching code:
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2026-12-twin-questions.sql
-- then load the starter twins (seed.sql only inserts rows that are missing):
--   npx wrangler d1 execute brickfield-db --remote --file=seed.sql
ALTER TABLE questions ADD COLUMN twin_of INTEGER;
CREATE INDEX IF NOT EXISTS idx_q_twin ON questions(twin_of);
