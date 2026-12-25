// All out: every 10 wickets cost 10 runs, the counter keeps the remainder, the streak is untouched, nothing is charged twice.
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
await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' });
await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' });
await call('parent', 'POST', '/api/parent/settings', { rest_days: '' }); // no weekly rest day, so the result does not depend on the weekday the test runs
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const state = async () => (await call('kid', 'GET', '/api/state')).data;
const paper = async (week, n) => { // a paper worksheet of n questions handed in with nothing answered: n wickets
	const questions = Array.from({ length: n }, (_, i) => ({ q: `${i}+1?`, a: String(i + 1), t: 'Add', d: 1 }));
	const w = (await call('parent', 'POST', '/api/parent/worksheets', { title: `W${week}`, set_date: today, week, questions })).data;
	await call('parent', 'POST', `/api/parent/plan/${week}/publish`, { days: { match: today } });
	return call('kid', 'POST', `/api/worksheets/${w.id}/submit`, { minutes: 10, answers: {} });
};

// 7 wickets: no all out, no charge
let r = await paper(1, 7);
assert.equal(r.status, 200); assert.equal(r.data.allOut.outs, 0);
let st = await state();
assert.deepEqual([st.totals.outs, st.totals.penalty, st.regularity.wickets], [0, 0, 7]);
const { streak } = st;
const { runs } = st.totals;

// 18 more wickets: 25 in total, so two all outs (-20 runs) and 5 left on the counter; the streak is not reset
r = await paper(2, 18);
assert.equal(r.data.allOut.outs, 2); assert.equal(r.data.allOut.runs, 20);
st = await state();
assert.deepEqual([st.totals.outs, st.totals.penalty, st.regularity.wickets], [2, 20, 5]);
assert.equal(st.totals.runs, runs - 20, 'the penalty comes off total runs, and so off the wallet');
assert.equal(st.totals.wallet, st.totals.runs);
assert.equal(st.streak, streak, 'an all out does not reset the streak');

// a session with fewer than the 5 remaining wickets charges nothing more
r = await paper(3, 3);
assert.equal(r.data.allOut.outs, 0);
assert.equal((await state()).totals.penalty, 20);
console.log('all-out ok');
