// Late page loads on the parent dashboard (issue #82): node test/parent-stale.test.mjs
// A section's data that arrives after the parent has moved to another tab (or another week) must not draw over it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register('./helpers/public-loader.mjs', import.meta.url);
const el = () => ({ innerHTML: '', textContent: '', querySelector: () => null, querySelectorAll: () => [] });
const els = { main: el(), tabs: el() };
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = { getElementById: (id) => els[id] || null };
globalThis.window = { location: { hash: '#errors', pathname: '/parent' } };
const { begin, ctx, Stale } = await import('../public/js/parent/state.js');

const later = () => { let done; const p = new Promise((r) => { done = r; }); return [p, done]; };
const go = (hash) => { window.location.hash = hash; ctx.nav += 1; }; // what route() does on a hashchange

// the page still on screen gets its data
go('#errors');
let live = begin('errors');
assert.match(els.tabs.innerHTML, /href="#errors" aria-current="page"/, 'begin marks the tab at once');
assert.deepEqual(await live(Promise.resolve([1, 2])), [1, 2]);

// Notebook -> Calendar -> Notebook: the calendar's late answer is dropped
go('#calendar');
const cal = begin('calendar');
const [calData, calDone] = later();
const calLoad = cal(calData);
go('#errors');
live = begin('errors');
assert.deepEqual(await live(Promise.resolve(['notebook'])), ['notebook']);
calDone({ days: [] });
await assert.rejects(calLoad, (e) => e instanceof Stale && e.stale === true, 'late calendar load is stale');

// same tab, another week: plan/3 answering after plan/4 was opened is dropped too
go('#plan/3');
const p3 = begin('plan');
const [d3, done3] = later();
const load3 = p3(d3);
go('#plan/4');
const p4 = begin('plan');
done3({ week: 3 });
await assert.rejects(load3, Stale);
assert.deepEqual(await p4(Promise.resolve({ week: 4 })), { week: 4 });

// a section reloaded after a save, when the parent has meanwhile moved to another tab
go('#settings');
const again = begin('family'); // e.g. family() called by an Approve button's handler
await assert.rejects(again(Promise.resolve([])), Stale);

// a load that fails still reports its own error while its page is on screen
go('#daily');
live = begin('daily');
await assert.rejects(live(Promise.reject(new Error('offline'))), /offline/);

// every section that loads data goes through begin/live, and route drops stale answers and errors
const src = (f) => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
for (const [file, names] of Object.entries({
	'parent/calendar.js': ['calendar'], 'parent/daily.js': ['daily'], 'parent/errors.js': ['errors'], 'parent/family.js': ['family', 'settings'],
	'parent/history.js': ['activity', 'sessions'], 'parent/plan.js': ['plan'], 'parent/questions.js': ['questions'], 'parent/worksheets.js': ['worksheets'],
})) {
	const s = src(file);
	for (const n of names) assert.match(s, new RegExp(`begin\\('${n}'\\)`), `${file} begins ${n}`);
	assert.ok((s.match(/await live\(/g) || []).length >= names.length, `${file}: its page loads are wrapped in live()`);
	assert.doesNotMatch(s, /renderTabs\('[a-z]+'\);\n\tconst [^\n]*await api\(/, `${file}: no page load left outside live()`);
}
const route = src('parent.js');
assert.match(route, /const nav = \+\+ctx\.nav/);
assert.match(route, /if \(e\.stale \|\| nav !== ctx\.nav\) return;/);
assert.match(route, /unhandledrejection/);
assert.match(src('parent/overview.js'), /if \(!root\.isConnected\) return;/, 'a late overview part leaves the tabs alone');

console.log('parent stale-load tests passed');
