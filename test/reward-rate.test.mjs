// Reward prices in weeks of runs (issue #63): node test/reward-rate.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';
import { earnRate } from '../lib/api/earn-rate.js';

register('./helpers/public-loader.mjs', import.meta.url);
const { weeksText, priceHint } = await import('../public/js/parent/reward-weeks.js');

// ---- API: the last 4 weeks' runs (innings + byes - all-out penalties, extra worksheets left out), per week
const env = makeEnv(':memory:');
const sql = env.DB.db;
const now = new Date().toISOString();
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
const add = (runs, d, extra = 0) => Number(sql.prepare("INSERT INTO sessions(kind, week, question_ids, started_at, ended_at, runs, extra) VALUES ('practice', 1, '[]', ?, ?, ?, ?)").run(ago(d), ago(d), runs, extra).lastInsertRowid);
add(100, 2);
add(60, 10);
const outId = add(40, 20);
add(500, 35); // older than 4 weeks: left out
add(300, 3, 1); // extra worksheet: counts for nothing, as in the totals
add(999, 1); sql.prepare('UPDATE sessions SET ended_at=NULL WHERE runs=999').run(); // unfinished: left out
sql.prepare('INSERT INTO daily_bonus(day, runs, created_at) VALUES (?, ?, ?)').run(ago(2).slice(0, 10), 12, now);
sql.prepare('INSERT INTO all_outs(session_id, outs, runs, created_at) VALUES (?, 1, ?, ?)').run(outId, 8, ago(20));
const rate = await earnRate(env.DB, 1);
assert.equal(rate.weeks, 4);
assert.equal(rate.typicalWeek, Math.round((100 + 60 + 40 + 12 - 8) / 4), 'about 51 runs a week');
assert.ok(rate.maxWeek === null || rate.maxWeek > 0, 'this week\'s maximum, or null when the week has no questions');

// the route, parent only
const login = await handle(new Request('http://localhost/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'parent', pin: '9999' }) }), env);
const cookie = login.headers.get('set-cookie').split(';')[0];
const r = await handle(new Request('http://localhost/api/parent/rewards/rate', { headers: { cookie } }), env);
assert.equal(r.status, 200);
assert.equal((await r.json()).typicalWeek, rate.typicalWeek);
assert.equal((await handle(new Request('http://localhost/api/parent/rewards/rate'), env)).status, 401);
assert.ok(Array.isArray(await (await handle(new Request('http://localhost/api/parent/rewards', { headers: { cookie } }), env)).json()), 'the reward list is unchanged');

// ---- wording
const R = { typicalWeek: 50, maxWeek: 127, weeks: 4 };
assert.equal(weeksText(150, R), 'about 3 weeks at their usual pace (1 perfect week)');
assert.equal(weeksText(40, R), 'under a week at their usual pace (1 perfect week)');
assert.equal(weeksText(600, R), 'about 3 months at their usual pace (5 perfect weeks)');
assert.equal(weeksText(1500, R), 'about 7 months at their usual pace (12 perfect weeks)');
assert.equal(weeksText(300, { typicalWeek: 50, maxWeek: null, weeks: 4 }), 'about 6 weeks at their usual pace');
assert.equal(weeksText(300, { typicalWeek: 0, maxWeek: 127, weeks: 4 }), '', 'no rate yet: say nothing');
assert.equal(weeksText(300, null), '');
assert.match(priceHint(R), /about 50 runs a week\. A perfect week this week is up to 127 runs\. A small treat for one good week: about 50 runs\. A bigger prize for a month of steady play: about 200 runs\./);
assert.doesNotMatch(priceHint({ typicalWeek: 47, maxWeek: null, weeks: 4 }), /perfect week/);
assert.match(priceHint({ typicalWeek: 47, maxWeek: null, weeks: 4 }), /about 45 runs\. .*about 190 runs\./);
assert.match(priceHint(null), /Once your kid has played/);

// ---- the list: a table for computers and a card per reward for phones
globalThis.sessionStorage = globalThis.sessionStorage || { getItem: () => null, setItem: () => {} };
const { rewardListHtml, weeksShort } = await import('../public/js/parent/reward-list.js');
assert.equal(weeksShort(150, R), 'about 3 weeks (1 perfect week)');
const list = [
	{ id: 1, title: 'Pizza <large>', cost: 600, status: 'available' },
	{ id: 2, title: 'Doritos', cost: 150, status: 'approved', approved_at: '2026-12-05T08:46:00Z' },
	{ id: 3, title: 'Asked for', cost: 100, status: 'requested' },
];
const lh = rewardListHtml(list, R);
const [table, cards] = lh.split('<ul class="reward-cards">');
assert.match(table, /^<table class="reward-table">/);
assert.equal((table.match(/<tr><td>/g) || []).length, 2, 'the table lists the shelf, not the waiting request');
assert.ok(cards, 'cards follow the table');
const cardList = cards.split('<li class="rw">').slice(1);
assert.equal(cardList.length, 2);
assert.match(cardList[0], /<div class="rw-top"><b>Pizza &lt;large&gt;<\/b><span class="pill">In shop<\/span><\/div>/, 'name in bold with its status on the right, escaped');
assert.match(cardList[0], /<div class="rw-sub"><span>600 runs · about 3 months \(5 perfect weeks\)<\/span><button class="btn sm light rw-rm" type="button" data-st="archived" data-id="1"/, 'runs and weeks on the second line, Remove at its end');
assert.match(cardList[1], /<span class="pill good">Given /);
assert.match(cardList[1], /<span>150 runs<\/span><\/div>/, 'a reward already given has no weeks and no Remove');
assert.doesNotMatch(lh, /Asked for/);
assert.match(rewardListHtml([], R), /No rewards yet/);
assert.match(rewardListHtml([{ id: 4, title: 'Pen', cost: 300, status: 'available' }], null), /<span>300 runs<\/span>/, 'no rate yet: just the runs');
console.log('reward rate tests passed');
