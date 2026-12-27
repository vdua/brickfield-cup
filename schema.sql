-- Brickfield Cup — Cloudflare D1 schema
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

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
  slot         TEXT                       -- weekly mission slot this session completes (see week_slots), NULL for extras
);
CREATE INDEX IF NOT EXISTS idx_s_week ON sessions(week, kind);
CREATE INDEX IF NOT EXISTS idx_s_ended ON sessions(ended_at);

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
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_e_created ON events(created_at);

CREATE TABLE IF NOT EXISTS badges (
  code      TEXT PRIMARY KEY,
  earned_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rewards (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT    NOT NULL,
  cost         INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'available',  -- available | requested | approved | archived
  requested_at TEXT,
  approved_at  TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  seen_at    TEXT,
  reaction   TEXT
);

-- Regularity: parent-set holidays (nothing can be played) and the bonus paid on each working day's first finished session.
CREATE TABLE IF NOT EXISTS holidays (
  day        TEXT PRIMARY KEY,                    -- IST day, YYYY-MM-DD
  note       TEXT,
  created_at TEXT NOT NULL
);
-- Weekly rest days the parent cancelled on the day itself (Parent > Overview > Due today): that day is a normal day.
CREATE TABLE IF NOT EXISTS rest_cancels (
  day        TEXT PRIMARY KEY,                    -- IST day, YYYY-MM-DD
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_bonus (
  day        TEXT PRIMARY KEY,
  runs       INTEGER NOT NULL,
  created_at TEXT NOT NULL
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
  week         INTEGER NOT NULL,
  slot         TEXT    NOT NULL,                  -- nets1 | nets2 | nets3 | puzzle | toss | match | over
  day          TEXT    NOT NULL,                  -- IST day, YYYY-MM-DD
  published_at TEXT    NOT NULL,
  PRIMARY KEY (week, slot)
);

-- Parent teaching guides live as markdown in public/guides/; this only records which week's guide has been taught.
CREATE TABLE IF NOT EXISTS guide_status (
  week      INTEGER PRIMARY KEY,
  taught_at TEXT NOT NULL
);

INSERT OR IGNORE INTO settings(key, value) VALUES
  ('player_name', 'Champ'),
  ('team_name', 'Bellandur Brickers'),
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

-- Innings played offline on the phone and synced back (see lib/api/offline-sync.js): one row per client id, so a
-- repeated sync never counts an innings twice.
CREATE TABLE IF NOT EXISTS offline_innings (
  client_id  TEXT PRIMARY KEY,
  session_id INTEGER,
  status     TEXT NOT NULL,   -- pending | saved | practice | rejected
  created_at TEXT NOT NULL
);
