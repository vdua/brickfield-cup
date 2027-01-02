// Multi-family data model (issue #93): node test/multi-family.test.mjs
// 1. An old database with some play, migrated, keeps every row and setting as kid 1 of family 1.
// 2. A fresh schema.sql and an old database plus the migration have the same tables, columns and indexes.
// 3. The revert script brings the old tables back with the same rows.
// 4. Every write through the API sets kid_id, and a settings save reaches the kid's row.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const OLD = read('test/fixtures/schema-before-multi-family.sql');
const MIGRATE = read('migrations/2027-01-multi-family.sql');
const REVERT = read('migrations/2027-01-multi-family-revert.sql');
const T = '2026-12-20T10:00:00.000Z';

// an old (single kid) database with a bit of everything
function oldDb() {
	const db = new DatabaseSync(':memory:');
	db.exec(OLD);
	db.exec(`
		UPDATE settings SET value='Ace' WHERE key='player_name';
		UPDATE settings SET value='My Team' WHERE key='team_name';
		UPDATE settings SET value='3' WHERE key='week_override';
		UPDATE settings SET value='45' WHERE key='daily_goal_min';
		UPDATE settings SET value='0,5' WHERE key='rest_days';
		UPDATE settings SET value='1' WHERE key='show_solutions';
		INSERT INTO sessions(kind, week, question_ids, started_at, ended_at, score, total, slot) VALUES ('practice', 1, '[1,2]', '${T}', '${T}', 2, 2, 'nets1'), ('revision', 1, '[3]', '${T}', NULL, 0, 1, NULL);
		INSERT INTO attempts(session_id, question_id, given, correct, created_at) VALUES (1, 1, '4', 1, '${T}'), (1, 2, '5', 1, '${T}');
		INSERT INTO events(type, detail, session_id, created_at) VALUES ('login', 'kid', NULL, '${T}'), ('login_fail', 'parent', NULL, '${T}'), ('session_start', 'practice', 1, '${T}');
		INSERT INTO badges(code, earned_at) VALUES ('first', '${T}'), ('perfect', '${T}');
		INSERT INTO messages(body, created_at) VALUES ('Well played', '${T}');
		INSERT INTO holidays(day, note, created_at) VALUES ('2026-12-25', 'Christmas', '${T}');
		INSERT INTO rest_cancels(day, created_at) VALUES ('2026-12-18', '${T}');
		INSERT INTO daily_bonus(day, runs, created_at) VALUES ('2026-12-20', 4, '${T}');
		INSERT INTO week_slots(week, slot, day, published_at) VALUES (1, 'nets1', '2026-12-20', '${T}'), (1, 'match', '2026-12-26', '${T}');
		INSERT INTO guide_status(week, taught_at) VALUES (1, '${T}');
		INSERT INTO offline_innings(client_id, session_id, status, created_at) VALUES ('c1', 1, 'saved', '${T}');
		INSERT INTO all_outs(session_id, outs, runs, created_at) VALUES (1, 1, 10, '${T}');
		INSERT INTO worksheet_drafts(session_id, answers, updated_at) VALUES (2, '{}', '${T}');
	`);
	return db;
}

