-- Brickfield Cup — Cloudflare D1 schema
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Families (issue #93). A kid belongs to one family; every parent of the family sees every kid in it.
-- Personal data is limited to names (and, with logins, parents' email addresses): no birth dates or photos.
-- Per-kid rows carry kid_id. Its DEFAULT 1 only keeps code from before the multi-family migration working while
-- that migration is rolled out; the app always sets kid_id itself, to the request's kid (ctx.kidId in lib/api/index.js).
CREATE TABLE IF NOT EXISTS families (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL
);
-- Logins (issue #95): a parent signs in with email + password; a kid with their own PIN, only on a device a parent set
-- up (devices). Hashes are pbkdf2$<iterations>$<salt>$<hash> (lib/api/passwords.js); emails are stored lower-cased.
CREATE TABLE IF NOT EXISTS parents (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name  TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  email         TEXT,
  password_hash TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_parents_email ON parents(email);
CREATE TABLE IF NOT EXISTS family_parents (
  family_id  INTEGER NOT NULL,
  parent_id  INTEGER NOT NULL,
  role       TEXT    NOT NULL DEFAULT 'parent',   -- owner | parent
  created_at TEXT    NOT NULL,
  PRIMARY KEY (family_id, parent_id)
);
CREATE INDEX IF NOT EXISTS idx_fp_parent ON family_parents(parent_id);
-- Per-kid settings: the app reads them from here (#94). Kid 1's are also kept in `settings`, so code from before #94
-- still sees current values after a rollback; other kids' settings are only here.
CREATE TABLE IF NOT EXISTS kids (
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
  created_at     TEXT    NOT NULL,
  pin_hash       TEXT
);
CREATE INDEX IF NOT EXISTS idx_kids_family ON kids(family_id);
-- A kid's phone or tablet, set up by a parent who signed in on it. The browser keeps <id>.<token> in the bc_dev
-- cookie; only the token's SHA-256 is stored. A kid PIN works only with a device cookie that is not revoked.
CREATE TABLE IF NOT EXISTS devices (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kid_id       INTEGER NOT NULL,
  token_hash   TEXT    NOT NULL UNIQUE,
  label        TEXT,
  created_by   INTEGER,                           -- the parent who set it up
  created_at   TEXT    NOT NULL,
  last_seen_at TEXT,
  revoked_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_kid ON devices(kid_id);
-- Wrong passwords and PINs, one row each, for throttling per account or device (lib/api/throttle.js). key is
-- parent:<id>, device:<id>, setup, or email:<first 16 hex of SHA-256> for an unknown email (never the email itself).
CREATE TABLE IF NOT EXISTS login_failures (
  key        TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lf_key ON login_failures(key, created_at);

CREATE TABLE IF NOT EXISTS questions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  week       INTEGER NOT NULL DEFAULT 0,          -- 0 = any week
  kind       TEXT    NOT NULL,                    -- practice | before | after | puzzle | diagnostic | mock | worksheet | twin
  topic      TEXT    NOT NULL,
  difficulty INTEGER NOT NULL DEFAULT 2,          -- 1 easy, 2 medium, 3 hard
  prompt     TEXT    NOT NULL,
  answer     TEXT    NOT NULL,                    -- for multiple choice: index of the right option
  options    TEXT,                                -- JSON array for multiple choice, else NULL
  method     TEXT,
  active     INTEGER NOT NULL DEFAULT 1,
  worksheet_id INTEGER,                           -- set when the question belongs to a Sunday worksheet
  twin_of    INTEGER,                             -- kind 'twin': the question it is a twin of (same method, new numbers), served only in Replay
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_q_kind_week ON questions(kind, week, active);
CREATE INDEX IF NOT EXISTS idx_q_worksheet ON questions(worksheet_id);
CREATE INDEX IF NOT EXISTS idx_q_twin ON questions(twin_of);

-- A Sunday worksheet (one per week): a set of questions (ordered by question id) plus an optional printable PDF with an OMR sheet.
CREATE TABLE IF NOT EXISTS worksheets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT    NOT NULL,
  set_date   TEXT    NOT NULL,                    -- IST day the worksheet is for, YYYY-MM-DD
  week       INTEGER NOT NULL DEFAULT 0,
  active     INTEGER NOT NULL DEFAULT 1,
  mode       TEXT    NOT NULL DEFAULT 'screen',   -- screen: played on screen | paper: printed, answers entered in the OMR grid
  time_limit_min INTEGER,                         -- NULL: no clock; otherwise hand in within this many minutes of starting
  runs_table TEXT,                                -- JSON { "1":2, "2":4, "3":6 } runs per correct answer by difficulty; NULL: use the global table
  extra      INTEGER NOT NULL DEFAULT 0,          -- 1: extra practice, played any time on screen or paper; not a Match, counts for nothing
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_w_date ON worksheets(set_date, active);

-- Answers a kid has typed into an unfinished worksheet session (any device can pick it up). Deleted when the worksheet is submitted.
CREATE TABLE IF NOT EXISTS worksheet_drafts (
  session_id INTEGER PRIMARY KEY,
  answers    TEXT    NOT NULL,                    -- JSON { "<question_id>": "<answer or option index>" }
  updated_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS worksheet_files (
  worksheet_id INTEGER PRIMARY KEY,
  pdf_base64   TEXT NOT NULL                      -- kept in D1 (row limit 2 MB), so no R2 bucket is needed
);

CREATE TABLE IF NOT EXISTS sessions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kind         TEXT    NOT NULL,
  week         INTEGER NOT NULL,
  question_ids TEXT    NOT NULL,                  -- JSON array
  started_at   TEXT    NOT NULL,
  ended_at     TEXT,
  score        INTEGER NOT NULL DEFAULT 0,
  total        INTEGER NOT NULL DEFAULT 0,
  runs         INTEGER NOT NULL DEFAULT 0,
  wickets      INTEGER NOT NULL DEFAULT 0,
  duration_s   INTEGER NOT NULL DEFAULT 0,
  away_s       INTEGER NOT NULL DEFAULT 0,        -- seconds the tab was hidden during the session
  away_count   INTEGER NOT NULL DEFAULT 0,
  source       TEXT    NOT NULL DEFAULT 'app',    -- app | paper (answers entered from an OMR sheet) | offline (played on the phone offline, synced later)
  worksheet_id INTEGER,
  late         INTEGER NOT NULL DEFAULT 0, -- worksheet handed in after its time limit: no runs, no badges, not a streak day
  extra        INTEGER NOT NULL DEFAULT 0, -- 1: an extra worksheet sitting; left out of runs, wickets, streak, byes and badges
  slot         TEXT,                      -- weekly mission slot this session completes (see week_slots), NULL for extras
  kid_id       INTEGER NOT NULL DEFAULT 1 -- the kid who played it (see kids)
);
CREATE INDEX IF NOT EXISTS idx_s_week ON sessions(week, kind);
CREATE INDEX IF NOT EXISTS idx_s_ended ON sessions(ended_at);
CREATE INDEX IF NOT EXISTS idx_s_kid_week ON sessions(kid_id, week, kind);
CREATE INDEX IF NOT EXISTS idx_s_kid_ended ON sessions(kid_id, ended_at);

CREATE TABLE IF NOT EXISTS attempts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  INTEGER NOT NULL,
  question_id INTEGER NOT NULL,
  given       TEXT,
  correct     INTEGER NOT NULL,
  time_ms     INTEGER NOT NULL DEFAULT 0,
  runs        INTEGER NOT NULL DEFAULT 0,
  mistake     TEXT,                               -- careless | method | misread | guess
  skipped     INTEGER NOT NULL DEFAULT 0,         -- 1 = left blank or never reached
  created_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_a_session ON attempts(session_id);
CREATE INDEX IF NOT EXISTS idx_a_question ON attempts(question_id, correct);

CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  type       TEXT NOT NULL,
  detail     TEXT,
  session_id INTEGER,
  created_at TEXT NOT NULL,
  kid_id     INTEGER DEFAULT 1                    -- every event has a kid since #95 (older rows could be NULL)
);
CREATE INDEX IF NOT EXISTS idx_e_created ON events(created_at);
CREATE INDEX IF NOT EXISTS idx_e_kid ON events(kid_id, created_at);

CREATE TABLE IF NOT EXISTS badges (
  kid_id    INTEGER NOT NULL DEFAULT 1,
  code      TEXT NOT NULL,
  earned_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, code)
);

CREATE TABLE IF NOT EXISTS rewards (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT    NOT NULL,
  cost         INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'available',  -- available | requested | approved | archived
  requested_at TEXT,
  approved_at  TEXT,
  kid_id       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_rw_kid ON rewards(kid_id);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  seen_at    TEXT,
  reaction   TEXT,
  kid_id     INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_m_kid ON messages(kid_id);

-- Regularity: parent-set holidays (nothing can be played) and the bonus paid on each working day's first finished session.
-- Holidays are per kid: parents set them and they can differ between their own kids.
CREATE TABLE IF NOT EXISTS holidays (
  kid_id     INTEGER NOT NULL DEFAULT 1,
  day        TEXT NOT NULL,                       -- IST day, YYYY-MM-DD
  note       TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, day)
);
-- Weekly rest days the parent cancelled on the day itself (Parent > Overview > Due today): that day is a normal day.
CREATE TABLE IF NOT EXISTS rest_cancels (
  kid_id     INTEGER NOT NULL DEFAULT 1,
  day        TEXT NOT NULL,                       -- IST day, YYYY-MM-DD
  created_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, day)
);
CREATE TABLE IF NOT EXISTS daily_bonus (
  kid_id     INTEGER NOT NULL DEFAULT 1,
  day        TEXT NOT NULL,
  runs       INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, day)
);
-- Every all out (10 wickets) costs runs. One row per session that completed one or more; totals subtract the sum.
CREATE TABLE IF NOT EXISTS all_outs (
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id),
  outs       INTEGER NOT NULL,
  runs       INTEGER NOT NULL,                    -- penalty, stored as a positive number
  created_at TEXT NOT NULL
);

-- The parent publishes a week once; each mission slot then opens on its day (past slots stay playable, future ones never are).
CREATE TABLE IF NOT EXISTS week_slots (
  kid_id       INTEGER NOT NULL DEFAULT 1,
  week         INTEGER NOT NULL,
  slot         TEXT    NOT NULL,                  -- nets1 | nets2 | nets3 | puzzle | toss | match | over
  day          TEXT    NOT NULL,                  -- IST day, YYYY-MM-DD
  published_at TEXT    NOT NULL,
  PRIMARY KEY (kid_id, week, slot)
);

-- Parent teaching guides live as markdown in public/guides/; this only records which week's guide has been taught.
CREATE TABLE IF NOT EXISTS guide_status (
  kid_id    INTEGER NOT NULL DEFAULT 1,
  week      INTEGER NOT NULL,
  taught_at TEXT NOT NULL,
  PRIMARY KEY (kid_id, week)
);

INSERT OR IGNORE INTO settings(key, value) VALUES
  ('player_name', 'Champ'),
  ('team_name', 'Brickfield XI'),
  ('start_date', '2026-11-23'),
  ('week_override', '0'),
  ('daily_goal_min', '30'),
  ('rest_days', '5'),                            -- weekdays with no play, comma list, 0 = Sunday ... 5 = Friday; empty = none
  ('show_solutions', '0');                       -- 1 = the kid sees worked methods and the answers to his misses; 0 or no row = hidden

INSERT INTO rewards(title, cost)
  SELECT 'Extra 30 min cricket on Sunday', 300 WHERE NOT EXISTS (SELECT 1 FROM rewards);
INSERT INTO rewards(title, cost)
  SELECT 'Pick the weekend dinner', 500 WHERE (SELECT COUNT(*) FROM rewards) = 1;
INSERT INTO rewards(title, cost)
  SELECT 'New brick set', 1500 WHERE (SELECT COUNT(*) FROM rewards) = 2;

-- Family 1, parent 1 and kid 1 (the kid's settings copied from the rows above).
INSERT OR IGNORE INTO families(id, name, created_at) VALUES (1, 'Family 1', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
INSERT OR IGNORE INTO parents(id, display_name, created_at) VALUES (1, 'Parent', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
INSERT OR IGNORE INTO family_parents(family_id, parent_id, role, created_at) VALUES (1, 1, 'owner', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
INSERT OR IGNORE INTO kids(id, family_id, display_name, team_name, start_date, week_override, daily_goal_min, rest_days, show_solutions, created_at)
SELECT 1, 1,
  COALESCE((SELECT value FROM settings WHERE key = 'player_name'), 'Champ'),
  COALESCE((SELECT value FROM settings WHERE key = 'team_name'), ''),
  COALESCE((SELECT value FROM settings WHERE key = 'start_date'), '2026-11-23'),
  COALESCE((SELECT value FROM settings WHERE key = 'week_override'), 0),
  COALESCE((SELECT value FROM settings WHERE key = 'daily_goal_min'), 30),
  COALESCE((SELECT value FROM settings WHERE key = 'rest_days'), ''),
  COALESCE((SELECT value FROM settings WHERE key = 'show_solutions'), 0),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

-- Innings played offline on the phone and synced back (see lib/api/offline-sync.js): one row per client id, so a
-- repeated sync never counts an innings twice.
CREATE TABLE IF NOT EXISTS offline_innings (
  client_id  TEXT PRIMARY KEY,
  session_id INTEGER,
  status     TEXT NOT NULL,   -- pending | saved | practice | rejected
  created_at TEXT NOT NULL,
  kid_id     INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_oi_kid ON offline_innings(kid_id);
