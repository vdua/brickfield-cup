// Extra worksheets: played any time (rest days too), on screen or on paper, handed in once, and never counted toward
// runs, wickets, the streak, byes or badges. They never take the place of a week's Match.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';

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
const count = (sql) => env.DB.db.prepare(sql).get().n;
await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' });
await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' });
await call('parent', 'POST', '/api/parent/settings', { rest_days: '' }); // no weekly rest day, so the result does not depend on the weekday the test runs
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

const questions = [{ q: '2+2?', a: '4', t: 'Add', d: 1 }, { q: 'Pick even', a: '1', o: ['3', '4', '5'], t: 'Parity', d: 2 }, { q: '10-3?', a: '7', t: 'Sub', d: 3 }];

// the week's Match first, then an extra worksheet for the same week (newer id)
const match = (await call('parent', 'POST', '/api/parent/worksheets', { title: 'Week 3 Match', set_date: today, week: 3, questions })).data;
await call('parent', 'POST', '/api/parent/plan/3/publish', { days: { match: today } });
const ex = await call('parent', 'POST', '/api/parent/worksheets', {
	title: 'Extra practice', set_date: today, week: 3, time_limit_min: 40, extra: true, questions,
});
assert.equal(ex.status, 200); assert.equal(ex.data.extra, true);
const exId = ex.data.id;

// the Match slot still plays the Match, not the newer extra
const m = (await call('kid', 'POST', '/api/session/start', { week: 3, slot: 'match' })).data;
assert.equal(m.session.worksheet_id, match.id, 'an extra worksheet never takes the Match slot');
const mq = m.questions;
await call('kid', 'POST', `/api/worksheets/${match.id}/submit`, { session_id: m.session.id, answers: { [mq[0].id]: '4' } });

// the list and the kid state show it as extra and still open
const list = (await call('kid', 'GET', '/api/worksheets')).data;
assert.equal(list.find((w) => w.id === exId).extra, true);
assert.equal(list.find((w) => w.id === match.id).extra, false);
let st = (await call('kid', 'GET', '/api/state')).data;
assert.deepEqual(st.extras.map((x) => x.id), [exId]);
assert.equal(st.extras[0].questions, 3);
const before = {
	runs: st.totals.runs, sessions: st.totals.sessions, wickets: st.regularity.wickets, streak: st.streak,
};
const bonusRows = count('SELECT COUNT(*) n FROM daily_bonus');
const badgeRows = count('SELECT COUNT(*) n FROM badges');

// a rest day does not stop extra practice
assert.equal((await call('parent', 'POST', '/api/parent/holidays', { day: today, note: 'Test holiday' })).status, 200);
assert.equal((await call('kid', 'POST', '/api/session/start', { week: 3, slot: 'nets1' })).status, 403, 'missions still rest');

// start on paper: a sitting with no slot, marked extra, answered on the grid
const p = await call('kid', 'POST', '/api/session/start', { worksheet_id: exId, mode: 'paper' });
assert.equal(p.status, 200);
assert.equal(p.data.session.mode, 'paper'); assert.equal(p.data.session.extra, true);
assert.equal(p.data.session.slot, null); assert.equal(p.data.session.time_limit_min, 40);
assert.equal(p.data.questions.length, 3); assert.equal(p.data.questions[0].answer, undefined, 'no answers sent to the kid');
const sid = p.data.session.id;
assert.equal(count(`SELECT COUNT(*) n FROM sessions WHERE id=${sid} AND extra=1 AND source='paper' AND slot IS NULL`), 1);
const [q1, q2, q3] = p.data.questions;

// draft, then reopen (even asking for screen): the same sitting, clock and paper mode come back
assert.equal((await call('kid', 'PUT', `/api/session/${sid}/draft`, { answers: { [q1.id]: '4', [q2.id]: '0' } })).data.saved, 2);
const again = (await call('kid', 'POST', '/api/session/start', { worksheet_id: exId, mode: 'screen' })).data;
assert.equal(again.session.id, sid); assert.equal(again.session.started_at, p.data.session.started_at);
assert.equal(again.session.mode, 'paper'); assert.equal(again.session.extra, true);
assert.deepEqual(again.draft, { [q1.id]: '4', [q2.id]: '0' });

