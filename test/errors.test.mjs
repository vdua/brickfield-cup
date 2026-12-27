// Error notebook: one entry per question family, with when each try happened, fixed by Replay's rule.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';

const env = makeEnv(':memory:');
const sql = env.DB.db;
const cookie = { parent: '' };
async function call(who, method, path) {
	const r = await handle(new Request(`http://localhost${path}`, { method, headers: { cookie: cookie[who] || '' } }), env);
	const sc = r.headers.get('set-cookie');
	if (sc && who) [cookie[who]] = sc.split(';');
	return { status: r.status, data: await r.json() };
}
{
	const r = await handle(new Request('http://localhost/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'parent', pin: '9999' }) }), env);
	[cookie.parent] = r.headers.get('set-cookie').split(';');
}
assert.deepEqual((await call('parent', 'GET', '/api/parent/errors')).data, [], 'a fresh database has no mistakes');
assert.equal((await call('kid', 'GET', '/api/parent/errors')).status, 401);

const addQ = (prompt, twinOf = null, options = null, answer = '1') => Number(sql.prepare("INSERT INTO questions(week, kind, topic, difficulty, prompt, answer, options, twin_of) VALUES (9, ?, 'Test', 2, ?, ?, ?, ?)")
	.run(twinOf ? 'twin' : 'practice', prompt, answer, options, twinOf).lastInsertRowid);
let day = 0;
const answer = (kind, qid, given, correct, mistake = null) => {
	day += 1;
	const at = `2026-12-${String(day).padStart(2, '0')}T12:30:00.000Z`;
	const s = Number(sql.prepare("INSERT INTO sessions(kind, week, question_ids, started_at) VALUES (?, 3, '[]', ?)").run(kind, at).lastInsertRowid);
	sql.prepare('INSERT INTO attempts(session_id, question_id, given, correct, mistake, time_ms, created_at) VALUES (?, ?, ?, ?, ?, 4000, ?)').run(s, qid, given, correct ? 1 : 0, mistake, at);
	return { at, s };
};
const errs = async () => (await call('parent', 'GET', '/api/parent/errors')).data;

// missed twice, then right again: one entry, both misses dated, fixed on the right answer's date
const solo = addQ('solo');
const m1 = answer('practice', solo, '5', false, 'careless');
const m2 = answer('revision', solo, '6', false, 'method');
const fx = answer('revision', solo, '1', true);
let e = (await errs()).find((x) => x.qid === solo);
assert.equal(e.misses, 2);
assert.deepEqual([e.first_missed_at, e.last_missed_at], [m1.at, m2.at]);
assert.deepEqual(e.mistakes.sort(), ['careless', 'method']);
assert.deepEqual([e.given, e.mistake], ['6', 'method'], 'the latest miss is shown');
assert.deepEqual([e.fixed, e.fixed_at, e.fixed_with], [true, fx.at, null]);
assert.deepEqual(e.tries.map((t) => [t.at, t.correct, t.kind, t.session_id]), [[m1.at, false, 'practice', m1.s], [m2.at, false, 'revision', m2.s], [fx.at, true, 'revision', fx.s]]);
assert.equal((await errs()).filter((x) => x.qid === solo).length, 1, 'repeated misses on one question are one entry');

// a twin fixes the original; the original right again does not; the entry shows the version last missed
const orig = addQ('orig');
const tw = addQ('orig twin', orig);
answer('practice', orig, '2', false);
answer('practice', orig, '1', true);
e = (await errs()).find((x) => x.qid === orig);
assert.equal(e.fixed, false, 'right on the same version again does not fix it while a twin exists');
const tfix = answer('revision', tw, '1', true);
e = (await errs()).find((x) => x.qid === orig);
assert.deepEqual([e.fixed, e.fixed_at, e.fixed_with], [true, tfix.at, 'twin']);
assert.equal(e.tries.at(-1).twin, true);
answer('revision', tw, '3', false, 'guess');
e = (await errs()).find((x) => x.prompt === 'orig twin');
assert.ok(e && !e.fixed && e.misses === 2, 'a later miss on the twin reopens the family, shown as the twin');
assert.equal((await errs()).filter((x) => x.qid === orig).length, 0, 'still one entry for the family');
const ofix = answer('practice', orig, '1', true);
e = (await errs()).find((x) => x.prompt === 'orig twin');
assert.deepEqual([e.fixed, e.fixed_at, e.fixed_with], [true, ofix.at, 'original'], 'the original fixes a missed twin');

// multiple choice shows the option text; newest miss comes first; a blank is a blank
const mc = addQ('pick one', null, JSON.stringify(['seven', 'eight']), '1');
answer('practice', mc, '0', false);
const list = await errs();
assert.equal(list[0].qid, mc, 'newest miss first');
assert.deepEqual([list[0].given, list[0].answer], ['seven', 'eight']);
day += 1;
const s = Number(sql.prepare("INSERT INTO sessions(kind, week, question_ids, started_at, source) VALUES ('worksheet', 3, '[]', ?, 'paper')").run(`2026-12-${day}T10:00:00Z`).lastInsertRowid);
const blank = addQ('blank one');
sql.prepare('INSERT INTO attempts(session_id, question_id, given, correct, skipped, created_at) VALUES (?, ?, NULL, 0, 1, ?)').run(s, blank, `2026-12-${day}T10:00:00Z`);
e = (await errs()).find((x) => x.qid === blank);
assert.deepEqual([e.given, e.skipped, e.tries[0].source, e.mistakes], [null, true, 'paper', ['untagged']]);

console.log('error notebook tests passed');
