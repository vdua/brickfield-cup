// Static check that nothing in lib/api forgets the kid (issue #94): node test/kid-scope-audit.test.mjs
// 1. Every SQL string that reads or writes a per-kid table names kid_id, unless it is keyed by a row id that the
//    code has already looked up for the request's kid (listed in ALLOWED below, with the reason).
// 2. Every call to a function that takes a kid (a parameter named kidId) passes one.
// 3. Every route module that touches per-kid data is handed kidId.
// A new query or function that misses the kid fails here; if it is one of the safe kinds, add it to ALLOWED.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const acorn = require('acorn'); // installed with eslint (through espree)

const DIR = new URL('../lib/api/', import.meta.url);
const files = readdirSync(DIR).filter((f) => f.endsWith('.js')).sort();
const src = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(f, DIR), 'utf8')]));
const ast = Object.fromEntries(files.map((f) => [f, acorn.parse(src[f], { ecmaVersion: 'latest', sourceType: 'module', locations: true })]));
const walk = (node, cb) => {
	if (!node || typeof node.type !== 'string') return;
	cb(node);
	for (const [k, v] of Object.entries(node)) {
		if (k === 'loc') continue; // eslint-disable-line no-continue
		if (Array.isArray(v)) v.forEach((x) => walk(x, cb));
		else if (v && typeof v === 'object') walk(v, cb);
	}
};

const PER_KID = 'sessions|events|badges|rewards|messages|holidays|rest_cancels|daily_bonus|week_slots|guide_status|offline_innings|attempts|worksheet_drafts|all_outs';
const TOUCHES = new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+(${PER_KID})\\b`, 'i');

// file -> SQL fragments that may leave out kid_id, and why
const ALLOWED = {
	'finish.js': [
		['INSERT INTO attempts', 'skipped answers of a session already looked up for the kid'],
		["FROM events WHERE session_id=? AND type='session_resume'", 'events of that session'],
		['FROM attempts WHERE session_id=?', 'answers of that session'],
		['UPDATE sessions SET ended_at', 'that session, by id'],
		['SELECT * FROM sessions WHERE id=?', 'that session re-read after settling'],
	],
	'offline-sync.js': [
		['INSERT INTO attempts', 'answers of the session just created for the kid'],
		['SELECT * FROM sessions WHERE id=?', 'the session just created for the kid'],
		['UPDATE sessions SET ended_at', 'the session just created for the kid'],
		['UPDATE offline_innings SET', 'by client id, claimed for the kid first'],
		['DELETE FROM offline_innings WHERE client_id=?', 'by client id, claimed for the kid first'],
		['SELECT 1 x FROM offline_innings LIMIT 1', 'checks the table exists, reads no rows'],
	],
	'resume.js': [['FROM attempts WHERE session_id=?', 'answers of a session looked up for the kid']],
	'routes-kid.js': [
		['FROM attempts WHERE session_id=? AND question_id=?', 'answers of a session looked up for the kid'],
		['INSERT INTO attempts', 'answer to a session looked up for the kid'],
		['UPDATE attempts SET mistake=?', 'an answer looked up (joined to sessions) for the kid'],
		['UPDATE messages SET', 'a message looked up for the kid'],
		["UPDATE rewards SET status='requested'", 'a reward looked up for the kid'],
	],
	'routes-parent.js': [
		['FROM attempts a JOIN questions q ON q.id=a.question_id WHERE a.session_id=?', 'answers of a session looked up for the kid'],
		['UPDATE rewards SET status=?', 'a reward looked up for the kid'],
		['SELECT id FROM sessions WHERE worksheet_id=? LIMIT 1', 'shared worksheet: no question import once any kid has sat it'],
	],
	'streak.js': [['INSERT OR IGNORE INTO all_outs', 'all outs of a session already scoped to the kid']],
	'worksheet-play.js': [
		['SELECT * FROM sessions WHERE id=?', 'the session just created for the kid'],
		['INSERT INTO attempts', 'answers of a session looked up for the kid'],
		['DELETE FROM worksheet_drafts WHERE session_id=?', 'draft of a session looked up for the kid'],
		['INSERT INTO worksheet_drafts', 'draft of a session looked up for the kid'],
		['SELECT answers FROM worksheet_drafts WHERE session_id=?', 'draft of a session looked up for the kid'],
	],
	'extra-sheets.js': [
		['SELECT * FROM sessions WHERE id=?', 'the session just created for the kid'],
		['INSERT INTO attempts', 'answers of a session looked up for the kid'],
		['UPDATE sessions SET ended_at', 'a session looked up for the kid'],
		['DELETE FROM worksheet_drafts WHERE session_id=?', 'draft of a session looked up for the kid'],
	],
	'worksheets.js': [
		['SELECT id FROM sessions WHERE worksheet_id=? AND ended_at IS NOT NULL', 'shared worksheet: no edits once any kid has handed it in'],
		['SELECT id FROM sessions WHERE worksheet_id=? LIMIT 1', 'shared worksheet: no date move once any kid has started it'],
		['UPDATE sessions SET source=? WHERE worksheet_id=?', 'shared worksheet: every open sitting follows its mode'],
		['FROM sessions WHERE worksheet_id=?', 'shared worksheet: no question import once any kid has sat it'],
	],
};

// the text of top-level `const NAME = '...'` or `...` in a file, so templates like `${HIS}` can be read through
function constants(f) {
	const out = {};
	for (const n of ast[f].body) {
		const decl = n.type === 'ExportNamedDeclaration' ? n.declaration : n;
		if (decl?.type !== 'VariableDeclaration') continue; // eslint-disable-line no-continue
		for (const d of decl.declarations) {
			if (d.id.type === 'Identifier' && d.init && ['Literal', 'TemplateLiteral'].includes(d.init.type)) out[d.id.name] = src[f].slice(d.init.start, d.init.end);
		}
	}
	return out;
}

// 1. SQL
const unscoped = [];
for (const f of files) {
	const consts = constants(f);
	walk(ast[f], (n) => {
		let text = null;
		if (n.type === 'Literal' && typeof n.value === 'string') text = n.value;
		if (n.type === 'TemplateLiteral') {
			text = n.quasis.map((q, i) => q.value.cooked + (n.expressions[i]
				? (n.expressions[i].type === 'Identifier' && consts[n.expressions[i].name]) || '${}'
				: '')).join('');
		}
		if (!text || !/\b(SELECT|INSERT|UPDATE|DELETE)\b/.test(text) || !TOUCHES.test(text) || /kid_id/.test(text)) return;
		const flat = text.replace(/\s+/g, ' ');
		if ((ALLOWED[f] || []).some(([frag]) => flat.includes(frag))) return;
		unscoped.push(`${f}:${n.loc.start.line}: ${flat.slice(0, 160)}`);
	});
}
assert.deepEqual(unscoped, [], `per-kid SQL without kid_id:\n${unscoped.join('\n')}`);

// 2. calls to functions that take a kid pass one
const pname = (p) => {
	if (p.type === 'Identifier') return p.name;
	if (p.type === 'AssignmentPattern') return pname(p.left);
	if (p.type === 'ObjectPattern') return `{${p.properties.map((q) => pname(q.value || q.argument)).join(',')}}`;
	return p.type === 'RestElement' ? `...${pname(p.argument)}` : '?';
};
const takesKid = {}; // name -> index of its kidId parameter
for (const f of files) {
	walk(ast[f], (n) => {
		let fn = null;
		if (n.type === 'FunctionDeclaration' && n.id) fn = { name: n.id.name, params: n.params };
		const arrow = n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && /Function/.test(n.init?.type || '');
		if (arrow) fn = { name: n.id.name, params: n.init.params };
		if (!fn) return;
		const { name, params } = fn;
		const idx = params.map(pname).findIndex((p) => p === 'kidId');
		if (idx >= 0) takesKid[name] = idx;
	});
}
assert.ok(Object.keys(takesKid).length > 40, 'found the kid-taking functions');
const badCalls = [];
const seen = [];
for (const f of files) {
	walk(ast[f], (n) => {
		if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || !(n.callee.name in takesKid)) return;
		seen.push(n.callee.name);
		const arg = n.arguments[takesKid[n.callee.name]];
		const text = arg ? src[f].slice(arg.start, arg.end) : '';
		if (!/kid/i.test(text)) badCalls.push(`${f}:${n.loc.start.line}: ${n.callee.name}(${n.arguments.map((a) => src[f].slice(a.start, a.end)).join(', ')})`);
	});
}
const calls = seen.length;
assert.ok(calls > 100, 'found the calls');
assert.deepEqual(badCalls, [], `calls that don't pass the kid:\n${badCalls.join('\n')}`);

