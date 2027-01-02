// Issue #101: a week of content rendered from D1 as markdown (parent only), and the script that turns it back into import JSON.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeEnv } from './dev-server.mjs';
import { handle } from '../lib/api.js';
import { mdToJson } from '../scripts/content-md-to-json.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/questions.sample.json', import.meta.url), 'utf8'));
const script = new URL('../scripts/content-md-to-json.mjs', import.meta.url).pathname;

// A fresh DB holding only the fixture (makeEnv seeds the starter bank; it is cleared so no real question is used).
async function freshApp() {
	const env = makeEnv(':memory:');
	env.DB.exec('DELETE FROM questions');
	const cookie = { kid: '', parent: '' };
	const call = async (who, method, path, body) => {
		const r = await handle(new Request(`http://localhost${path}`, {
			method, headers: { 'content-type': 'application/json', cookie: cookie[who] || '' }, body: body ? JSON.stringify(body) : undefined,
		}), env);
		const sc = r.headers.get('set-cookie');
		if (sc && who) [cookie[who]] = sc.split(';');
		const text = await r.text();
		return { status: r.status, type: r.headers.get('content-type'), text, data: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null };
	};
	await call('kid', 'POST', '/api/login', { role: 'kid', pin: '1234' });
	await call('parent', 'POST', '/api/login', { role: 'parent', pin: '9999' });
	return { env, call };
}
const ok = (r) => { assert.equal(r.status, 200, r.text); return r.data; };

// --- load the fixture through the import APIs ---
const { env, call } = await freshApp();
const bank = fixture.questions.filter((q) => q.k !== 'twin');
const twins = fixture.questions.filter((q) => q.k === 'twin');
assert.equal(ok(await call('parent', 'POST', '/api/parent/questions/import', { questions: bank })).imported, bank.length);
assert.equal(ok(await call('parent', 'POST', '/api/parent/questions/twins', { twins })).imported, twins.length);
for (const w of fixture.worksheets) ok(await call('parent', 'POST', '/api/parent/worksheets', w));
// an inactive question never shows
env.DB.db.prepare("INSERT INTO questions(week, kind, topic, difficulty, prompt, answer, active) VALUES (8, 'practice', 'Ratio', 2, 'Deleted one', '1', 0)").run();

// --- access: parent only ---
assert.equal((await call('', 'GET', '/api/parent/content/week/8.md')).status, 401, 'no login');
assert.equal((await call('kid', 'GET', '/api/parent/content/week/8.md')).status, 403, 'kid');
assert.equal((await call('parent', 'GET', '/api/parent/content/week/eight.md')).status, 400);
assert.equal((await call('parent', 'GET', '/api/parent/content/week/8')).status, 400, '.md is required');

// --- the markdown ---
const res = await call('parent', 'GET', '/api/parent/content/week/8.md');
assert.equal(res.status, 200);
assert.equal(res.type, 'text/markdown; charset=utf-8');
const md = res.text;
const id = (prompt) => env.DB.db.prepare('SELECT id FROM questions WHERE prompt=?').get(prompt).id;
const [, practice2, mc] = bank;
assert.ok(md.startsWith('# Week 8: Ratio (before–after)\n'), 'title from the ROADMAP');
assert.ok(md.includes(`## practice\n\n### Q1 · Ratio · difficulty 2\n<!-- id: ${id(practice2.q)} -->\n${practice2.q}\n- Answer: 40\n- Method: 3 parts are 15, so 1 part is 5.\n8 parts are 40.\n`), md);
assert.ok(md.includes(`### Q2 · Ratio · difficulty 3\n<!-- id: ${id(mc.q)} -->\n${mc.q}\n- Options:\n  - A) 3 : 2\n  - B) 2 : 3\n  - C) 9 : 6\n  - D) 1 : 3\n- Answer: B) 2 : 3\n`), md);
assert.ok(md.includes(`- Method: 3 parts are 15, so 1 part is 5.\n8 parts are 40.\n\n#### Twin · Ratio · difficulty 2\n<!-- id: ${id(twins[0].q)} -->\n${twins[0].q}\n`), 'twin right under its original');
assert.ok(md.includes('\\# of legs puzzle'), 'a prompt line that looks like a heading is escaped');
const order = ['## before', '## practice', '## puzzle', '## Worksheet: Ratio Match'].map((h) => md.indexOf(h));
assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), `sections in order: ${order}`);
assert.ok(md.includes('## Worksheet: Ratio Match\n<!-- id: 1 -->\n- Set date: 2027-01-16\n- Mode: paper\n- Time limit: 30 min\n- Extra: no\n- Runs table: 1=2, 2=4, 3=8\n\n### Q1 · Ratio · difficulty 2\n'), md);
assert.ok(!md.includes('Deleted one'), 'inactive questions are left out');
assert.ok(!md.includes('cyclist'), 'other weeks are left out');
assert.ok(!md.includes('## twin') && !md.includes('## worksheet\n'), 'no twin or worksheet bank sections');
const w0 = await call('parent', 'GET', '/api/parent/content/week/0.md');
assert.equal(w0.text, '# Week 0: any week\n', 'week 0 (any week) can be asked for');

