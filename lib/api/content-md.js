// One week of content (bank questions, twins, worksheets) rendered from D1 as readable markdown, for writing and
// reviewing content outside the public repo (issue #101). scripts/content-md-to-json.mjs turns it back into import JSON;
// the format is described in docs/content-markdown.md. Parsing stays out of lib/ on purpose.
import { all, fail } from './util.js';
import { ROADMAP } from '../content.js';

// Bank sections in the order a week is played; a kind not listed here would follow, sorted by name.
export const KIND_ORDER = ['diagnostic', 'before', 'practice', 'puzzle', 'after', 'mock'];
const MAX_ROWS = 2000; // a week holds a few dozen; this only keeps the query bounded
const FIELD_RE = /^- (Options|Answer|Method):/;

const letter = (i) => String.fromCharCode(65 + i);

// A prompt or method line that could be read as markup gets a leading backslash; the parser drops one.
const escLine = (line) => (/^(#|\\|<!--)/.test(line) || FIELD_RE.test(line) ? `\\${line}` : line);
const escText = (text) => String(text ?? '').split(/\r?\n/).map(escLine).join('\n');

const parseOptions = (raw) => {
	try {
		const o = raw ? JSON.parse(raw) : null;
		return Array.isArray(o) ? o : null;
	} catch { return null; }
};

// The body of one question (everything under its heading): id comment, prompt, options, answer, method.
function questionBody(q) {
	const out = [`<!-- id: ${q.id} -->`, escText(q.prompt)];
	const opts = parseOptions(q.options);
	if (opts) {
		out.push('- Options:', ...opts.map((o, i) => `  - ${letter(i)}) ${String(o).replace(/\r?\n/g, ' ')}`));
		const i = Number(q.answer);
		out.push(`- Answer: ${Number.isInteger(i) && i >= 0 && i < opts.length ? `${letter(i)}) ${String(opts[i]).replace(/\r?\n/g, ' ')}` : q.answer}`);
	} else {
		out.push(`- Answer: ${String(q.answer).replace(/\r?\n/g, ' ')}`);
	}
	if (String(q.method ?? '').trim()) {
		const [first, ...rest] = escText(q.method).split('\n');
		out.push(`- Method: ${first}`, ...rest);
	}
	return out.join('\n');
}

const heading = (label, q) => `${label} · ${q.topic} · difficulty ${q.difficulty}`;

// A question and, right under it, its twins.
function questionBlock(q, n, twinsOf) {
	const parts = [`### ${heading(`Q${n}`, q)}\n${questionBody(q)}`];
	for (const t of twinsOf.get(q.id) || []) parts.push(`#### ${heading('Twin', t)}\n${questionBody(t)}`);
	return parts.join('\n\n');
}

const section = (title, qs, twinsOf) => [`## ${title}`, ...qs.map((q, i) => questionBlock(q, i + 1, twinsOf))].join('\n\n');

function worksheetMeta(w) {
	const table = w.runs_table ? Object.entries(JSON.parse(w.runs_table)).map(([d, r]) => `${d}=${r}`).join(', ') : '';
	return [
		`<!-- id: ${w.id} -->`,
		`- Set date: ${w.set_date}`,
		`- Mode: ${w.mode}`,
		`- Time limit: ${w.time_limit_min ? `${w.time_limit_min} min` : 'none'}`,
		`- Extra: ${w.extra ? 'yes' : 'no'}`,
		...(table ? [`- Runs table: ${table}`] : []),
	].join('\n');
}

export const weekTitle = (week) => {
	if (week === 0) return 'Week 0: any week';
	const r = ROADMAP.find((x) => x.week === week);
	return r ? `Week ${week}: ${r.topic}` : `Week ${week}`;
};

// Renders week `week` as markdown.
export async function weekMarkdown(db, week) {
	const bank = await all(db, `SELECT * FROM questions WHERE active=1 AND week=? AND worksheet_id IS NULL
    AND kind NOT IN ('twin', 'worksheet') ORDER BY id LIMIT ?`, week, MAX_ROWS);
	const sheets = await all(db, 'SELECT * FROM worksheets WHERE active=1 AND week=? ORDER BY set_date, id LIMIT 50', week);
	const sheetQs = sheets.length ? await all(db, `SELECT * FROM questions WHERE active=1 AND worksheet_id IN
    (${sheets.map(() => '?').join(',')}) AND kind != 'twin' ORDER BY id LIMIT ?`, ...sheets.map((w) => w.id), MAX_ROWS) : [];
	const originals = [...bank, ...sheetQs];
	const shown = new Set(originals.map((q) => q.id));
	// twins of this week's questions go under their original; a twin filed under this week whose original is gone
	// (unlinked or inactive) is listed on its own so it is not lost
	const twins = await all(db, `SELECT t.*, o.id orig_live FROM questions t LEFT JOIN questions o ON o.id=t.twin_of AND o.active=1
    WHERE t.active=1 AND t.kind='twin' AND (t.week=? OR o.week=?) ORDER BY t.id LIMIT ?`, week, week, MAX_ROWS);
	const twinsOf = new Map();
	const loose = [];
	for (const t of twins) {
		if (shown.has(t.twin_of)) twinsOf.set(t.twin_of, [...(twinsOf.get(t.twin_of) || []), t]);
		else if (!t.orig_live && t.week === week) loose.push(t);
	}

	const kinds = [...new Set(bank.map((q) => q.kind))].sort((a, b) => {
		const [x, y] = [KIND_ORDER.indexOf(a), KIND_ORDER.indexOf(b)];
		return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || a.localeCompare(b);
	});
	const parts = [`# ${weekTitle(week)}`];
	for (const k of kinds) parts.push(section(k, bank.filter((q) => q.kind === k), twinsOf));
	if (loose.length) parts.push(section('twin', loose, twinsOf)); // no original shown: imported as plain questions
	for (const w of sheets) {
		const qs = sheetQs.filter((q) => q.worksheet_id === w.id);
		parts.push([`## Worksheet: ${w.title}\n${worksheetMeta(w)}`, ...qs.map((q, i) => questionBlock(q, i + 1, twinsOf))].join('\n\n'));
	}
	return `${parts.join('\n\n')}\n`;
}

// GET /api/parent/content/week/:n.md. Parent login for now; moves to /api/admin/ once the admin role (#96) exists.
export async function contentParentRoutes({ db, method, seg }) {
	if (seg[1] !== 'content' || seg[2] !== 'week' || method !== 'GET') return null;
	const m = /^(\d{1,3})\.md$/.exec(seg[3] || '');
	if (!m || seg[4]) return fail(400, 'Ask for /api/parent/content/week/<number>.md');
	const week = Number(m[1]);
	return new Response(await weekMarkdown(db, week), {
		headers: {
			'content-type': 'text/markdown; charset=utf-8',
			'content-disposition': `inline; filename="week-${String(week).padStart(2, '0')}.md"`,
			'cache-control': 'no-store',
		},
	});
}
