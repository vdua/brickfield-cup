// Activity tab (issue #60): repeated app opens on one line, parent sign-ins apart, days with no innings flagged.
// node test/activity-list.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/public-loader.mjs', import.meta.url);
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = { getElementById: () => null };
globalThis.window = { location: { hash: '', pathname: '/parent' } };
const { activityHtml, foldOpens } = await import('../public/js/parent/activity-list.js');

const at = (day, t) => `${day}T${t}:00.000Z`; // UTC; India time is +5:30
// newest first, as /api/parent/events returns them
const events = [
	// Dec 30: played
	{ type: 'session_end', detail: '5/6', session_id: 7, created_at: at('2026-12-30', '12:20') },
	{ type: 'session_start', detail: 'practice', session_id: 7, created_at: at('2026-12-30', '12:05') },
	{ type: 'app_open', detail: 'mobile', created_at: at('2026-12-30', '12:04') },
	{ type: 'login', detail: 'parent', created_at: at('2026-12-30', '11:00') },
	{ type: 'app_open', detail: 'mobile', created_at: at('2026-12-30', '10:40') },
	{ type: 'app_open', detail: 'mobile', created_at: at('2026-12-30', '10:35') },
	{ type: 'app_open', detail: 'mobile', created_at: at('2026-12-30', '10:30') },
	// Dec 29: opened, no innings
	{ type: 'app_open', detail: 'desktop', created_at: at('2026-12-29', '09:10') },
	{ type: 'login', detail: 'kid', created_at: at('2026-12-29', '09:09') },
	{ type: 'login_fail', detail: 'parent', created_at: at('2026-12-29', '08:00') },
];

// folding: the three opens at 16:00-16:10 IST become one row (the parent login between them and the 17:34 open is taken out first)
const rows = foldOpens(events.filter((e) => e.detail !== 'parent'));
assert.equal(rows.filter((r) => r.open).length, 2, 'Dec 30 opens fold into one row, Dec 29 has its own');
assert.equal(rows.find((r) => r.open)?.open, 4, 'four opens on the same device in a row (the parent login no longer splits them)');

const h = activityHtml(events);
assert.match(h, /Opened the app 4 times on mobile/);
assert.match(h, /<time>16:00–17:34<\/time>/, 'the folded row shows the first and last time, India time');
assert.doesNotMatch(h.split('<details')[0], /parent/, "parent sign-ins are not in the kid's timeline");
assert.match(h, /<summary>Parent sign-ins \(2\)<\/summary>/);
assert.match(h, /Wrong PIN tried \(parent\)/);
const days = h.split('<details class="act-day"').slice(1);
assert.equal(days.length, 2);
assert.doesNotMatch(days[0], /no innings/, 'a day with an innings is not flagged');
assert.match(days[1], /Opened the app, no innings/, 'a day with an app open and no innings is flagged');
assert.match(days[1], /Signed in and opened the app on desktop/, 'a sign-in just before an app open joins it');
assert.match(days[0], /<time>17:35–17:50<\/time><span><a href="#sessions\/7">Practice · 5\/6 correct · 15 min<\/a>/, 'start and finish of one innings are one line');
assert.equal((days[0].match(/class="tl"/g) || []).length, 2, 'Dec 30: the innings and the folded app opens');
assert.match(activityHtml([]), /Nothing yet/);