// --- round trip: markdown -> JSON matches the fixture ---
const long = (q) => ({
	topic: q.t,
	difficulty: q.d,
	prompt: q.q,
	answer: q.a,
	...(q.o ? { options: q.o } : {}),
	...(q.m ? { method: q.m } : {}),
});
const strip = (o) => { const { id: _id, ...rest } = o; return rest; };
const out = mdToJson(md);
assert.equal(out.week, 8);
const w8 = bank.filter((q) => q.w === 8);
assert.deepEqual(
	out.questions.map(strip).sort((a, b) => a.prompt.localeCompare(b.prompt)),
	w8.map((q) => ({ week: 8, kind: q.k, ...long(q) })).sort((a, b) => a.prompt.localeCompare(b.prompt)),
);
assert.ok(out.questions.every((q) => q.id === id(q.prompt)), 'database ids come back');
assert.deepEqual(out.twins.map(strip), [{ of: twins[0].of, ofk: 'practice', of_id: id(twins[0].of), week: 8, kind: 'twin', ...long(twins[0]) }]);
const [fw] = fixture.worksheets;
assert.deepEqual(strip({ ...out.worksheets[0], questions: out.worksheets[0].questions.map(strip) }), {
	title: fw.title,
	week: 8,
	set_date: fw.set_date,
	mode: fw.mode,
	time_limit_min: fw.time_limit_min,
	extra: false,
	runs_table: fw.runs_table,
	questions: fw.questions.map(long),
	twins: [],
});

// the command line gives the same JSON
const dir = mkdtempSync(join(tmpdir(), 'content-md-'));
try {
	writeFileSync(join(dir, 'week-08.md'), md);
	assert.deepEqual(JSON.parse(execFileSync(process.execPath, [script, join(dir, 'week-08.md')], { encoding: 'utf8' })), out);
} finally { rmSync(dir, { recursive: true, force: true }); }

// --- the JSON imports into another fresh DB and renders the same markdown (ids aside) ---
const b = await freshApp();
ok(await b.call('parent', 'POST', '/api/parent/questions/import', { questions: out.questions }));
assert.equal(ok(await b.call('parent', 'POST', '/api/parent/questions/twins', { twins: out.twins })).imported, 1);
for (const w of out.worksheets) ok(await b.call('parent', 'POST', '/api/parent/worksheets', w));
const noIds = (s) => s.replace(/<!-- id: \d+ -->\n/g, '');
assert.equal(noIds((await b.call('parent', 'GET', '/api/parent/content/week/8.md')).text), noIds(md));

// a twin whose original is gone is listed on its own (under ## twin), and only in its own week
env.DB.db.prepare("INSERT INTO questions(week, kind, topic, difficulty, prompt, answer) VALUES (9, 'twin', 'Speed', 2, 'Unlinked twin', '5')").run();
const md9 = (await call('parent', 'GET', '/api/parent/content/week/9.md')).text;
assert.ok(md9.startsWith('# Week 9: Speed, distance & time\n\n## practice\n'), md9);
assert.ok(md9.includes('## after') && md9.indexOf('## after') < md9.indexOf('## twin\n\n### Q1 · Speed · difficulty 2'), md9);
assert.deepEqual(mdToJson(md9).questions.find((q) => q.kind === 'twin').prompt, 'Unlinked twin');
assert.ok(!md9.includes('#### Twin'));

// --- parser errors name the line ---
assert.throws(() => mdToJson('## practice\n'), /title/);
assert.throws(() => mdToJson('# Week 3: x\n\n## practice\n\n### Q1 · T · difficulty 2\nPrompt\n'), /Answer/);
assert.throws(() => mdToJson('# Week 3: x\n\n## practice\n\n### Q1 · T · difficulty 2\nP\n- Options:\n  - A) 1\n  - B) 2\n- Answer: C) 3\n'), /one of the options/);
assert.throws(() => mdToJson('# Week 3: x\n\n## practice\n\n### Q1 · T · difficulty 2\nP\n- Options:\n  - A) 1\n  - B) 2\n- Answer: B) 3\n'), /not option B/);
// a new question written by hand (no id) parses without one
const fresh = mdToJson('# Week 3: x\n\n## practice\n\n### Q1 · T · difficulty 1\nNew one?\n- Answer: 7\n');
assert.deepEqual(fresh.questions, [{ week: 3, kind: 'practice', topic: 'T', difficulty: 1, prompt: 'New one?', answer: '7' }]);

console.log('content markdown tests passed');
