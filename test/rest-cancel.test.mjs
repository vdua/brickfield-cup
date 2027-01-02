// Cancelling today's weekly rest day from the parent dashboard: node test/rest-cancel.test.mjs
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';
import { restRules } from '../lib/api/rest.js';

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
const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // IST
const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' });
await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' });

const restToday = () => call('parent', 'GET', '/api/parent/rest-today');
const cancel = () => call('parent', 'POST', '/api/parent/rest-today/cancel');
const restore = () => call('parent', 'DELETE', '/api/parent/rest-today/cancel');
const kidStart = () => call('kid', 'POST', '/api/session/start', { kind: 'practice', week: 1, slot: 'nets1' });
const nets1 = async () => (await call('kid', 'GET', '/api/state')).data.missions.find((m) => m.week === 1 && m.slot === 'nets1');

// a mission today, so there is something to play once the rest day is cancelled
assert.equal((await call('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets1: today } })).status, 200);

// not a rest day today: nothing to cancel, and the option is not offered
await call('parent', 'POST', '/api/parent/settings', { rest_days: String((dow + 1) % 7) });
assert.deepEqual((await restToday()).data, { day: today, restDay: false, cancelled: false });
assert.equal((await cancel()).status, 409, 'only on a rest day');
assert.equal((await call('parent', 'GET', '/api/parent/overview/today')).data.dueToday.rest.restDay, false);

// today is the weekly rest day: the kid cannot play, the parent is offered the cancel
await call('parent', 'POST', '/api/parent/settings', { rest_days: String(dow) });
assert.deepEqual((await restToday()).data, { day: today, restDay: true, cancelled: false });
assert.equal((await call('parent', 'GET', '/api/parent/overview/today')).data.dueToday.rest.restDay, true);
assert.equal((await call('kid', 'GET', '/api/state')).data.regularity.rest, 'rest day');
assert.equal((await nets1()).status, 'skip');
assert.equal((await kidStart()).status, 403);
assert.equal((await call('kid', 'POST', '/api/parent/rest-today/cancel')).status, 403, 'parents only');

// cancelled: today is a normal day for the kid
const c = await cancel();
assert.equal(c.status, 200);
assert.deepEqual(c.data, { day: today, restDay: true, cancelled: true });
assert.equal((await cancel()).status, 200, 'cancelling twice is harmless');
const st = (await call('kid', 'GET', '/api/state')).data;
assert.equal(st.regularity.rest, null);
assert.equal((await nets1()).status, 'open', "today's mission shows as usual");
assert.equal((await call('parent', 'GET', `/api/parent/calendar?from=${today}&days=1`)).data.days[0].off, null, 'a working day in the calendar');
const started = await kidStart();
assert.equal(started.status, 200, started.data.error);
assert.equal(started.data.session.slot, 'nets1');

// only today: the same weekday next week is still a rest day
const { restReason } = await restRules(env.DB, 1);
assert.equal(restReason(today), null);
assert.equal(restReason(addDay(today, 7)), 'rest day');

// brought back: a rest day again
assert.deepEqual((await restore()).data, { day: today, restDay: true, cancelled: false });
assert.equal((await call('kid', 'GET', '/api/state')).data.regularity.rest, 'rest day');

// a holiday is not a weekly rest day: it is removed in Settings, not cancelled here
await call('parent', 'POST', '/api/parent/holidays', { day: today, note: 'Test holiday' });
assert.equal((await restToday()).data.restDay, false);
assert.equal((await cancel()).status, 409);
await call('parent', 'DELETE', `/api/parent/holidays/${today}`);

// code deployed before the migration: no rest_cancels table, rest days still work, cancelling explains what is missing
env.DB.exec('DROP TABLE rest_cancels');
assert.equal((await call('kid', 'GET', '/api/state')).data.regularity.rest, 'rest day');
const noTable = await cancel();
assert.equal(noTable.status, 503);
assert.ok(noTable.data.error.includes('2026-12-rest-cancels.sql'));

console.log('rest-cancel tests passed');