// each day folds to a summary line: newest open, the rest closed, days after the 7th under "Older days"
const { daySummary } = await import('../public/js/parent/activity-list.js');
assert.match(days[0], /^ open><summary class="tl-day">[^<]* · 1 innings, 15 min<\/summary>/, 'Dec 30 is open, with its summary');
assert.match(days[1], /^><summary class="tl-day">[^<]* · no innings <span class="pill mid">Opened the app, no innings<\/span><\/summary>/, 'Dec 29 starts closed');
const many = [];
for (let d = 20; d >= 1; d--) {
	const day = `2026-12-${String(d).padStart(2, '0')}`;
	many.push({ type: 'session_end', detail: '4/4', session_id: d * 10 + 1, created_at: at(day, '10:20') }, { type: 'session_start', detail: 'practice', session_id: d * 10 + 1, created_at: at(day, '10:00') });
	many.push({ type: 'session_end', detail: '2/4', session_id: d * 10, created_at: at(day, '09:10') }, { type: 'session_start', detail: 'revision', session_id: d * 10, created_at: at(day, '09:00') });
}
const mh = activityHtml(many);
const top = mh.split('<details class="act-older">')[0];
assert.equal((top.match(/<details class="act-day"/g) || []).length, 7, 'the 7 newest days show');
assert.match(mh, /<details class="act-older"><summary>Older days \(13\)<\/summary>/);
assert.equal((mh.match(/<details class="act-day" open>/g) || []).length, 1, 'only the newest day starts open');
assert.match(top, /20 Dec · 2 innings, 30 min/);
assert.equal(daySummary([{ type: 'session_start', session_id: 1, created_at: at('2026-12-01', '10:00') }]), '1 innings', 'an unfinished innings counts, with no minutes');
assert.equal(daySummary([{ type: 'app_open', detail: 'mobile', created_at: at('2026-12-01', '10:00') }]), 'no innings');

// one innings with switching away, an early exit, an unfinished one, offline and paper sheets
const { inningsText } = await import('../public/js/parent/activity-list.js');
const ev = (type, detail, t) => ({ type, detail, session_id: 9, created_at: at('2026-12-31', t) });
assert.equal(inningsText([ev('session_end', '3/4', '10:07'), ev('page_visible', 'away 20s', '10:04'), ev('page_hidden', 'ball 2', '10:03'), ev('page_visible', 'away 5s', '10:02'), ev('page_hidden', 'ball 1', '10:01'), ev('session_start', 'revision', '10:00')]),
	'Replay (mistakes) · 3/4 correct · 7 min · switched away twice');
assert.equal(inningsText([ev('session_quit', 'after 2 balls', '10:03'), ev('session_start', 'practice', '10:00')]), 'Practice · retired early');
assert.equal(inningsText([ev('page_hidden', 'ball 1', '10:01'), ev('session_start', 'puzzle', '10:00')]), 'Puzzles · not finished · switched away once');
assert.equal(inningsText([ev('session_end', '46/50 paper', '10:40'), ev('session_start', 'worksheet', '10:00')]), 'Worksheet · 46/50 correct (paper) · 40 min');
assert.equal(inningsText([ev('session_end', '5/6', '10:05'), ev('session_start', 'practice offline', '10:00')]), 'Practice · 5/6 correct · 5 min · played offline');
assert.equal(inningsText([ev('session_end', '8/12 extra', '10:30'), ev('session_start', 'extra worksheet', '10:00')]), 'Extra worksheet · 8/12 correct · 30 min');

// wrong PINs in a row fold with a count
const fails = activityHtml([
	{ type: 'app_open', detail: 'mobile', created_at: at('2026-12-31', '04:00') },
	{ type: 'login', detail: 'kid', created_at: at('2026-12-31', '03:59') },
	{ type: 'login_fail', detail: 'kid', created_at: at('2026-12-31', '03:58') },
	{ type: 'login_fail', detail: 'kid', created_at: at('2026-12-31', '03:57') },
]);
assert.match(fails, /<time>09:27–09:28<\/time><span>Wrong PIN tried 2 times \(kid\)<\/span>/);
assert.match(fails, /Signed in and opened the app on mobile/);
console.log('activity list tests passed');

// an innings retired and resumed later (#22): its minutes are the time played, not the break; it says it carried on
{
	const { inningsText, daySummary } = await import(new URL('../public/js/parent/activity-list.js', import.meta.url));
	const ev = [
		{ type: 'session_end', detail: '4/4', session_id: 9, created_at: '2026-12-02T10:05:00Z' },
		{ type: 'session_resume', detail: '180', session_id: 9, created_at: '2026-12-02T10:00:00Z' },
		{ type: 'session_start', detail: 'practice', session_id: 9, created_at: '2026-12-01T10:00:00Z' },
	];
	const t = inningsText(ev);
	assert.match(t, /8 min/, t);
	assert.match(t, /carried on after retiring/, t);
	assert.equal(daySummary(ev.slice(0, 2)), '1 innings, 8 min');
}