// hand in: score and the right/wrong list only, nothing counted
const answers = { [q1.id]: '4', [q2.id]: '0', [q3.id]: '' };
const done = await call('kid', 'POST', `/api/worksheets/${exId}/submit`, { session_id: sid, answers });
assert.equal(done.status, 200);
assert.equal(done.data.extra, true); assert.equal(done.data.score, 1);
assert.equal(done.data.wrong, 1); assert.equal(done.data.skipped, 1);
assert.deepEqual(done.data.review.map((r) => r.correct), [true, false, false]);
assert.equal(done.data.review[1].answer, undefined, 'solutions are hidden by default: no right answer for a wrong one (see replay-cap.test.mjs)');
assert.equal(done.data.runs, undefined); assert.equal(done.data.totals, undefined);
assert.equal(count(`SELECT COUNT(*) n FROM sessions WHERE id=${sid} AND ended_at IS NOT NULL AND runs=0 AND wickets=0 AND score=1`), 1);
assert.equal(count('SELECT COUNT(*) n FROM worksheet_drafts'), 0);

await call('parent', 'DELETE', `/api/parent/holidays/${today}`);
st = (await call('kid', 'GET', '/api/state')).data;
assert.equal(st.totals.runs, before.runs, 'no runs');
assert.equal(st.totals.sessions, before.sessions, 'not in the innings count');
assert.equal(st.regularity.wickets, before.wickets, 'no wickets');
assert.equal(st.streak, before.streak, 'no streak change');
assert.equal(count('SELECT COUNT(*) n FROM daily_bonus'), bonusRows, 'no byes');
assert.equal(count('SELECT COUNT(*) n FROM badges'), badgeRows, 'no badges');
assert.equal(count('SELECT COUNT(*) n FROM all_outs'), 0);
assert.ok(!st.recent.some((r) => r.id === sid), 'not in recent innings');
assert.deepEqual(st.extras, [], 'gone from the open list once handed in');

// once only
assert.equal((await call('kid', 'POST', `/api/worksheets/${exId}/submit`, { session_id: sid, answers: {} })).status, 409);
assert.equal((await call('kid', 'POST', '/api/session/start', { worksheet_id: exId })).status, 409);

// a Match worksheet id is not an extra; an unknown id is 404
assert.equal((await call('kid', 'POST', '/api/session/start', { worksheet_id: match.id })).status, 404);
assert.equal((await call('kid', 'POST', '/api/session/start', { worksheet_id: 99999 })).status, 404);

// handed in straight from paper with typed minutes (no sitting opened first), on screen by default otherwise
const ex2 = (await call('parent', 'POST', '/api/parent/worksheets', { title: 'Extra 2', week: 4, extra: true, questions })).data;
const typed = await call('kid', 'POST', `/api/worksheets/${ex2.id}/submit`, { minutes: 12, answers: {} });
assert.equal(typed.status, 200); assert.equal(typed.data.score, 0); assert.equal(typed.data.skipped, 3);
const typedSql = `SELECT COUNT(*) n FROM sessions WHERE worksheet_id=${ex2.id} AND extra=1 AND source='paper' AND duration_s=720`;
assert.equal(count(typedSql), 1);
const ex3 = (await call('parent', 'POST', '/api/parent/worksheets', { title: 'Extra 3', week: 4, extra: true, questions })).data;
assert.equal((await call('kid', 'POST', '/api/session/start', { worksheet_id: ex3.id })).data.session.mode, 'screen');

// an extra worksheet alone does not give a week a Match
assert.equal((await call('kid', 'POST', '/api/session/start', { week: 4, slot: 'match' })).status >= 400, true);

console.log('ALL EXTRA WORKSHEET TESTS PASSED');
