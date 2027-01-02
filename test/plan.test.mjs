// Flexible missions and working days: node test/plan.test.mjs
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';
import { workdayRules } from '../lib/api/streak.js';
import { dueWarnings } from '../lib/api/due-today.js';

const env = makeEnv(':memory:');
const cookie = {};
async function call(who, method, path, body) {
	const r = await handle(new Request(`http://localhost${path}`, {
		method, headers: { 'content-type': 'application/json', cookie: cookie[who] || '' }, body: body ? JSON.stringify(body) : undefined,
	}), env);
	const sc = r.headers.get('set-cookie');
	if (sc && who) [cookie[who]] = sc.split(';');
	return { status: r.status, data: await r.json() };
}
const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const t0 = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // today, IST
assert.equal((await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' })).status, 200);
assert.equal((await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' })).status, 200);
await call('parent', 'POST', '/api/parent/settings', { rest_days: '' }); // no weekly rest day, so the result does not depend on the weekday the test runs

// flexible missions: extra Nets/Spin puzzles, removal, one Toss/Match/Super over per week, and what the kid sees across weeks
{
	const pub7 = (days) => call('parent', 'POST', '/api/parent/plan/7/publish', { days });
	const missions = async () => (await call('kid', 'GET', '/api/state')).data.missions.filter((m) => m.week === 7);
	assert.equal((await pub7({ nets9x: t0 })).status, 400, 'unknown mission name');
	assert.equal((await pub7({ toss: addDay(t0, 6), over: addDay(t0, 5) })).status, 400, 'Toss must not come after the Super over');
	assert.equal((await pub7({
		nets1: t0,
		nets2: addDay(t0, 1),
		nets3: addDay(t0, 2),
		puzzle: addDay(t0, 3),
		toss: addDay(t0, 5),
		match: addDay(t0, 5),
		over: addDay(t0, 6),
	})).status, 200);
	assert.equal((await call('parent', 'POST', '/api/parent/plan/7/add', { kind: 'toss', day: t0 })).status, 400, 'one Toss per week');
	const added = (await call('parent', 'POST', '/api/parent/plan/7/add', { kind: 'nets', day: addDay(t0, 4) })).data;
	assert.deepEqual(added.slots.filter((x) => x.base === 'nets').map((x) => x.slot), ['nets1', 'nets2', 'nets3', 'nets4']);
	assert.ok((await call('parent', 'POST', '/api/parent/plan/7/add', { kind: 'puzzle', day: addDay(t0, 4) })).data.slots.some((x) => x.slot === 'puzzle2'));
	assert.equal((await pub7({ nets9: t0 })).status, 400, 'a new mission goes through Add');
	assert.equal((await call('parent', 'DELETE', '/api/parent/plan/7/puzzle2')).status, 200);
	assert.equal((await call('parent', 'DELETE', '/api/parent/plan/7/puzzle2')).status, 404);
	// the kid sees the next 7 days, locked until each day
	const m = await missions();
	assert.deepEqual(m.map((x) => x.slot), ['nets1', 'nets2', 'nets3', 'puzzle', 'nets4', 'toss', 'match', 'over']);
	assert.equal(m.find((x) => x.slot === 'nets1').status, 'open');
	assert.equal(m.find((x) => x.slot === 'nets4').status, 'locked');
	assert.ok(m.every((x) => x.week === 7));
	// moved beyond 7 days it is hidden; moved to yesterday it is a catch-up
	await pub7({ over: addDay(t0, 600), toss: addDay(t0, 590), match: addDay(t0, 590) }); // far past every plan week's dates, so it never lands inside week 8
	assert.ok(!(await missions()).some((x) => x.slot === 'over'), 'beyond the 7-day window');
	await pub7({ nets1: addDay(t0, -3) });
	assert.equal((await missions()).find((x) => x.slot === 'nets1').status, 'missed');
	// the parent sees what is still owed from other weeks while planning another one
	const other = (await call('parent', 'GET', '/api/parent/plan/8')).data;
	assert.deepEqual(other.owed.map((x) => [x.week, x.slot, x.status]), [[7, 'nets1', 'missed']]);
	assert.equal((await call('parent', 'GET', '/api/parent/plan/7')).data.owed.length, 0, "a week's own missed missions are in its list, not repeated");
	assert.deepEqual(other.others.map((x) => [x.week, x.slot]), [[7, 'nets1']], 'missed ones are listed too');
	// a mission of another week dated inside this week's dates shows up under it, whether or not it is missed
	const w8 = (await call('parent', 'GET', '/api/parent/plan/8')).data;
	await call('parent', 'POST', '/api/parent/plan/12/publish', { days: { toss: w8.slots[0].day, match: w8.slots[0].day, over: w8.slots[0].day } });
	const w8b = (await call('parent', 'GET', '/api/parent/plan/8')).data;
	assert.ok(['match', 'over'].every((k) => w8b.others.some((x) => x.week === 12 && x.slot === k)), "week 12's Match and Super over appear in week 8's dates");
	await call('parent', 'DELETE', '/api/parent/plan/12');
	await pub7({ nets1: addDay(t0, 1) }); // rescheduled: no longer owed
	assert.equal((await call('parent', 'GET', '/api/parent/plan/8')).data.owed.length, 0);
	assert.equal(await call('parent', 'DELETE', '/api/parent/plan/7').then((r) => r.status), 200);
	assert.equal((await missions()).length, 0, 'unpublished weeks show nothing');
}

// a missed Toss lapses once its week's Super over is due; a missed Super over lapses 3 days after its date; Nets stay catch-ups
{
	const pub5 = (days) => call('parent', 'POST', '/api/parent/plan/5/publish', { days });
	const slots5 = async () => Object.fromEntries((await call('parent', 'GET', '/api/parent/plan/5')).data.slots.map((x) => [x.slot, x]));
	await pub5({
		nets1: addDay(t0, -10),
		nets2: addDay(t0, -9),
		nets3: addDay(t0, -8),
		puzzle: addDay(t0, -7),
		toss: addDay(t0, -1),
		match: addDay(t0, -1),
		over: addDay(t0, 1),
	});
	assert.equal((await slots5()).toss.status, 'missed', 'before its Super over, a missed Toss can still be caught up');
	await pub5({ over: t0 });
	const s5 = await slots5();
	assert.deepEqual([s5.toss.status, s5.over.status, s5.nets1.status], ['lapsed', 'open', 'missed'], 'the Toss lapses on Super over day; Nets never lapse');
	assert.equal((await call('kid', 'POST', '/api/session/start', { week: 5, slot: 'toss' })).status, 403, 'a lapsed check cannot be played');
	const seen = (await call('kid', 'GET', '/api/state')).data.missions.filter((m) => m.week === 5).map((m) => m.slot);
	assert.ok(!seen.includes('toss') && seen.includes('nets1'), 'the kid no longer sees a lapsed check');
	assert.ok(!(await call('parent', 'GET', '/api/parent/plan/8')).data.owed.some((x) => x.week === 5 && x.slot === 'toss'), 'a lapsed check is not owed');
	await pub5({ toss: addDay(t0, -5), over: addDay(t0, -3) });
	assert.equal((await slots5()).over.status, 'missed', 'a Super over can be caught up for 3 days');
	await pub5({ over: addDay(t0, -4) });
	assert.equal((await slots5()).over.status, 'lapsed', 'then it lapses');
	assert.equal((await call('parent', 'DELETE', '/api/parent/plan/5/over')).status, 200);
	await pub5({ toss: addDay(t0, -1) });
	assert.equal((await slots5()).toss.status, 'lapsed', 'with no Super over, a missed Toss lapses the next day');
	await pub5({ toss: t0 });
	assert.equal((await slots5()).toss.status, 'open', 'moved to today, it can be played again');
	await call('parent', 'DELETE', '/api/parent/plan/5');
}

// parent calendar: missions by date across plan weeks, why a day is off, and what is owed
{
	const far = addDay(t0, 300);
	await call('parent', 'POST', '/api/parent/plan/9/publish', { days: { nets1: far, nets2: addDay(far, 1), nets3: addDay(far, 2), puzzle: addDay(far, 3), toss: addDay(far, 5), match: addDay(far, 5), over: addDay(far, 6) } });
	await call('parent', 'POST', '/api/parent/plan/10/publish', { days: { nets1: addDay(far, 1) } }); // week 10's Nets 1 lands on a day week 9 also uses
	const c = (await call('parent', 'GET', `/api/parent/calendar?from=${far}&days=7`)).data;
	assert.equal(c.days.length, 7);
	assert.deepEqual(c.days[1].missions.map((x) => [x.week, x.slot]), [[9, 'nets2'], [10, 'nets1']], 'missions of two plan weeks on one date');
	assert.equal(c.days[0].off, null);
	assert.equal(c.days[4].off, 'nothing scheduled', 'a day with no mission is not a working day');
	assert.equal((await call('parent', 'POST', '/api/parent/holidays', { day: far, note: 'Exam' })).status, 200);
	assert.equal((await call('parent', 'GET', `/api/parent/calendar?from=${far}&days=7`)).data.days[0].off, 'holiday: Exam');
	await call('parent', 'DELETE', `/api/parent/holidays/${far}`);
	await call('parent', 'DELETE', '/api/parent/plan/9'); await call('parent', 'DELETE', '/api/parent/plan/10');
	assert.ok(Array.isArray((await call('parent', 'GET', '/api/parent/calendar')).data.owed), 'default range is this week on');
}

// retiring leaves the innings unfinished; starting again resumes it with only the balls not yet played
{
	await call('parent', 'POST', '/api/parent/plan/11/publish', { days: { nets1: t0 } });
	const first = await call('kid', 'POST', '/api/session/start', { week: 11, slot: 'nets1' });
	assert.equal(first.status, 200);
	const total = first.data.questions.length;
	const q0 = first.data.questions[0];
	assert.equal((await call('kid', 'POST', `/api/session/${first.data.session.id}/answer`, { question_id: q0.id, given: '1', time_ms: 1000 })).status, 200); // one ball, then retire: no finish call
	const slot = async () => (await call('parent', 'GET', '/api/parent/plan/11')).data.slots.find((x) => x.slot === 'nets1');
	assert.equal((await slot()).status, 'open', 'a retired innings does not finish the mission');
	// a day passes before he carries on (#22): the start stays the real start, and the break is not playing time
	const sid = first.data.session.id;
	env.DB.exec(`UPDATE sessions SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', started_at, '-1 day') WHERE id = ${sid}`);
	const realStart = (await env.DB.prepare('SELECT started_at FROM sessions WHERE id=?').bind(sid).first()).started_at;
	const again = await call('kid', 'POST', '/api/session/start', { week: 11, slot: 'nets1' });
	assert.equal(again.status, 200);
	assert.equal(again.data.session.id, first.data.session.id, 'the same innings carries on');
	assert.equal(again.data.session.started_at, realStart, 'resume keeps the original start');
	assert.equal((await env.DB.prepare('SELECT started_at FROM sessions WHERE id=?').bind(sid).first()).started_at, realStart, 'started_at is not reset');
	assert.equal((await env.DB.prepare("SELECT detail FROM events WHERE session_id=? AND type='session_resume'").bind(sid).first()).detail, '1', 'the resume records the 1 s already played');
	assert.equal(again.data.prior.length, 1);
	assert.deepEqual(again.data.questions.map((q) => q.id), first.data.questions.slice(1).map((q) => q.id), 'only the balls not yet played');
	assert.equal((await call('kid', 'POST', `/api/session/${first.data.session.id}/answer`, { question_id: q0.id, given: '2', time_ms: 1000 })).status, 409, 'a marked answer cannot be changed');
	for (const q of again.data.questions) await call('kid', 'POST', `/api/session/${again.data.session.id}/answer`, { question_id: q.id, given: '1', time_ms: 1000 });
	const fin = (await call('kid', 'POST', `/api/session/${again.data.session.id}/finish`, {})).data;
	assert.equal(fin.session.total, total, 'the finished innings covers every ball');
	assert.ok(fin.session.duration_s >= 1 && fin.session.duration_s < 60, `the day's break is not counted as play (${fin.session.duration_s} s)`);
	assert.equal(fin.session.started_at, realStart, 'finish keeps the original start');
	assert.equal((await slot()).status, 'done');
	assert.equal((await call('kid', 'POST', '/api/session/start', { week: 11, slot: 'nets1' })).status, 409, 'a finished mission is final');
	await call('parent', 'DELETE', '/api/parent/plan/11');
}

// working days: only a day with a playable mission counts. Toss (before-check) has no questions in week 19, so its day does not.
{
	const far = addDay(t0, 400); // clear of every other test week
	const rules = async () => (await workdayRules(env.DB, 1)).off;
	assert.equal((await rules())(far), 'nothing scheduled', 'nothing published: not a working day');
	assert.equal((await call('parent', 'POST', '/api/parent/plan/19/publish', { days: { nets1: far, nets2: addDay(far, 1), nets3: addDay(far, 2), puzzle: addDay(far, 3), toss: addDay(far, 4), match: addDay(far, 5), over: addDay(far, 6) } })).status, 200);
	const off = await rules();
	assert.equal(off(far), null, 'a playable mission makes it a working day');
	assert.equal(off(addDay(far, 4)), 'nothing scheduled', 'a slot with no questions is not playable');
	assert.equal(off(addDay(far, 9)), 'nothing scheduled', 'a day with no slot is off');
	assert.equal((await call('parent', 'POST', '/api/parent/holidays', { day: far, note: 'x' })).status, 200);
	assert.ok(String((await rules())(far)).startsWith('holiday'), 'a holiday wins');
	env.DB.exec(`DELETE FROM holidays WHERE day = '${far}'; DELETE FROM week_slots WHERE week = 19`);
}

// Due today on the parent overview: today's missions, an empty one today, unpublished or empty weeks, and what is owed
{
	const far = addDay(t0, 500);
	const w = (week, start, published, questions) => ({
		week, topic: `T${week}`, start, published, questions,
	});
	const warn = (args) => dueWarnings({
		today: far, missions: [], owed: 0, weeks: [], ...args,
	}).map((x) => x.type);
	assert.deepEqual(warn({}), [], 'nothing to warn about');
	assert.deepEqual(warn({ missions: [{ status: 'na', week: 9, slot: 'match', label: 'Match', kind: 'worksheet' }, { status: 'open', week: 9, slot: 'nets1' }] }), ['empty']);
	assert.deepEqual(warn({ weeks: [w(9, addDay(far, -2), true, 30), w(10, addDay(far, 5), false, 0)] }), [], 'next week is too far off to warn about');
	assert.deepEqual(warn({ weeks: [w(9, addDay(far, -4), true, 30), w(10, addDay(far, 3), false, 0)] }), ['unpublished', 'no-questions'], 'next week starts within 3 days');
	assert.deepEqual(warn({ weeks: [w(9, addDay(far, -1), false, 30)] }), ['unpublished'], 'this week is always checked');
	assert.deepEqual(warn({ owed: 2 }), ['owed']);
	// the overview part: a Match today with no worksheet shows as due and empty
	assert.equal((await call('parent', 'POST', '/api/parent/plan/9/publish', { days: { match: t0, toss: addDay(t0, 1), over: addDay(t0, 2) } })).status, 200);
	const d = (await call('parent', 'GET', '/api/parent/overview/today')).data.dueToday;
	assert.equal(d.today, t0);
	assert.ok(d.missions.some((m) => m.week === 9 && m.slot === 'match' && m.status === 'na'));
	assert.ok(d.warnings.some((x) => x.type === 'empty' && x.week === 9 && x.slot === 'match'));
	assert.ok(d.weeks.length >= 1 && d.weeks.every((x) => 'published' in x && 'questions' in x));
	await call('parent', 'DELETE', '/api/parent/plan/9');
}

{ // GET /plan/0 is the current week and carries the week picker, so the plan tab needs nothing else
	const cur = (await call('parent', 'GET', '/api/parent/settings')).data.week;
	const p0 = (await call('parent', 'GET', '/api/parent/plan/0')).data;
	assert.equal(p0.week, cur);
	assert.equal(p0.weeks.length, 19);
	assert.deepEqual(p0.weeks[cur - 1], { week: cur, topic: p0.weeks[cur - 1].topic });
	assert.equal((await call('parent', 'DELETE', '/api/parent/plan/0')).status, 400, 'week 0 only means "current" for a read');
}

console.log('ALL PLAN TESTS PASSED');
