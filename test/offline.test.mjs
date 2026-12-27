// Offline play with sync (pack, marking on the phone, POST /api/offline/sync): node test/offline.test.mjs
// Runs the real browser modules (public/js/kid/offline-*.js) against the real API, with fetch switched off and on.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { makeEnv } from './dev-server.mjs';
import { handle, isCorrect as serverCorrect } from '../lib/api.js';

register('./helpers/public-loader.mjs', import.meta.url);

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
const { db } = env.DB;
const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // IST
const yesterday = addDay(today, -1);
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' });
await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' });
await call('parent', 'POST', '/api/parent/settings', { rest_days: '' }); // no weekly rest day, so the date never matters
assert.equal((await call('parent', 'POST', '/api/parent/plan/1/publish', { days: { nets1: today, nets2: yesterday, puzzle: addDay(today, 1) } })).status, 200);

// ---- browser side: a fake page around the real modules; fetch goes to the API, or fails when "offline"
const storage = new Map();
let online = true;
globalThis.localStorage = { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.document = { getElementById: () => null };
globalThis.window = { location: { pathname: '/kid', href: '/kid' } };
globalThis.fetch = async (url, opts = {}) => {
	if (!online) throw new TypeError('Failed to fetch');
	return handle(new Request(`http://localhost${url}`, { ...opts, headers: { ...opts.headers, cookie: cookie.kid } }), env);
};
const offlineCheck = await import('../public/js/kid/offline-check.js');
const { store, syncNow, refreshPack, pendingCount } = await import('../public/js/kid/offline-store.js');
const play = await import('../public/js/kid/offline-play.js');
const { ctx } = await import('../public/js/kid/state.js');

// ---- the phone marks exactly like the server, for every question in the bank
for (const q of db.prepare('SELECT * FROM questions').all()) {
	const pq = { options: q.options ? JSON.parse(q.options) : null, answer: q.answer };
	const n = Number(q.answer);
	const tries = [q.answer, ` ${q.answer} `, `${q.answer} cm`, `₹${q.answer}`, '', 'abc', '0', '1', '2', '3', Number.isFinite(n) ? String(n + 1) : 'x', `${q.answer}/1`];
	for (const g of tries) assert.equal(offlineCheck.isCorrect(pq, g), serverCorrect(q, g), `question ${q.id}, answer ${JSON.stringify(g)}`);
}

// ---- the pack
const pack = await refreshPack();
assert.equal(pack.today, today);
const byKey = new Map(pack.missions.map((m) => [`${m.week}/${m.slot}`, m]));
assert.ok(byKey.has('1/nets1') && byKey.has('1/nets2') && byKey.has('1/puzzle'), 'today, catch-up and coming missions');
assert.ok(pack.missions.every((m) => m.kind !== 'worksheet'), 'the Match stays online');
assert.equal(pack.days.length, 8);
assert.equal(pack.replay.left, 2);
const q0 = byKey.get('1/nets1').questions[0];
assert.ok('answer' in q0 && 'display' in q0 && q0.runs > 0, 'questions carry what marking needs');
assert.ok(pack.missions.every((m) => m.questions.every((q) => !('method' in q))), 'no worked method while solutions are hidden');

const statusOf = (slot) => play.offlineMissions(today).find((m) => m.slot === slot)?.status;
assert.equal(statusOf('nets1'), 'open');
assert.equal(statusOf('nets2'), 'missed');
assert.equal(statusOf('puzzle'), 'locked');
assert.match(play.whyNot('puzzle', 'puzzle', 1), /isn't open yet/);

// ---- offline: today's Nets, played and marked on the phone
online = false;
const d = await play.startInnings('practice', 'nets1', 1);
assert.equal(ctx.offline, true, 'fell back to the pack');
assert.equal(d.session.offline, true);
assert.equal(d.questions.length, 4);
assert.ok(d.questions.every((q) => !('answer' in q)), 'the innings screen never gets the answers');
const inn = { id: d.session.id, offline: true };
const packQs = byKey.get('1/nets1').questions;
const right = packQs[0];
const r1 = await play.sendAnswer(inn, right.id, right.options ? right.answer : right.answer, 30000);
assert.deepEqual([r1.correct, r1.runs], [true, right.runs]);
assert.equal(r1.answer, right.display);
const wrongQ = packQs[1];
const wrongGiven = wrongQ.options ? String((Number(wrongQ.answer) + 1) % wrongQ.options.length) : 'not it';
const r2 = await play.sendAnswer(inn, wrongQ.id, wrongGiven, 90000);
assert.deepEqual([r2.correct, r2.runs, r2.answer], [false, 0, undefined], 'a miss shows no answer (solutions hidden)');
await play.tagMistake(inn, r2.attempt_id, 'method');
await assert.rejects(play.sendAnswer(inn, right.id, right.answer, 1000), /Already answered/);
const f = await play.finishInnings(inn, { away_s: 0, away_count: 0 });
assert.equal(f.offline, true);
assert.deepEqual([f.session.runs, f.session.score, f.session.wickets], [right.runs, 1, 3], 'unplayed balls count as out, as online');
assert.equal(statusOf('nets1'), 'saved');
assert.match(play.whyNot('practice', 'nets1', 1), /already played/);

// a catch-up doesn't count against today's one mission; retire it half-way
const d2 = await play.startInnings('practice', 'nets2', 1);
const n2 = byKey.get('1/nets2').questions[0];
await play.sendAnswer({ id: d2.session.id, offline: true }, n2.id, n2.answer, 20000);
assert.equal(pendingCount(), 2, 'one finished, one retired');
const again = play.startLocal('practice', 'nets2', 1); // starting it again carries on
assert.equal(again.session.id, d2.session.id);
assert.equal(again.prior.length, 1);
assert.equal(again.questions.length, 3);
await assert.rejects(syncNow(), /offline/i, 'no sync without a connection');

// ---- back online: everything syncs, judged as played
online = true;
const before = (await call('kid', 'GET', '/api/state')).data.totals.runs;
const sync = await syncNow();
assert.equal(sync.sent, 2);
assert.equal(pendingCount(), 0);
const nets1 = db.prepare("SELECT * FROM sessions WHERE week=1 AND slot='nets1'").get();
assert.equal(nets1.source, 'offline');
assert.equal(nets1.runs, right.runs);
assert.equal(nets1.wickets, 3, 'same as the phone showed');
assert.ok(nets1.ended_at, 'finished');
const miss = db.prepare('SELECT * FROM attempts WHERE session_id=? AND correct=0 AND skipped=0').get(nets1.id);
assert.equal(miss.mistake, 'method', 'the mistake tag came along');
assert.equal(db.prepare('SELECT COUNT(*) n FROM attempts WHERE session_id=?').get(nets1.id).n, 4, 'unplayed balls marked skipped');
const after = (await call('kid', 'GET', '/api/state')).data;
assert.ok(after.totals.runs >= before + right.runs, 'runs are in the score');
assert.equal(after.missions.find((m) => m.week === 1 && m.slot === 'nets1').status, 'done');
// the retired catch-up is open on the server: starting it online carries on with the same balls
const resumed = await call('kid', 'POST', '/api/session/start', { kind: 'practice', week: 1, slot: 'nets2' });
assert.equal(resumed.status, 200);
assert.equal(resumed.data.prior.length, 1);
assert.equal(resumed.data.questions.length, 3);
assert.equal(await syncNow(), null, 'nothing left to send');

// Replay offline: the fresh pack has the synced miss; rounds are capped at 2 a day, and a fix leaves the round
await refreshPack();
assert.ok(store.done.length === 0, 'synced innings are part of the fresh pack');
assert.ok(store.pack.replay.questions.length > 0, 'the offline misses are in Replay (or their twins)');
online = false;
ctx.offline = false;
for (let round = 1; round <= 2; round += 1) {
	const dr = await play.startInnings('revision', '', 0);
	assert.equal(dr.session.kind, 'revision');
	const rq = store.pack.replay.questions.find((q) => q.id === dr.questions[0].id);
	const rr = await play.sendAnswer({ id: dr.session.id, offline: true }, rq.id, `wrong ${round}`, 5000);
	assert.equal(rr.runs, 0, 'Replay pays nothing');
	await play.finishInnings({ id: dr.session.id, offline: true }, {});
}
assert.match(play.whyNot('revision', '', 0), /2 Replay rounds today/);
online = true;
assert.equal((await syncNow()).sent, 2);
assert.equal(db.prepare("SELECT COUNT(*) n FROM sessions WHERE kind='revision' AND source='offline'").get().n, 2);

// ---- the server keeps the final say
const sessions = () => db.prepare('SELECT COUNT(*) n FROM sessions').get().n;
const innings = (over) => ({
	client_id: `test_${Math.random().toString(16).slice(2, 14)}`,
	kind: 'practice',
	week: 1,
	slot: 'nets1',
	question_ids: packQs.map((q) => q.id),
	started_at: ago(10),
	ended_at: ago(5),
	answers: [{ question_id: right.id, given: right.answer, time_ms: 5000, at: ago(8) }],
	...over,
});
const sendSync = async (list) => (await call('kid', 'POST', '/api/offline/sync', { innings: list })).data.results;

// sent twice: counted once
const dup = innings({ slot: 'puzzle', kind: 'puzzle' });
const n0 = sessions();
const [first] = await sendSync([dup]);
const [second] = await sendSync([dup]);
assert.equal(first.status, 'practice', 'a mission dated tomorrow cannot have been played today');
assert.match(first.reason, /not open yet/);
assert.equal(second.status, 'already');
assert.equal(sessions(), n0 + 1);

// the same mission played on another device: kept as practice, no runs
const runsBefore = (await call('kid', 'GET', '/api/state')).data.totals.runs;
const [other] = await sendSync([innings()]);
assert.equal(other.status, 'practice');
assert.match(other.reason, /already played/);
const kept = db.prepare('SELECT * FROM sessions WHERE id=?').get(other.session_id);
assert.deepEqual([kept.extra, kept.runs, kept.slot], [1, 0, null]);
assert.equal((await call('kid', 'GET', '/api/state')).data.totals.runs, runsBefore, 'practice adds no runs');
assert.equal(db.prepare('SELECT COUNT(*) n FROM attempts WHERE session_id=? AND correct=1').get(other.session_id).n, 1, 'answers are kept');

// played yesterday, synced today: judged and dated as yesterday, so it is on time, not late
await call('parent', 'POST', '/api/parent/plan/1/add', { kind: 'nets', day: yesterday });
const slot3 = db.prepare("SELECT slot FROM week_slots WHERE week=1 AND day=? AND slot != 'nets2'").get(yesterday).slot;
const yStart = new Date(Date.parse(`${yesterday}T18:00:00+05:30`)).toISOString();
const yEnd = new Date(Date.parse(`${yesterday}T18:10:00+05:30`)).toISOString();
const [y] = await sendSync([innings({ slot: slot3, started_at: yStart, ended_at: yEnd, answers: [{ question_id: right.id, given: right.answer, time_ms: 5000, at: yEnd }] })]);
assert.equal(y.status, 'saved');
const ySess = db.prepare('SELECT * FROM sessions WHERE id=?').get(y.session_id);
assert.equal(ySess.ended_at, yEnd);
const yMission = (await call('parent', 'GET', '/api/parent/plan/1')).data.slots.find((m) => m.slot === slot3);
assert.deepEqual([yMission.status, yMission.late], ['done', false], 'on time');

// a rest day at the time it was played: practice
const weekday = new Date(`${yesterday}T00:00:00Z`).getUTCDay();
await call('parent', 'POST', '/api/parent/settings', { rest_days: String(weekday) });
await call('parent', 'POST', '/api/parent/plan/1/add', { kind: 'nets', day: yesterday });
const slot4 = db.prepare("SELECT slot FROM week_slots WHERE week=1 AND day=? AND slot NOT IN ('nets2', ?)").get(yesterday, slot3).slot;
const [rest] = await sendSync([innings({ slot: slot4, started_at: yStart, ended_at: yEnd })]);
assert.equal(rest.status, 'practice');
assert.match(rest.reason, /rest day/);
await call('parent', 'POST', '/api/parent/settings', { rest_days: '' });

// times from the future or too long ago are not trusted
const [future] = await sendSync([innings({ slot: slot4, started_at: new Date(Date.now() + 3 * 3600e3).toISOString(), ended_at: new Date(Date.now() + 4 * 3600e3).toISOString() })]);
assert.equal(future.status, 'practice');
assert.match(future.reason, /time/);

// junk is refused, not stored
const [bad] = await sendSync([{ client_id: 'x', kind: 'practice' }]);
assert.equal(bad.status, 'rejected');
const [badKind] = await sendSync([innings({ kind: 'worksheet' })]);
assert.equal(badKind.status, 'rejected');

// Replay synced: saved, pays nothing
const [rev] = await sendSync([innings({ kind: 'revision', slot: null, week: 0 })]);
assert.equal(rev.status, 'saved');
assert.equal(db.prepare('SELECT runs FROM sessions WHERE id=?').get(rev.session_id).runs, 0);

// before the database update: a clear error, and the phone keeps its innings
const env2 = makeEnv(':memory:');
env2.DB.db.exec('DROP TABLE offline_innings');
const login2 = await handle(new Request('http://localhost/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'kid', pin: '1234' }) }), env2);
const c2 = login2.headers.get('set-cookie').split(';')[0];
const r503 = await handle(new Request('http://localhost/api/offline/sync', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c2 }, body: JSON.stringify({ innings: [innings()] }) }), env2);
assert.equal(r503.status, 503);
assert.match((await r503.json()).error, /2026-12-offline-sync\.sql/);

// the parent's switch: with solutions shown the pack carries the worked method
await call('parent', 'POST', '/api/parent/settings', { show_solutions: '1' });
const shown = (await call('kid', 'GET', '/api/offline/pack')).data;
const withMethod = db.prepare("SELECT id FROM questions WHERE method IS NOT NULL AND method != ''").all().map((x) => x.id);
const packIds = shown.missions.flatMap((m) => m.questions).filter((q) => withMethod.includes(q.id));
assert.ok(packIds.every((q) => q.method), 'method included when solutions are shown');
assert.equal(store.pack.version, 1);

console.log('offline tests passed');