const KID_TABLES = ['sessions', 'events', 'badges', 'rewards', 'messages', 'holidays', 'rest_cancels', 'daily_bonus', 'week_slots', 'guide_status', 'offline_innings'];
const OTHER = ['settings', 'questions', 'worksheets', 'worksheet_files', 'worksheet_drafts', 'attempts', 'all_outs'];
const count = (db, t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
const rowsOf = (db, t, cols) => db.prepare(`SELECT ${cols} FROM ${t} ORDER BY ${cols}`).all().map((r) => ({ ...r }));
const colsOf = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().filter((c) => c.name !== 'kid_id').map((c) => c.name)
	.join(', ');

// 1. migrate an old database: every row kept, every per-kid row is kid 1
const db = oldDb();
const before = Object.fromEntries([...KID_TABLES, ...OTHER].map((t) => [t, count(db, t)]));
const beforeRows = Object.fromEntries(KID_TABLES.map((t) => [t, rowsOf(db, t, colsOf(db, t))]));
db.exec(MIGRATE);
for (const t of [...KID_TABLES, ...OTHER]) assert.equal(count(db, t), before[t], `${t} keeps its rows`);
for (const t of KID_TABLES) {
	assert.deepEqual(rowsOf(db, t, colsOf(db, t)), beforeRows[t], `${t} keeps every value`);
	const bad = t === 'events'
		? db.prepare("SELECT COUNT(*) n FROM events WHERE (type IN ('login','login_fail') AND kid_id IS NOT NULL) OR (type NOT IN ('login','login_fail') AND kid_id IS NOT 1)").get().n
		: db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE kid_id IS NOT 1`).get().n;
	assert.equal(bad, 0, `${t}: kid 1 (logins have no kid)`);
}
assert.deepEqual({ ...db.prepare('SELECT id, name FROM families').get() }, { id: 1, name: 'Family 1' });
assert.deepEqual({ ...db.prepare('SELECT family_id, parent_id, role FROM family_parents').get() }, { family_id: 1, parent_id: 1, role: 'owner' });
assert.equal(count(db, 'parents'), 1);
assert.deepEqual(
	{ ...db.prepare('SELECT id, family_id, display_name, team_name, start_date, week_override, daily_goal_min, rest_days, show_solutions, archived FROM kids').get() },
	{ id: 1, family_id: 1, display_name: 'Ace', team_name: 'My Team', start_date: '2026-11-23', week_override: 3, daily_goal_min: 45, rest_days: '0,5', show_solutions: 1, archived: 0 },
);
assert.equal(db.prepare("SELECT value FROM settings WHERE key='player_name'").get().value, 'Ace', 'settings stay until reads move to kids (#94)');

// code from before the migration keeps working while the PR waits to merge (kid_id defaults to 1)
db.exec(`INSERT OR IGNORE INTO badges(code, earned_at) VALUES ('streak3', '${T}');
	INSERT INTO daily_bonus(day, runs, created_at) VALUES ('2026-12-21', 2, '${T}');
	INSERT INTO sessions(kind, week, question_ids, started_at, total) VALUES ('practice', 1, '[]', '${T}', 0);`);
assert.equal(db.prepare("SELECT kid_id FROM badges WHERE code='streak3'").get().kid_id, 1);
assert.equal(db.prepare('SELECT kid_id FROM sessions ORDER BY id DESC').get().kid_id, 1);

// the same badge or day can now exist once per kid
db.exec(`INSERT INTO kids(id, family_id, display_name, start_date, created_at) VALUES (2, 1, 'Second', '2027-01-04', '${T}');
	INSERT INTO badges(kid_id, code, earned_at) VALUES (2, 'first', '${T}');
	INSERT INTO holidays(kid_id, day, created_at) VALUES (2, '2026-12-25', '${T}');
	INSERT INTO week_slots(kid_id, week, slot, day, published_at) VALUES (2, 1, 'nets1', '2027-01-05', '${T}');`);
assert.throws(() => db.exec(`INSERT INTO badges(kid_id, code, earned_at) VALUES (2, 'first', '${T}')`), /UNIQUE/);

// 2. fresh schema.sql == old database + migration
const shape = (d) => {
	const tables = d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
	return Object.fromEntries(tables.map((t) => [t, {
		cols: d.prepare(`PRAGMA table_info(${t})`).all().map((c) => `${c.name} ${c.type} ${c.notnull} ${c.dflt_value} ${c.pk}`),
		idx: d.prepare(`PRAGMA index_list(${t})`).all().filter((i) => i.origin === 'c')
			.map((i) => `${i.name}(${d.prepare(`PRAGMA index_info(${i.name})`).all().map((c) => c.name).join(',')})`)
			.sort(),
	}]));
};
const fresh = new DatabaseSync(':memory:');
fresh.exec(read('schema.sql'));
const migrated = oldDb();
migrated.exec(MIGRATE);
assert.deepEqual(shape(migrated), shape(fresh), 'fresh schema and migrated database match');
assert.equal(fresh.prepare('SELECT COUNT(*) n FROM kids WHERE id=1 AND family_id=1').get().n, 1, 'a fresh database has kid 1');

// 3. revert: back to the old tables with the same rows
const reverted = oldDb();
const oldShape = shape(reverted);
const oldRows = Object.fromEntries(KID_TABLES.map((t) => [t, rowsOf(reverted, t, colsOf(reverted, t))]));
reverted.exec(MIGRATE);
reverted.exec(REVERT);
assert.deepEqual(shape(reverted), oldShape, 'revert restores the old schema');
for (const t of KID_TABLES) assert.deepEqual(rowsOf(reverted, t, colsOf(reverted, t)), oldRows[t], `${t} rows after revert`);

// 4. writes through the API set kid_id
const env = makeEnv(':memory:');
const cookie = { kid: '', parent: '' };
async function call(who, method, path, body) {
	const r = await handle(new Request(`http://localhost${path}`, {
		method, headers: { 'content-type': 'application/json', cookie: cookie[who] || '' }, body: body ? JSON.stringify(body) : undefined,
	}), env);
	const sc = r.headers.get('set-cookie');
	if (sc && who) [cookie[who]] = sc.split(';');
	return { status: r.status, data: await r.json() };
}
await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' });
await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' });
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const D = env.DB.db;
await call('parent', 'POST', '/api/parent/settings', { rest_days: '', player_name: 'Bat', daily_goal_min: '20', show_solutions: '1' });
assert.deepEqual({ ...D.prepare('SELECT display_name, daily_goal_min, rest_days, show_solutions FROM kids WHERE id=1').get() }, { display_name: 'Bat', daily_goal_min: 20, rest_days: '', show_solutions: 1 });
assert.equal((await call('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets1: today } })).status, 200);
assert.equal((await call('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets1: today } })).status, 200, 'republishing still updates (new conflict key)');
const st = (await call('kid', 'POST', '/api/session/start', { kind: 'practice', week: 1, slot: 'nets1' })).data;
for (const q of st.questions) await call('kid', 'POST', `/api/session/${st.session.id}/answer`, { question_id: q.id, given: q.options ? '0' : '1', time_ms: 9000 });
assert.equal((await call('kid', 'POST', `/api/session/${st.session.id}/finish`, {})).status, 200);
await call('kid', 'POST', '/api/event', { type: 'app_open' });
assert.equal((await call('parent', 'POST', '/api/parent/holidays', { day: '2027-03-01', note: 'Trip' })).status, 200);
assert.equal((await call('parent', 'POST', '/api/parent/holidays', { day: '2027-03-01', note: 'Trip 2' })).status, 200);
assert.equal((await call('parent', 'POST', '/api/parent/guides/1/taught', {})).status, 200);
assert.equal((await call('parent', 'POST', '/api/parent/guides/1/taught', {})).status, 200);
assert.equal((await call('parent', 'POST', '/api/parent/messages', { body: 'Nice one' })).status, 200);
assert.equal((await call('parent', 'POST', '/api/parent/rewards', { title: 'Ice cream', cost: 50 })).status, 200);
for (const t of KID_TABLES) {
	const where = t === 'events' ? "type NOT IN ('login','login_fail')" : '1';
	assert.equal(D.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${where} AND kid_id IS NOT 1`).get().n, 0, `${t} written as kid 1`);
}
assert.equal(D.prepare("SELECT COUNT(*) n FROM events WHERE type IN ('login','login_fail') AND kid_id IS NOT NULL").get().n, 0, 'logins have no kid');
assert.ok(D.prepare('SELECT COUNT(*) n FROM sessions').get().n >= 1);
assert.ok(D.prepare('SELECT COUNT(*) n FROM badges').get().n >= 1, 'a finished innings earned a badge');
assert.equal(D.prepare("SELECT note FROM holidays WHERE day='2027-03-01'").get().note, 'Trip 2');
console.log('multi-family tests passed');
