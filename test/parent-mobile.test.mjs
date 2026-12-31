// Phone-first parent dashboard: node test/parent-mobile.test.mjs
// Checks the bottom tab bar and More sheet keep every section reachable, the tracker's phone cards (from the real
// API's overview data), and that the page, CSS and modules carry what the phone layout and dark mode need.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { register } from 'node:module';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';

register('./helpers/public-loader.mjs', import.meta.url);
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = { getElementById: () => null };
globalThis.window = { location: { pathname: '/parent', href: '/parent' } };

const pub = (p) => readFileSync(new URL(`../public${p}`, import.meta.url), 'utf8');
const { SECTIONS, BAR, topTabsHtml, barHtml, sheetHtml, sectionTitle } = await import('../public/js/parent/nav.js');
const { trackerHtml } = await import('../public/js/parent/overview-tiles.js');

// ---- navigation: all 11 sections, each reachable from the bar or the More sheet, exactly once
const keys = SECTIONS.map((s) => s[0]);
assert.equal(keys.length, 11);
for (const route of ['overview', 'plan', 'calendar', 'activity', 'daily', 'sessions', 'worksheets', 'errors', 'questions', 'family', 'settings']) {
	assert.ok(keys.includes(route), `${route} is a section`);
	assert.match(pub('/js/parent.js'), new RegExp(`name === '${route}'|await overview\\(\\)`), `${route} has a route`);
}
const hrefs = (html) => [...html.matchAll(/href="#([a-z]+)"/g)].map((m) => m[1]);
assert.deepEqual(hrefs(topTabsHtml('overview', 0)), keys, 'the computer tab row lists every section in order');
const bar = barHtml('overview', 0);
const sheet = sheetHtml('overview', 0);
assert.deepEqual(hrefs(bar), BAR, 'the bar holds the four main sections');
assert.equal(BAR.length, 4);
assert.match(bar, /id="more-open"/, 'the bar ends with More');
assert.deepEqual([...hrefs(bar), ...hrefs(sheet)].sort(), [...keys].sort(), 'bar + More sheet = every section, once each');
assert.match(sheet, /data-act="refresh"/);
assert.match(sheet, /data-act="logout"/, 'log out stays reachable on a phone');

// the current section is marked; a section from the sheet lights up More with its own short name
assert.match(barHtml('plan', 0), /href="#plan" aria-current="page"/);
const fromSheet = barHtml('settings', 0);
assert.doesNotMatch(fromSheet, /href="#[a-z]+" aria-current/);
assert.match(fromSheet, /id="more-open" aria-haspopup="dialog" aria-current="page">.*<span>Settings<\/span>/s);
assert.match(sheetHtml('settings', 0), /href="#settings" aria-current="page"/);
assert.equal(sectionTitle('errors'), 'Error notebook');
assert.equal(sectionTitle('nonsense'), 'Overview');

// waiting reward requests show on the top tab, on More and on the sheet's tile
assert.match(topTabsHtml('overview', 2), /Messages &amp; rewards <span class="dot"|Messages & rewards <span class="dot"/);
assert.match(barHtml('overview', 2), /class="dot"[^>]*>2</);
assert.match(sheetHtml('overview', 2), /href="#family".*class="dot"[^>]*>2</s);
assert.doesNotMatch(barHtml('overview', 0), /class="dot"/);

// ---- weekly tracker: table for computers, cards for phones (this week first, later weeks folded)
const env = makeEnv(':memory:');
const login = await handle(new Request('http://localhost/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'parent', pin: '9999' }) }), env);
const cookie = login.headers.get('set-cookie').split(';')[0];
const get = async (path) => (await handle(new Request(`http://localhost${path}`, { headers: { cookie } }), env)).json();
await handle(new Request('http://localhost/api/parent/settings', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ week_override: '3' }) }), env);
const core = await get('/api/parent/overview/core');
assert.equal(core.week, 3);
assert.equal(core.tracker.length, 19);
// give week 2 a before and after check, so its card has a dumbbell and a gain
core.tracker[1].before = { score: 4, total: 10 };
core.tracker[1].after = { score: 8, total: 10 };
const html = trackerHtml(core);
assert.equal((html.match(/<tr class=/g) || []).length, 19, 'the table still has every week');
const cardList = html.slice(html.indexOf('class="wk-list"'), html.indexOf('</ol>'));
assert.deepEqual([...cardList.matchAll(/<b>W(\d+)<\/b>/g)].map((m) => Number(m[1])), [3, 2, 1], 'cards: this week, then back in time');
assert.match(cardList, /class="wk now"/);
assert.match(cardList, /This week/);
assert.match(cardList, /class="dumbbell up" role="img" aria-label="before-check 40%, after-check 80%"/);
assert.match(cardList, /class="gain up">\+4</);
assert.match(html, /<details class="wk-later"><summary>Weeks 4–19 still to come<\/summary>/);
// a last week with nothing later has no fold
core.week = 19;
assert.doesNotMatch(trackerHtml(core), /wk-later/);

// ---- page, CSS and modules
const page = pub('/parent.html');
assert.match(page, /viewport-fit=cover/, 'the page can use the space around a phone notch');
assert.match(page, /<nav class="bnav" id="bnav"/);
assert.match(page, /<dialog class="sheet" id="more"/);
assert.match(page, /id="section-title"/);
assert.match(page, /name="color-scheme" content="light dark"/);
assert.match(page, /id="logout"/);
const css = pub('/css/parent.css');
assert.match(css, /@media \(max-width: 760px\)/);
assert.match(css, /@media \(prefers-color-scheme: dark\)/);
assert.match(css, /@media \(pointer: coarse\)/);
assert.match(css, /env\(safe-area-inset-bottom/);
assert.match(css, /\.tracker-table \{ display: none; \} \.wk-cards \{ display: block; \}/);
// no fixed colours left in the parent modules (they would not follow dark mode), apart from the mistake palette
for (const f of readdirSync(new URL('../public/js/parent', import.meta.url))) {
	const src = pub(`/js/parent/${f}`).replace(/export const MCOL = \{[^}]*\};/, '');
	assert.doesNotMatch(src, /#[0-9a-f]{6}\b|#fff\b/i, `${f} has no fixed colours`);
}
// the question form's "How" field fits a narrow grid (an inline span of 3 made a third column on phones)
assert.doesNotMatch(pub('/js/parent/questions.js'), /grid-column:\s*span/);
// every plan table folds into mission cards on a phone
assert.equal((pub('/js/parent/plan.js').match(/<table class="plan-t">/g) || []).length, 2);

console.log('parent mobile tests passed');
