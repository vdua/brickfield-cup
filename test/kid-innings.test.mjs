// Kid home: labelled "Recent innings" figures (issue #62): node test/kid-innings.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/public-loader.mjs', import.meta.url);
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
const { inningsRowHtml } = await import('../public/js/kid/innings.js');

const r = { kind: 'practice', week: 3, ended_at: '2026-12-30T12:00:00Z', duration_s: 400, runs: 48, wickets: 1, score: 5, total: 6 };
const h = inningsRowHtml(r, 'Nets <practice>');
assert.match(h, /<b>Nets &lt;practice&gt;<\/b>/, 'the name is escaped');
assert.match(h, /<span class="led">48\/1<\/span><small>runs\/wickets<\/small><small>5 of 6 right<\/small>/);
assert.match(h, /aria-label="48 runs for 1 wicket, 5 of 6 right"/);
assert.match(inningsRowHtml({ ...r, runs: 1, wickets: 0, score: 0, total: 6 }, 'Nets'), /aria-label="1 run for 0 wickets, 0 of 6 right"/);
console.log('kid innings tests passed');
