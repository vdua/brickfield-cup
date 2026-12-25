// Replay is capped at 2 rounds a day (reopening resumes today's unfinished round), and the parent switch
// show_solutions decides whether the kid ever sees a worked method or the answer to a question he missed.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';

const env = makeEnv(':memory:');
const sql = env.DB.db;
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
assert.equal((await call('parent', 'POST', '/api/parent/settings', { rest_days: '' })).status, 200); // any day is a play day
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

// own questions, each with a worked method; 8 mistakes from an earlier innings wait in Replay
sql.exec('UPDATE questions SET active=0');
const ids = Array.from({ length: 8 }, (_, i) => Number(sql.prepare("INSERT INTO questions(week, kind, topic, difficulty, prompt, answer, method) VALUES (9, 'practice', 'Test', 2, ?, '1', 'Count up from zero')").run(`q${i}`).lastInsertRowid));
const yesterday = new Date(Date.now() - 864e5).toISOString();
const old = Number(sql.prepare("INSERT INTO sessions(kind, week, question_ids, started_at, ended_at) VALUES ('practice', 9, '[]', ?, ?)").run(yesterday, yesterday).lastInsertRowid);
for (const id of ids) sql.prepare("INSERT INTO attempts(session_id, question_id, given, correct, created_at) VALUES (?, ?, '2', 0, ?)").run(old, id, yesterday);

const replayState = async () => (await call('kid', 'GET', '/api/state')).data.replay;
const start = () => call('kid', 'POST', '/api/session/start', { kind: 'revision' });
const answer = (sid, qid, given) => call('kid', 'POST', `/api/session/${sid}/answer`, { question_id: qid, given, time_ms: 20000 });
const finish = async (sid) => (await call('kid', 'POST', `/api/session/${sid}/finish`, {})).data;

assert.deepEqual(await replayState().then((r) => [r.left, r.resumable]), [2, false]);
assert.equal((await call('parent', 'GET', '/api/parent/settings')).data.show_solutions, '0', 'solutions start hidden');

// default (hidden): a miss in Replay shows neither the answer nor the method; a right answer echoes the answer only
const r1 = (await start()).data;
const [a, b, ...rest] = r1.questions;
const miss = (await answer(r1.session.id, a.id, '2')).data;
assert.equal(miss.correct, false);
assert.equal(miss.answer, undefined, 'hidden: no answer after a miss in Replay');
assert.equal(miss.method, undefined, 'hidden: no method after a miss');
const hit = (await answer(r1.session.id, b.id, '1')).data;
assert.equal(hit.answer, '1');
assert.equal(hit.method, undefined, 'hidden: no method after a right answer either');

// leaving mid-round and reopening carries on with the same round, not a fresh one
const again = (await start()).data;
assert.equal(again.session.id, r1.session.id, 'reopening resumes the unfinished round');
assert.equal(again.prior.length, 2);
assert.deepEqual(again.questions.map((q) => q.id), rest.map((q) => q.id));
assert.deepEqual(await replayState().then((r) => [r.left, r.resumable]), [1, true], 'a round with an answer counts');
for (const q of rest) await answer(r1.session.id, q.id, '2');
assert.equal((await finish(r1.session.id)).replayLeft, 1);

// a round opened and left with no answer doesn't count, and is resumed next time
const r2 = (await start()).data;
assert.notEqual(r2.session.id, r1.session.id);
assert.deepEqual(await replayState().then((r) => [r.left, r.resumable]), [1, true]);
assert.equal((await start()).data.session.id, r2.session.id);
await answer(r2.session.id, r2.questions[0].id, '2');
assert.equal((await finish(r2.session.id)).replayLeft, 0);

// the third round of the day is refused with a friendly message
const capped = await start();
assert.equal(capped.status, 403);
assert.ok(capped.data.error.includes('2 Replay rounds today'), capped.data.error);
assert.deepEqual(await replayState().then((r) => [r.left, r.resumable]), [0, false]);

