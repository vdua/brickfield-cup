-- Undo migrations/2027-01-multi-family.sql. Run only after the code is back to the version before #93 (that code
-- does not read kid_id or the new tables). Keeps kid 1's rows; rows of any other kid are dropped.
--   npx wrangler d1 execute brickfield-db --remote --file=migrations/2027-01-multi-family-revert.sql
-- Settings stay in `settings` throughout, so nothing needs copying back from kids.

CREATE TABLE badges_old (code TEXT PRIMARY KEY, earned_at TEXT NOT NULL);
INSERT INTO badges_old(code, earned_at) SELECT code, earned_at FROM badges WHERE kid_id = 1;
DROP TABLE badges;
ALTER TABLE badges_old RENAME TO badges;

CREATE TABLE holidays_old (day TEXT PRIMARY KEY, note TEXT, created_at TEXT NOT NULL);
INSERT INTO holidays_old(day, note, created_at) SELECT day, note, created_at FROM holidays WHERE kid_id = 1;
DROP TABLE holidays;
ALTER TABLE holidays_old RENAME TO holidays;

CREATE TABLE rest_cancels_old (day TEXT PRIMARY KEY, created_at TEXT NOT NULL);
INSERT INTO rest_cancels_old(day, created_at) SELECT day, created_at FROM rest_cancels WHERE kid_id = 1;
DROP TABLE rest_cancels;
ALTER TABLE rest_cancels_old RENAME TO rest_cancels;

CREATE TABLE daily_bonus_old (day TEXT PRIMARY KEY, runs INTEGER NOT NULL, created_at TEXT NOT NULL);
INSERT INTO daily_bonus_old(day, runs, created_at) SELECT day, runs, created_at FROM daily_bonus WHERE kid_id = 1;
DROP TABLE daily_bonus;
ALTER TABLE daily_bonus_old RENAME TO daily_bonus;

CREATE TABLE week_slots_old (week INTEGER NOT NULL, slot TEXT NOT NULL, day TEXT NOT NULL, published_at TEXT NOT NULL, PRIMARY KEY (week, slot));
INSERT INTO week_slots_old(week, slot, day, published_at) SELECT week, slot, day, published_at FROM week_slots WHERE kid_id = 1;
DROP TABLE week_slots;
ALTER TABLE week_slots_old RENAME TO week_slots;

CREATE TABLE guide_status_old (week INTEGER PRIMARY KEY, taught_at TEXT NOT NULL);
INSERT INTO guide_status_old(week, taught_at) SELECT week, taught_at FROM guide_status WHERE kid_id = 1;
DROP TABLE guide_status;
ALTER TABLE guide_status_old RENAME TO guide_status;

DELETE FROM sessions WHERE kid_id <> 1;
DROP INDEX idx_s_kid_week;
DROP INDEX idx_s_kid_ended;
ALTER TABLE sessions DROP COLUMN kid_id;
DROP INDEX idx_e_kid;
ALTER TABLE events DROP COLUMN kid_id;
DELETE FROM rewards WHERE kid_id <> 1;
DROP INDEX idx_rw_kid;
ALTER TABLE rewards DROP COLUMN kid_id;
DELETE FROM messages WHERE kid_id <> 1;
DROP INDEX idx_m_kid;
ALTER TABLE messages DROP COLUMN kid_id;
DELETE FROM offline_innings WHERE kid_id <> 1;
DROP INDEX idx_oi_kid;
ALTER TABLE offline_innings DROP COLUMN kid_id;

DROP TABLE kids;
DROP TABLE family_parents;
DROP TABLE parents;
DROP TABLE families;
