-- Migration: a login for each parent and kid (issue #95). Additive only: new columns, new tables and indexes, plus
-- tagging the old site-wide login events as kid 1's. The code deployed before it keeps working after it runs (it reads
-- none of the new columns, still signs in with the shared PINs, and still sees the old login events for kid 1).
--   parents.email          lower-cased sign-in email (unique), NULL until the parent has a login
--   parents.password_hash  pbkdf2$<iterations>$<salt>$<hash>, NULL until the one-time setup (POST /api/setup)
--   kids.pin_hash          the kid's own PIN, same format; set from today's KID_PIN by the setup
--   devices                a kid's phone or tablet, set up by a parent; the browser keeps <id>.<token> in bc_dev and
--                          only the token's SHA-256 is stored here
--   login_failures         wrong passwords and PINs, one row each, keyed by account or device (see lib/api/throttle.js)
--
-- Run ONCE, on brickfield-db-preview first, then on the live database after a backup, BEFORE merging the PR:
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2027-01-logins.sql
-- Undo: migrations/2027-01-logins-revert.sql (after the code is back to the version before #95).

ALTER TABLE parents ADD COLUMN email TEXT;
ALTER TABLE parents ADD COLUMN password_hash TEXT;
CREATE UNIQUE INDEX idx_parents_email ON parents(email);

ALTER TABLE kids ADD COLUMN pin_hash TEXT;

CREATE TABLE devices (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kid_id       INTEGER NOT NULL,
  token_hash   TEXT    NOT NULL UNIQUE,
  label        TEXT,
  created_by   INTEGER,
  created_at   TEXT    NOT NULL,
  last_seen_at TEXT,
  revoked_at   TEXT
);
CREATE INDEX idx_devices_kid ON devices(kid_id);

CREATE TABLE login_failures (
  key        TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_lf_key ON login_failures(key, created_at);

-- Every event so far is family 1's (there was only kid 1). Logins and wrong PINs were written with no kid; from now on
-- the parent activity list shows only the kid's own events, so tag those as kid 1 to keep them in its history.
UPDATE events SET kid_id = 1 WHERE kid_id IS NULL;
