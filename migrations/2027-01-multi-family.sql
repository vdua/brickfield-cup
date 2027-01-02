-- Migration: multi-family data model (issue #93). Adds families, parents and kids, moves a copy of the per-kid
-- settings into kids, and tags every per-kid row with kid_id. Today's data becomes family 1, parent 1, kid 1.
-- No behaviour change: the app still reads its settings from `settings` until the API is scoped by kid (#94).
--
-- kid_id has DEFAULT 1 everywhere, only so that code deployed before this migration keeps working in the minutes
-- between running it and merging the PR that needs it. New code always sets kid_id itself.
-- Tables whose primary key gains kid_id (badges, holidays, rest_cancels, daily_bonus, week_slots, guide_status) are
-- rebuilt: create new, copy, drop, rename. The others get the column with ALTER TABLE.
--
-- Run ONCE, on brickfield-db-preview first, then on the live database after a backup, BEFORE merging the PR:
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2027-01-multi-family.sql
-- Undo: migrations/2027-01-multi-family-revert.sql (after the code is back to the version before #93).

CREATE TABLE families (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE parents (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE TABLE family_parents (
  family_id  INTEGER NOT NULL,
  parent_id  INTEGER NOT NULL,
  role       TEXT    NOT NULL DEFAULT 'parent',
  created_at TEXT    NOT NULL,
  PRIMARY KEY (family_id, parent_id)
);
CREATE INDEX idx_fp_parent ON family_parents(parent_id);
CREATE TABLE kids (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  family_id      INTEGER NOT NULL,
  display_name   TEXT    NOT NULL,
  team_name      TEXT    NOT NULL DEFAULT '',
  start_date     TEXT    NOT NULL,
  week_override  INTEGER NOT NULL DEFAULT 0,
  daily_goal_min INTEGER NOT NULL DEFAULT 30,
  rest_days      TEXT    NOT NULL DEFAULT '',
  show_solutions INTEGER NOT NULL DEFAULT 0,
  archived       INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT    NOT NULL
);
CREATE INDEX idx_kids_family ON kids(family_id);

INSERT INTO families(id, name, created_at) VALUES (1, 'Family 1', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
INSERT INTO parents(id, display_name, created_at) VALUES (1, 'Parent', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
INSERT INTO family_parents(family_id, parent_id, role, created_at) VALUES (1, 1, 'owner', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
INSERT INTO kids(id, family_id, display_name, team_name, start_date, week_override, daily_goal_min, rest_days, show_solutions, created_at)
SELECT 1, 1,
  COALESCE((SELECT value FROM settings WHERE key = 'player_name'), 'Champ'),
  COALESCE((SELECT value FROM settings WHERE key = 'team_name'), ''),
  COALESCE((SELECT value FROM settings WHERE key = 'start_date'), '2026-11-23'),
  COALESCE((SELECT value FROM settings WHERE key = 'week_override'), 0),
  COALESCE((SELECT value FROM settings WHERE key = 'daily_goal_min'), 30),
  COALESCE((SELECT value FROM settings WHERE key = 'rest_days'), ''),
  COALESCE((SELECT value FROM settings WHERE key = 'show_solutions'), 0),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

-- Tables that keep their key: add the column (every existing row becomes kid 1).
ALTER TABLE sessions ADD COLUMN kid_id INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_s_kid_week ON sessions(kid_id, week, kind);
CREATE INDEX idx_s_kid_ended ON sessions(kid_id, ended_at);
ALTER TABLE events ADD COLUMN kid_id INTEGER DEFAULT 1;             -- NULL for site events with no kid (logins)
UPDATE events SET kid_id = NULL WHERE type IN ('login', 'login_fail');
CREATE INDEX idx_e_kid ON events(kid_id, created_at);
ALTER TABLE rewards ADD COLUMN kid_id INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_rw_kid ON rewards(kid_id);
ALTER TABLE messages ADD COLUMN kid_id INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_m_kid ON messages(kid_id);
ALTER TABLE offline_innings ADD COLUMN kid_id INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_oi_kid ON offline_innings(kid_id);

-- Tables whose primary key gains kid_id: rebuild.
CREATE TABLE badges_new (
  kid_id    INTEGER NOT NULL DEFAULT 1,
  code      TEXT NOT NULL,
  earned_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, code)
);
INSERT INTO badges_new(kid_id, code, earned_at) SELECT 1, code, earned_at FROM badges;
DROP TABLE badges;
ALTER TABLE badges_new RENAME TO badges;

CREATE TABLE holidays_new (
  kid_id     INTEGER NOT NULL DEFAULT 1,
  day        TEXT NOT NULL,
  note       TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, day)
);
INSERT INTO holidays_new(kid_id, day, note, created_at) SELECT 1, day, note, created_at FROM holidays;
DROP TABLE holidays;
ALTER TABLE holidays_new RENAME TO holidays;

CREATE TABLE rest_cancels_new (
  kid_id     INTEGER NOT NULL DEFAULT 1,
  day        TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, day)
);
INSERT INTO rest_cancels_new(kid_id, day, created_at) SELECT 1, day, created_at FROM rest_cancels;
DROP TABLE rest_cancels;
ALTER TABLE rest_cancels_new RENAME TO rest_cancels;

CREATE TABLE daily_bonus_new (
  kid_id     INTEGER NOT NULL DEFAULT 1,
  day        TEXT NOT NULL,
  runs       INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, day)
);
INSERT INTO daily_bonus_new(kid_id, day, runs, created_at) SELECT 1, day, runs, created_at FROM daily_bonus;
DROP TABLE daily_bonus;
ALTER TABLE daily_bonus_new RENAME TO daily_bonus;

CREATE TABLE week_slots_new (
  kid_id       INTEGER NOT NULL DEFAULT 1,
  week         INTEGER NOT NULL,
  slot         TEXT    NOT NULL,
  day          TEXT    NOT NULL,
  published_at TEXT    NOT NULL,
  PRIMARY KEY (kid_id, week, slot)
);
INSERT INTO week_slots_new(kid_id, week, slot, day, published_at) SELECT 1, week, slot, day, published_at FROM week_slots;
DROP TABLE week_slots;
ALTER TABLE week_slots_new RENAME TO week_slots;

CREATE TABLE guide_status_new (
  kid_id    INTEGER NOT NULL DEFAULT 1,
  week      INTEGER NOT NULL,
  taught_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, week)
);
INSERT INTO guide_status_new(kid_id, week, taught_at) SELECT 1, week, taught_at FROM guide_status;
DROP TABLE guide_status;
ALTER TABLE guide_status_new RENAME TO guide_status;