// 3. route modules called with an object get kidId, except those that only touch shared content
// publicRoutes (login.js, setup.js) runs before anyone is signed in, so there is no request kid yet: the only per-kid
// row it writes is the login event, with the kid that login opens on (checked by part 1 like any other SQL).
const SHARED_ONLY = ['worksheetParentRoutes', 'twinParentRoutes', 'contentParentRoutes', 'publicRoutes'];
const missingKid = [];
for (const f of ['routes-kid.js', 'routes-parent.js', 'index.js']) {
	walk(ast[f], (n) => {
		if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || !/Routes$/.test(n.callee.name)) return;
		if (SHARED_ONLY.includes(n.callee.name)) return;
		const a = n.arguments[0];
		const ok = a?.type === 'Identifier' ? a.name === 'ctx' : a?.type === 'ObjectExpression' && a.properties.some((p) => p.key?.name === 'kidId');
		if (!ok) missingKid.push(`${f}:${n.loc.start.line}: ${n.callee.name}`);
	});
}
assert.deepEqual(missingKid, [], `route modules not given kidId:\n${missingKid.join('\n')}`);
// and those shared-only modules really don't touch per-kid tables except the allowed worksheet guards
for (const f of ['twins.js', 'content-md.js']) {
	const mod = src[f];
	const fnStart = mod.indexOf(f === 'twins.js' ? 'export async function twinParentRoutes' : 'export async function contentParentRoutes');
	assert.ok(fnStart >= 0, `${f} route found`);
	assert.doesNotMatch(mod.slice(fnStart), new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+(${PER_KID})\\b`), `${f} routes touch only shared content`);
}
console.log(`kid scope audit passed (${Object.keys(takesKid).length} kid-taking functions, ${calls} calls)`);
