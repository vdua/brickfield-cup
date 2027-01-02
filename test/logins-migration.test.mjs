// The logins migration (issue #95): node test/logins-migration.test.mjs
// 1. On a database after the multi-family migration it keeps every row, tags the old site-wide login events as kid 1's,
//    and leaves parent 1 and kid 1 with no login (the one-time setup fills them in).
// 2. The code deployed before it keeps working: its writes (shared-PIN login events, settings, play) still succeed.
// 3. The revert brings back the multi-family schema with the same rows.
// (fresh schema.sql == old schema + both migrations is checked in multi-family.test.mjs)
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const OLD = read('test/fixtures/schema-before-multi-family.sql');
const MULTI = read('migrations/2027-01-multi-family.sql');
const LOGINS = read('migrations/2027-01-logins.sql');
const REVERT = read('migrations/2027-01-logins-revert.sql');
const T = '2026-12-20T10:00:00.000Z';

function multiDb() {
	const db = new DatabaseSync(':memory:');
	db.exec(OLD);
	db.exec(`INSERT INTO sessions(kind, week, question_ids, started_at, ended_at, score, total) VALUES ('practice', 1, '[1]', '${T}', '${T}', 1, 1);
		INSERT INTO events(type, detail, session_id, created_at) VALUES ('login', 'kid', NULL, '${T}'), ('login_fail', 'parent', NULL, '${T}'), ('session_start', 'practice', 1, '${T}');`);
	db.exec(MULTI);
	return db;
}
const tables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
const shape = (db) => Object.fromEntries(tables(db).map((t) => [t, {
	cols: db.prepare(`PRAGMA table_info(${t})`).all().map((c) => `${c.name} ${c.type} ${c.notnull} ${c.dflt_value} ${c.pk}`),
	idx: db.prepare(`PRAGMA index_list(${t})`).all().map((i) => `${i.name} ${i.unique}`).sort(),
}]));
const dump = (db) => Object.fromEntries(tables(db).map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all().map((r) => ({ ...r }))]));

// 1. migrate
const db = multiDb();
const rowsBefore = dump(db);
db.exec(LOGINS);
const rowsAfter = dump(db);
for (const t of Object.keys(rowsBefore)) assert.equal(rowsAfter[t].length, rowsBefore[t].length, `${t} keeps its rows`);
assert.deepEqual(rowsAfter.events.map((e) => [e.type, e.kid_id]), [['login', 1], ['login_fail', 1], ['session_start', 1]], 'old login events are kid 1\'s');
assert.deepEqual({ ...db.prepare('SELECT email, password_hash FROM parents WHERE id=1').get() }, { email: null, password_hash: null });
assert.equal(db.prepare('SELECT pin_hash FROM kids WHERE id=1').get().pin_hash, null);
assert.deepEqual([rowsAfter.devices.length, rowsAfter.login_failures.length], [0, 0]);
db.exec(`UPDATE parents SET email='a@example.com' WHERE id=1; INSERT INTO parents(display_name, created_at, email) VALUES ('Two', '${T}', 'b@example.com');`);
assert.throws(() => db.exec(`INSERT INTO parents(display_name, created_at, email) VALUES ('Dup', '${T}', 'a@example.com')`), /UNIQUE/, 'one account per email');
db.exec(`INSERT INTO parents(display_name, created_at) VALUES ('No login', '${T}'), ('No login either', '${T}')`); // NULL emails don't clash

// 2. the old code's statements still run (routes-kid.js and settings.js from before #95)
db.exec(`INSERT INTO events(type, detail, created_at, kid_id) VALUES ('login', 'kid', '${T}', NULL);
	INSERT INTO settings(key, value) VALUES ('player_name', 'Ace') ON CONFLICT(key) DO UPDATE SET value=excluded.value;
	UPDATE kids SET display_name='Ace' WHERE id=1;
	INSERT INTO sessions(kind, week, question_ids, started_at, total, kid_id) VALUES ('practice', 1, '[]', '${T}', 0, 1);`);
assert.equal(db.prepare("SELECT COUNT(*) n FROM events WHERE type='login_fail' AND created_at > ?").get('2026-01-01').n, 1);
assert.equal(db.prepare('SELECT COUNT(*) n FROM events WHERE kid_id=1 OR kid_id IS NULL').get().n, 4);

// 3. revert
const r = multiDb();
const multiShape = shape(r);
const multiRows = dump(r);
r.exec(LOGINS);
r.exec(REVERT);
assert.deepEqual(shape(r), multiShape, 'revert restores the multi-family schema');
const back = dump(r);
for (const t of Object.keys(multiRows)) {
	if (t !== 'events') assert.deepEqual(back[t], multiRows[t], `${t} rows after revert`);
}
assert.equal(back.events.length, multiRows.events.length);
console.log('logins migration tests passed');
