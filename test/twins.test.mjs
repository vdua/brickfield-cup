// Twin questions: Replay serves a twin of a missed question, and only a right answer on another version fixes it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';
import { pick } from '../lib/api/pick.js';
import { replayMistakes } from '../lib/api/twins.js';
import { isCorrect } from '../lib/api/answers.js';

const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url), 'utf8'));
const env = makeEnv(':memory:');
const sql = env.DB.db;
const cookie = { parent: '' };
async function call(who, method, path, body) {
	const r = await handle(new Request(`http://localhost${path}`, {
		method, headers: { 'content-type': 'application/json', cookie: cookie[who] || '' }, body: body ? JSON.stringify(body) : undefined,
	}), env);
	const sc = r.headers.get('set-cookie');
	if (sc && who) [cookie[who]] = sc.split(';');
	return { status: r.status, data: await r.json() };
}
await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' });

// the seed's starter twins are linked to the right originals and never served outside Replay
const seeded = sql.prepare("SELECT t.prompt tp, t.answer, o.kind ok, o.prompt op FROM questions t JOIN questions o ON o.id=t.twin_of WHERE t.kind='twin'").all();
assert.equal(seeded.length, bank.filter((q) => q.k === 'twin').length);
assert.ok(seeded.every((r) => r.ok === 'practice' || r.ok === 'puzzle'), 'diagnostic copies share prompts: twins must link to the practice/puzzle question');
assert.equal(sql.prepare("SELECT COUNT(*) n FROM questions WHERE kind='twin' AND twin_of IS NULL").get().n, 0);
for (let i = 0; i < 20; i++) {
	for (const k of ['practice', 'puzzle']) assert.ok((await pick(env.DB, 1, k, 2)).every((q) => q.kind !== 'twin'));
}
assert.ok(isCorrect({ answer: '47/12', options: null }, '3 11/12'), 'mixed numbers are accepted for the fraction twin');

// own questions so the starter twins don't get in the way
const addQ = (kind, prompt, twinOf = null) => Number(sql.prepare("INSERT INTO questions(week, kind, topic, difficulty, prompt, answer, twin_of) VALUES (9, ?, 'Test', 2, ?, '1', ?)").run(kind, prompt, twinOf).lastInsertRowid);
let clock = 0;
const answer = (kind, qid, correct) => {
	const s = Number(sql.prepare("INSERT INTO sessions(kind, week, question_ids, started_at) VALUES (?, 9, '[]', '2026-12-01T00:00:00Z')").run(kind).lastInsertRowid);
	clock += 1;
	sql.prepare('INSERT INTO attempts(session_id, question_id, given, correct, created_at) VALUES (?, ?, ?, ?, ?)').run(s, qid, correct ? '1' : '2', correct ? 1 : 0, `2026-12-01T00:00:${String(clock).padStart(2, '0')}Z`);
};
const due = async () => (await replayMistakes(env.DB, 1, 50)).map((q) => q.id);

// a question with no twin works as before: served itself, fixed by getting it right
const solo = addQ('practice', 'solo');
answer('practice', solo, false);
assert.deepEqual(await due(), [solo]);
answer('revision', solo, true);
assert.deepEqual(await due(), []);

// with twins: the twin is served, not the original; getting the original right again doesn't fix it; the twin does
const orig = addQ('practice', 'orig');
const t1 = addQ('twin', 'twin 1', orig);
const t2 = addQ('twin', 'twin 2', orig);
answer('practice', orig, false);
let d = await due();
assert.equal(d.length, 1);
assert.ok([t1, t2].includes(d[0]), 'a twin he has never seen is served');
answer('practice', orig, true);
assert.equal((await due()).length, 1, 'the original right again (answer seen) does not fix the family');
answer('revision', t1, true);
assert.deepEqual(await due(), [], 'a right twin fixes it');

// a wrong twin in Replay: next time a version he hasn't seen the answer to (never seen first, then the original)
answer('practice', orig, false);
assert.deepEqual(await due(), [t2], 'the twin never seen comes before the one already answered');
answer('revision', t2, false);
d = await due();
assert.equal(d.length, 1);
assert.equal(d[0], t1, 'both other versions had their answer shown, so the one seen longest ago');
answer('revision', t1, true);
assert.deepEqual(await due(), []);

// a fresh family: the original missed in Nets (answer never shown) beats a twin he was shown in Replay
const o2 = addQ('practice', 'o2');
const o2t = addQ('twin', 'o2 twin', o2);
const o2u = addQ('twin', 'o2 twin b', o2);
answer('practice', o2, false);
answer('revision', o2t, false);
answer('revision', o2u, false);
assert.deepEqual(await due(), [o2], 'last miss was twin b; the original was never shown, twin a was');
answer('revision', o2, true);
assert.deepEqual(await due(), []);

// an inactive original with an active twin still gets the twin; kid state counts one per family
const gone = addQ('practice', 'gone');
const goneTwin = addQ('twin', 'gone twin', gone);
answer('practice', gone, false);
sql.prepare('UPDATE questions SET active=0 WHERE id=?').run(gone);
assert.deepEqual(await due(), [goneTwin]);
assert.deepEqual((await pick(env.DB, 1, 'revision', 1)).map((q) => q.id).slice(0, 1), [goneTwin], 'Replay picks through the same rule (spaced reviews may follow)');
answer('revision', goneTwin, true);

// parent route: add a twin by id or by prompt (ofk when a prompt is shared), skip repeats, link an orphan
let r = await call('parent', 'POST', '/api/parent/questions/twins', { twins: [{ of: solo, q: 'solo twin', a: '3', m: 'Same way.' }] });
assert.equal(r.status, 200);
assert.deepEqual([r.data.imported, r.data.skipped], [1, 0]);
const st = sql.prepare("SELECT * FROM questions WHERE prompt='solo twin'").get();
assert.deepEqual([st.kind, st.twin_of, st.week, st.topic], ['twin', solo, 9, 'Test']);
r = await call('parent', 'POST', '/api/parent/questions/twins', { twins: [{ of: 'solo', w: 9, q: 'solo twin', a: '3' }] });
assert.deepEqual([r.data.imported, r.data.skipped], [0, 1]);
await call('parent', 'POST', '/api/parent/questions/import', { questions: [{ w: 9, k: 'twin', t: 'Test', q: 'orphan twin', a: '4' }] });
r = await call('parent', 'POST', '/api/parent/questions/twins', { twins: [{ of: orig, q: 'orphan twin', a: '4' }] });
assert.equal(r.data.linked, 1);
assert.equal(sql.prepare("SELECT twin_of FROM questions WHERE prompt='orphan twin'").get().twin_of, orig);
const shared = 'A farm has chickens and rabbits: 20 heads and 56 legs. How many rabbits?';
r = await call('parent', 'POST', '/api/parent/questions/twins', { twins: [{ of: shared, w: 1, q: 'goats and ducks', a: '5' }] });
assert.equal(r.data.missing.length, 1, 'a prompt shared by two kinds needs ofk');
r = await call('parent', 'POST', '/api/parent/questions/twins', { twins: [{ of: shared, ofk: 'practice', w: 1, q: 'goats and ducks', a: '5' }] });
assert.equal(r.data.imported, 1);
r = await call('parent', 'POST', '/api/parent/questions/twins', { twins: [{ of: 999999, q: 'x', a: '1' }] });
assert.equal(r.data.missing.length, 1);

console.log('twins: all checks passed');