// the parent switch: only 0 or 1, parents only
assert.equal((await call('parent', 'POST', '/api/parent/settings', { show_solutions: 'yes' })).status, 400);
assert.equal((await call('kid', 'POST', '/api/parent/settings', { show_solutions: '1' })).status, 403);
assert.equal((await call('parent', 'POST', '/api/parent/settings', { show_solutions: '1' })).data.show_solutions, '1');

// a new day brings 2 fresh rounds; with solutions shown, a miss in Replay sends the answer and the method
sql.exec("UPDATE sessions SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', started_at, '-1 day'), ended_at = CASE WHEN ended_at IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', ended_at, '-1 day') END WHERE kind='revision'");
assert.equal((await replayState()).left, 2);
const r3 = (await start()).data;
const shownMiss = (await answer(r3.session.id, r3.questions[0].id, '2')).data;
assert.deepEqual([shownMiss.answer, shownMiss.method], ['1', 'Count up from zero'], 'shown: answer and method after a miss in Replay');
const shownHit = (await answer(r3.session.id, r3.questions[1].id, '1')).data;
assert.equal(shownHit.method, 'Count up from zero', 'shown: method after a right answer');

// the worksheet review follows the same switch
const questions = [{ q: '2+2?', a: '4', t: 'Add', d: 1, m: 'Two and two' }, { q: '10-3?', a: '7', t: 'Sub', d: 1, m: 'Take three away' }];
async function handIn(week, title) {
	const w = (await call('parent', 'POST', '/api/parent/worksheets', { title, set_date: today, week, questions })).data;
	await call('parent', 'POST', `/api/parent/plan/${week}/publish`, { days: { match: today } });
	const ws = (await call('kid', 'GET', '/api/worksheets')).data.find((x) => x.id === w.id);
	const qs = (await call('kid', 'POST', '/api/session/start', { week, slot: 'match' })).data;
	const [q1, q2] = qs.questions;
	const res = await call('kid', 'POST', `/api/worksheets/${ws.id}/submit`, { session_id: qs.session.id, answers: { [q1.id]: '4', [q2.id]: '9' } });
	assert.equal(res.status, 200, res.data.error);
	return res.data.review;
}
let rev = await handIn(3, 'Shown');
assert.deepEqual([rev[1].answer, rev[1].method], ['7', 'Take three away'], 'shown: the review gives the answer and the method');
await call('parent', 'POST', '/api/parent/settings', { show_solutions: '0' });
rev = await handIn(4, 'Hidden');
assert.equal(rev[0].answer, '4', 'hidden: a right answer is still echoed');
assert.equal(rev[0].method, undefined);
assert.deepEqual([rev[1].correct, rev[1].answer, rev[1].method], [false, undefined, undefined], 'hidden: no answer or method for a miss');

// so does the review of an extra practice worksheet
async function handInExtra(title) {
	const w = (await call('parent', 'POST', '/api/parent/worksheets', { title, set_date: today, week: 5, extra: true, questions })).data;
	const st = (await call('kid', 'POST', '/api/session/start', { worksheet_id: w.id, mode: 'screen' })).data;
	const [q1, q2] = st.questions;
	const res = await call('kid', 'POST', `/api/worksheets/${w.id}/submit`, { session_id: st.session.id, answers: { [q1.id]: '4', [q2.id]: '9' } });
	assert.equal(res.status, 200, res.data.error);
	return res.data.review;
}
rev = await handInExtra('Extra hidden');
assert.deepEqual([rev[1].answer, rev[1].method], [undefined, undefined], 'hidden: extra review gives no answer or method for a miss');
await call('parent', 'POST', '/api/parent/settings', { show_solutions: '1' });
rev = await handInExtra('Extra shown');
assert.deepEqual([rev[1].answer, rev[1].method], ['7', 'Take three away'], 'shown: extra review gives both');
console.log('ALL REPLAY CAP AND SOLUTION TESTS PASSED');
