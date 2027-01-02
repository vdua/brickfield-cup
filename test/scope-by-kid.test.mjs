// Every API read and write is for one kid (issue #94): node test/scope-by-kid.test.mjs
// 1. Kid 1 plays a bit; every kid and parent GET is recorded.
// 2. Kid 2 is added straight into the database with play of its own (test/helpers/second-kid.mjs).
// 3. Kid 1's answers are unchanged, kid 2 sees only its own data, and kid 1 gets 404 for kid 2's ids.
// 4. Writes as kid 2 land as kid 2 and still leave kid 1's answers unchanged.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import {
	client, addSecondKid, addDay, istToday,
} from './helpers/second-kid.mjs';
import { claimedOn } from '../lib/api/offline-rules.js';

const env = makeEnv(':memory:');
const D = env.DB.db;
const call = client(env);
const today = istToday();
const ok = (r, what) => { assert.equal(r.status, 200, `${what}: ${JSON.stringify(r.data)}`); return r.data; };
const get = async (who, path, kidId = 1) => ok(await call(who, 'GET', path, undefined, kidId), `GET ${path} as kid ${kidId}`);
const answerAll = async (d, kidId = 1) => {
	for (const [i, q] of d.questions.entries()) {
		ok(await call('kid', 'POST', `/api/session/${d.session.id}/answer`, { question_id: q.id, given: i % 2 ? 'nope' : '1', time_ms: 8000 }, kidId), 'answer');
	}
	return ok(await call('kid', 'POST', `/api/session/${d.session.id}/finish`, {}, kidId), 'finish');
};

// 1. kid 1
ok(await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' }), 'kid login');
ok(await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' }), 'parent login');
ok(await call('parent', 'POST', '/api/parent/settings', { rest_days: '', week_override: '1', player_name: 'One' }), 'settings');
ok(await call('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets1: today, nets2: addDay(today, 1) } }), 'publish');
const k1 = ok(await call('kid', 'POST', '/api/session/start', { week: 1, slot: 'nets1' }), 'start');
await answerAll(k1);
const k1Wrong = D.prepare('SELECT id FROM attempts WHERE session_id=? AND correct=0').get(k1.session.id).id;
ok(await call('kid', 'POST', `/api/attempt/${k1Wrong}/mistake`, { type: 'method' }), 'tag');
ok(await call('kid', 'POST', '/api/event', { type: 'app_open' }), 'event');
ok(await call('parent', 'POST', '/api/parent/holidays', { day: addDay(today, 5), note: 'K1' }), 'holiday');
ok(await call('parent', 'POST', '/api/parent/messages', { body: 'For kid one' }), 'message');
ok(await call('parent', 'POST', '/api/parent/rewards', { title: 'K1 treat', cost: 5 }), 'reward');
ok(await call('parent', 'POST', '/api/parent/guides/1/taught', {}), 'guide');
const k1Msg = D.prepare("SELECT id FROM messages WHERE body='For kid one'").get().id;
ok(await call('kid', 'POST', `/api/messages/${k1Msg}/react`, { reaction: '👍' }), 'react');
const sheetQs = [{ q: 'Sheet one?', a: '1', t: 'Numbers', d: 1 }, { q: 'Sheet two?', a: '2', t: 'Numbers', d: 1 }];
const ws = ok(await call('parent', 'POST', '/api/parent/worksheets', {
	title: 'Extra one', week: 1, extra: true, questions: sheetQs,
}), 'worksheet');
const k1Sheet = ok(await call('kid', 'POST', '/api/session/start', { worksheet_id: ws.id, mode: 'screen' }), 'extra sheet').session.id;
const k1Sync = ok(await call('kid', 'POST', '/api/offline/sync', {
	innings: [{
		client_id: 'kid1-offline-0001', kind: 'revision', question_ids: [k1.questions[1].id], answers: [{ question_id: k1.questions[1].id, given: '1' }], started_at: new Date(Date.now() - 60000).toISOString(), ended_at: new Date().toISOString(),
	}],
}), 'kid 1 sync').results[0];
assert.ok(k1Sync.session_id, 'kid 1 offline innings saved');

const KID_GETS = ['/api/state', '/api/offline/pack', '/api/worksheets', `/api/worksheets/${ws.id}`];
const PARENT_GETS = ['/api/parent/overview', ...['today', 'core', 'streak', 'week-max', 'badges', 'topics'].map((p) => `/api/parent/overview/${p}`),
	'/api/parent/calendar', '/api/parent/daily', '/api/parent/sessions', `/api/parent/sessions/${k1.session.id}`, '/api/parent/errors', '/api/parent/events',
	'/api/parent/holidays', '/api/parent/messages', '/api/parent/rewards', '/api/parent/rewards/rate', '/api/parent/settings', '/api/parent/guides/status',
	'/api/parent/plan/0', '/api/parent/plan/1', '/api/parent/plan/2', '/api/parent/rest-today', '/api/parent/questions'];
// the offline pack draws Nets questions at random and shuffles Replay, so compare what it holds, not the draw
const steady = (path, data) => {
	if (path !== '/api/offline/pack') return data;
	const { generated_at: gen, missions, replay, ...rest } = data;
	return {
		...rest,
		missions: missions.map(({ questions, ...m }) => ({ ...m, n: questions.length })),
		replay: { ...replay, questions: replay.questions.map((q) => q.id).sort() },
	};
};
const snapshot = async (kidId = 1) => {
	const out = {};
	for (const p of KID_GETS) out[p] = steady(p, await get('kid', p, kidId));
	for (const p of PARENT_GETS) out[p] = steady(p, await get('parent', p, kidId));
	return out;
};
const before = await snapshot();
const same = async (when) => {
	const now = await snapshot();
	for (const p of Object.keys(before)) assert.deepEqual(now[p], before[p], `kid 1 ${p} unchanged ${when}`);
};

// 2. kid 2
const k2 = addSecondKid(env, today);
await same('after kid 2 was added');

// 3a. kid 2 sees only its own data
const st2 = await get('kid', '/api/state', 2);
assert.equal(st2.player, 'Second');
assert.equal(st2.team, 'Twos');
assert.equal(st2.week, 2, 'week from kid 2\'s week_override');
assert.equal(st2.goalMin, 15);
assert.equal(st2.totals.runs, k2.runs, 'innings runs + bonus - all out, kid 2 only');
assert.equal(st2.totals.spent, 20);
assert.deepEqual(st2.badges.filter((b) => b.earned_at).map((b) => b.code).sort(), ['big_gain', 'fifty']);
assert.equal(st2.message.id, k2.message);
assert.deepEqual(st2.rewards.map((r) => r.id), [k2.book, k2.bike]);
assert.deepEqual(st2.recent.map((s) => s.id), [k2.done, k2.oldRound]);
assert.equal(st2.replay.left, 1, 'kid 2 used one Replay round today');
assert.equal(st2.replay.resumable, true);
assert.equal(st2.regularity.rest, null, 'kid 2\'s rest day today was cancelled');
assert.deepEqual(st2.extras.map((x) => x.open_source), [null], 'kid 1\'s open sitting is not kid 2\'s');
assert.equal(before['/api/state'].extras[0].open_source, 'app');
assert.deepEqual(st2.missions.map((m) => `${m.week}/${m.slot}`), ['2/puzzle'], 'only kid 2\'s published weeks');

const set2 = await get('parent', '/api/parent/settings', 2);
assert.deepEqual(
	['player_name', 'team_name', 'week_override', 'daily_goal_min', 'rest_days', 'show_solutions', 'week'].map((k) => set2[k]),
	['Second', 'Twos', '2', '15', String(new Date(`${today}T00:00:00Z`).getUTCDay()), '1', 2],
);
assert.deepEqual(new Set((await get('parent', '/api/parent/sessions', 2)).map((s) => s.id)), new Set(k2.sessions));
assert.deepEqual(await get('parent', '/api/parent/holidays', 2), [{ day: addDay(today, 3), note: 'Kid2 trip' }]);
assert.deepEqual((await get('parent', '/api/parent/messages', 2)).map((m) => m.id), [k2.message]);
assert.deepEqual((await get('parent', '/api/parent/rewards', 2)).map((r) => r.id).sort(), [k2.bike, k2.book].sort());
assert.deepEqual((await get('parent', '/api/parent/guides/status', 2)).map((g) => g.week), [2]);
assert.deepEqual(await get('parent', '/api/parent/rest-today', 2), { day: today, restDay: true, cancelled: true });
assert.equal(before['/api/parent/rest-today'].restDay, false, 'kid 1 has no rest days');
const ev2 = await get('parent', '/api/parent/events', 2);
assert.ok(ev2.every((e) => e.kid_id === 2 || e.kid_id === null), 'events: kid 2\'s and site events only');
assert.ok(ev2.some((e) => e.type === 'login') && ev2.some((e) => e.type === 'app_open' && e.kid_id === 2));
const err2 = await get('parent', '/api/parent/errors', 2);
assert.ok(err2.length >= 1 && err2.every((e) => e.tries.every((t) => k2.sessions.includes(t.session_id))), 'error notebook: kid 2\'s answers only');
const q2 = await get('parent', '/api/parent/questions', 2);
assert.equal(q2.reduce((a, q) => a + q.tries, 0), 5 + k2.w1.length, 'question list counts kid 2\'s answers only');
assert.equal(q2.reduce((a, q) => a + (q.rights || 0), 0), 2 + k2.w1.length);
const plan2 = await get('parent', '/api/parent/plan/2', 2);
assert.equal(plan2.published, true);
assert.equal(plan2.slots.find((s) => s.slot === 'nets1').status, 'done');
assert.equal((await get('parent', '/api/parent/plan/1', 2)).published, false, 'kid 1\'s published week is not kid 2\'s');
const ov2 = await get('parent', '/api/parent/overview', 2);
assert.equal(ov2.totals.runs, k2.runs);
assert.deepEqual(ov2.pendingRewards.map((r) => r.id), [k2.book]);
assert.equal(ov2.badges.length, 2);
assert.equal((await get('kid', '/api/offline/pack', 2)).solutions, true, 'kid 2 sees solutions, kid 1 doesn\'t');
assert.equal(before['/api/offline/pack'].solutions, false);
assert.equal((await get('kid', '/api/worksheets', 2)).find((w) => w.id === ws.id).in_progress, false);
assert.equal((await get('parent', '/api/parent/daily', 2)).reduce((a, d) => a + d.sessions, 0), 4);

// 3b. kid 1 can't reach kid 2's rows by id
const status = async (who, method, path, body) => (await call(who, method, path, body)).status;
assert.equal(await status('parent', 'GET', `/api/parent/sessions/${k2.done}`), 404);
assert.equal(await status('kid', 'POST', `/api/session/${k2.replay}/answer`, { question_id: k2.qs[3], given: '1' }), 404);
assert.equal(await status('kid', 'POST', `/api/session/${k2.replay}/finish`, {}), 404);
assert.equal(await status('kid', 'POST', `/api/attempt/${k2.atts[3]}/mistake`, { type: 'guess' }), 404);
assert.equal(await status('kid', 'POST', `/api/messages/${k2.message}/seen`, {}), 404);
assert.equal(await status('kid', 'POST', `/api/messages/${k2.message}/react`, { reaction: 'x' }), 404);
assert.equal(await status('kid', 'POST', `/api/rewards/${k2.bike}/request`, {}), 404);
assert.equal(await status('parent', 'POST', `/api/parent/rewards/${k2.bike}`, { status: 'archived' }), 404);
assert.equal(await status('kid', 'PUT', `/api/session/${k2.sheet}/draft`, { answers: {} }), 404);
assert.equal(await status('parent', 'DELETE', '/api/parent/plan/2/puzzle'), 404, 'kid 1 has no week 2 puzzle');
ok(await call('parent', 'DELETE', `/api/parent/holidays/${addDay(today, 3)}`), 'delete holiday');
ok(await call('parent', 'POST', '/api/parent/guides/2/taught', { taught: false }), 'untaught');
ok(await call('kid', 'POST', '/api/event', { type: 'view', session_id: k2.done }), 'event with kid 2\'s session');
assert.equal(D.prepare("SELECT session_id FROM events WHERE type='view'").get().session_id, null, 'another kid\'s session id is dropped');
const row = (sql, ...b) => ({ ...D.prepare(sql).get(...b) });
assert.deepEqual(row('SELECT ended_at, (SELECT COUNT(*) FROM attempts WHERE session_id=?) n FROM sessions WHERE id=?', k2.replay, k2.replay), { ended_at: null, n: 1 });
assert.equal(row('SELECT mistake FROM attempts WHERE id=?', k2.atts[3]).mistake, null);
assert.deepEqual(row('SELECT seen_at, reaction FROM messages WHERE id=?', k2.message), { seen_at: null, reaction: null });
assert.equal(row('SELECT status FROM rewards WHERE id=?', k2.bike).status, 'available');
assert.equal(row('SELECT COUNT(*) n FROM holidays WHERE kid_id=2').n, 1);
assert.equal(row('SELECT COUNT(*) n FROM guide_status WHERE kid_id=2').n, 1);
assert.equal(row("SELECT COUNT(*) n FROM week_slots WHERE kid_id=2 AND slot='puzzle'").n, 1);
D.prepare("DELETE FROM events WHERE type='view'").run(); // keep kid 1's activity list as recorded
await same('after kid 1 tried kid 2\'s ids');

// 4. writes as kid 2
const w2 = (who, method, path, body) => call(who, method, path, body, 2);
ok(await w2('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets1: today } }), 'kid 2 publishes week 1');
ok(await w2('parent', 'POST', '/api/parent/holidays', { day: addDay(today, 5), note: 'K2' }), 'kid 2 holiday on kid 1\'s day');
ok(await w2('parent', 'POST', '/api/parent/guides/1/taught', {}), 'kid 2 guide');
ok(await w2('parent', 'POST', '/api/parent/messages', { body: 'Kid two again' }), 'kid 2 message');
ok(await w2('parent', 'POST', '/api/parent/rewards', { title: 'K2 kite', cost: 30 }), 'kid 2 reward');
ok(await w2('parent', 'POST', '/api/parent/settings', { team_name: 'Twos B', daily_goal_min: '25' }), 'kid 2 settings');
assert.deepEqual(row('SELECT team_name, daily_goal_min FROM kids WHERE id=2'), { team_name: 'Twos B', daily_goal_min: 25 });
assert.equal(row("SELECT value FROM settings WHERE key='team_name'").value, before['/api/parent/settings'].team_name, 'kid 2 never writes the settings rows');
assert.equal(row("SELECT value FROM settings WHERE key='player_name'").value, 'One', 'kid 1\'s settings save still reaches settings (rollback copy)');
const s2 = ok(await w2('kid', 'POST', '/api/session/start', { week: 1, slot: 'nets1' }), 'kid 2 plays week 1 Nets (done for kid 1)');
const fin2 = await answerAll(s2, 2);
assert.equal(fin2.session.kid_id, 2);
assert.ok(fin2.bonus.runs > 0, 'kid 1\'s bonus today doesn\'t use up kid 2\'s');
assert.ok(fin2.newBadges.some((b) => b.code === 'first_innings'), 'kid 1 holding a badge doesn\'t keep it from kid 2');
const r2 = ok(await w2('kid', 'POST', '/api/session/start', { kind: 'revision' }), 'kid 2 Replay');
assert.equal(r2.session.id, k2.replay, 'kid 2 carries on with its own unfinished round');
const x2 = ok(await w2('kid', 'POST', '/api/session/start', { worksheet_id: ws.id, mode: 'paper' }), 'kid 2 extra sheet');
assert.notEqual(x2.session.id, k1Sheet, 'kid 1\'s open sitting is not resumed for kid 2');
const sync2 = ok(await w2('kid', 'POST', '/api/offline/sync', {
	innings: [
		{
			client_id: 'kid2-offline-0002', kind: 'revision', question_ids: [k2.qs[3]], answers: [{ question_id: k2.qs[3], given: '1' }], started_at: new Date(Date.now() - 60000).toISOString(), ended_at: new Date().toISOString(),
		},
		{ client_id: 'kid1-offline-0001', kind: 'revision', question_ids: [k2.qs[3]], started_at: new Date().toISOString() },
	],
}), 'kid 2 sync').results;
assert.equal(sync2.find((x) => x.client_id === 'kid2-offline-0002').status, 'saved');
assert.deepEqual(sync2.find((x) => x.client_id === 'kid1-offline-0001'), { client_id: 'kid1-offline-0001', status: 'rejected', reason: 'client id already used' });
ok(await w2('kid', 'POST', '/api/event', { type: 'app_open' }), 'kid 2 event');
ok(await w2('parent', 'DELETE', '/api/parent/rest-today/cancel'), 'kid 2 rest day back');
assert.equal((await get('parent', '/api/parent/rest-today', 2)).cancelled, false);

const tagged = (t, where = '1') => D.prepare(`SELECT COUNT(*) n FROM ${t} WHERE kid_id=2 AND ${where}`).get().n;
assert.equal(tagged('week_slots', `week=1 AND slot='nets1' AND day='${today}'`), 1, 'a new week: the standard missions, Nets on today');
assert.equal(D.prepare('SELECT note FROM holidays WHERE kid_id=? AND day=?').get(1, addDay(today, 5)).note, 'K1');
assert.equal(tagged('holidays', "note='K2'"), 1);
assert.equal(tagged('guide_status', 'week=1'), 1);
assert.equal(tagged('messages', "body='Kid two again'"), 1);
assert.equal(tagged('rewards', "title='K2 kite'"), 1);
assert.equal(tagged('sessions', `id IN (${s2.session.id}, ${x2.session.id}, ${sync2[0].session_id})`), 3);
assert.equal(tagged('offline_innings', "client_id='kid2-offline-0002'"), 1);
assert.equal(tagged('events', `session_id=${s2.session.id}`), 2, 'session_start and session_end');
assert.equal(tagged('rest_cancels'), 0);
assert.equal(D.prepare("SELECT COUNT(*) n FROM events WHERE kid_id IS NULL AND type NOT IN ('login','login_fail')").get().n, 0);
await same('after kid 2 wrote');

// kid 1's Replay is its own: a new round from kid 1's mistakes, never kid 2's open one
const r1 = ok(await call('kid', 'POST', '/api/session/start', { kind: 'revision' }), 'kid 1 Replay');
assert.ok(![k2.replay, r2.session.id].includes(r1.session.id));
assert.equal(row('SELECT kid_id FROM sessions WHERE id=?', r1.session.id).kid_id, 1);
assert.ok(r1.questions.every((q) => !k2.qs.slice(2).includes(q.id)), 'no question only kid 2 got wrong');

// a day's mission allowance counts only the kid's own missions started that day
const [c1, c2] = [await claimedOn(env.DB, 1, today), await claimedOn(env.DB, 2, today)];
D.prepare("INSERT INTO sessions(kind, week, question_ids, started_at, total, slot, kid_id) VALUES ('puzzle', 2, '[]', ?, 0, 'puzzle', 2)").run(new Date().toISOString());
assert.deepEqual([await claimedOn(env.DB, 1, today), await claimedOn(env.DB, 2, today)], [c1, c2 + 1]);
ok(await call('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets2: today } }), 'kid 1: two missions today');
const n1 = ok(await call('kid', 'POST', '/api/session/start', { week: 1, slot: 'nets2' }), 'kid 1\'s second mission today (kid 2\'s two don\'t count)');
ok(await w2('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets2: today, nets3: today } }), 'kid 2: three missions today');
ok(await w2('parent', 'POST', '/api/parent/rest-today/cancel'), 'kid 2 cancels today\'s rest day again');
const n2 = ok(await w2('kid', 'POST', '/api/session/start', { week: 1, slot: 'nets2' }), 'kid 2 starts the same mission');
assert.notEqual(n2.session.id, n1.session.id, 'kid 1\'s unfinished innings is not resumed for kid 2');
assert.equal(row('SELECT kid_id FROM sessions WHERE id=?', n2.session.id).kid_id, 2);
console.log('scope-by-kid tests passed');
