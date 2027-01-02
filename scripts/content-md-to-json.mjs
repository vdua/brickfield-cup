// Turns one week of content markdown (GET /api/parent/content/week/:n.md, format in docs/content-markdown.md) back
// into the JSON the import API takes.  Run: node scripts/content-md-to-json.mjs week-09.md > week-09.json
// Output: { week, questions, twins, worksheets }
//   questions  -> POST /api/parent/questions/import  body { questions }
//   twins      -> POST /api/parent/questions/twins   body { twins } (after the questions, so "of" finds the original)
//   worksheets -> POST /api/parent/worksheets, one body each; a worksheet's own "twins" are sent after it is created,
//                 with "of" set to the new worksheet question's id (the twins API finds bank questions by prompt only)
// Items carry the database "id" from the markdown when it had one, so a later import can tell edits from new questions.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FIELD_RE = /^- (Options|Answer|Method):\s?(.*)$/;
const OPTION_RE = /^ {2}- ([A-Z])\) ?(.*)$/;
const ID_RE = /^<!-- id: (\d+) -->$/;
const META_RE = /^- (Set date|Mode|Time limit|Extra|Runs table|PDF):\s*(.*)$/;

const unescape = (line) => (line.startsWith('\\') ? line.slice(1) : line);
const trimBlank = (lines) => {
	const out = [...lines];
	while (out.length && !out[0].trim()) out.shift();
	while (out.length && !out[out.length - 1].trim()) out.pop();
	return out;
};

// "Q3 · Ratio · difficulty 2" / "Twin · Ratio · difficulty 2" -> { label, topic, difficulty }
function parseHeading(text, lineNo) {
	const parts = text.split(' · ');
	const d = /^difficulty ([123])$/.exec(parts[parts.length - 1] || '');
	if (parts.length < 3 || !d) throw new Error(`line ${lineNo}: heading must look like "Q1 · Topic · difficulty 2"`);
	return { label: parts[0], topic: parts.slice(1, -1).join(' · ').trim(), difficulty: Number(d[1]) };
}

// The body lines of one question -> { prompt, answer, options?, method? }
function parseBody(item) {
	const { lines, lineNo } = item;
	const prompt = [];
	const options = [];
	let answer = null;
	let method = null;
	let mode = 'prompt';
	for (const [i, line] of lines.entries()) {
		const f = FIELD_RE.exec(line);
		const at = `line ${lineNo + i + 1}`;
		if (f && f[1] === 'Options') {
			mode = 'options';
		} else if (f && f[1] === 'Answer') {
			answer = f[2].trim();
			mode = 'after';
		} else if (f && f[1] === 'Method') {
			method = [unescape(f[2])];
			mode = 'method';
		} else if (mode === 'prompt') {
			prompt.push(unescape(line));
		} else if (mode === 'options' && OPTION_RE.test(line)) {
			const [, l, text] = OPTION_RE.exec(line);
			if (l.charCodeAt(0) - 65 !== options.length) throw new Error(`${at}: options must run A), B), C) in order`);
			options.push(text.trim());
		} else if (mode === 'method') {
			method.push(unescape(line));
		} else if (line.trim()) {
			throw new Error(`${at}: unexpected line "${line}" (escape it with a leading \\ if it belongs to the prompt)`);
		}
	}
	const at = `question at line ${lineNo}`;
	const text = trimBlank(prompt).join('\n').trim();
	if (!text) throw new Error(`${at}: no prompt`);
	if (answer === null || answer === '') throw new Error(`${at}: no "- Answer:" line`);
	const out = { prompt: text };
	if (options.length) {
		const m = /^([A-Z])\)\s?(.*)$/.exec(answer);
		const idx = m ? m[1].charCodeAt(0) - 65 : Number(answer);
		if (!(Number.isInteger(idx) && idx >= 0 && idx < options.length)) throw new Error(`${at}: answer must be one of the options, like "B) text"`);
		if (m && m[2].trim() && m[2].trim() !== options[idx]) throw new Error(`${at}: answer text "${m[2].trim()}" is not option ${m[1]}`);
		out.answer = String(idx);
		out.options = options;
	} else {
		out.answer = answer;
	}
	const mt = method && trimBlank(method).join('\n').trim();
	if (mt) out.method = mt;
	return out;
}

function parseMeta(w) {
	for (const [i, line] of w.lines.entries()) {
		const m = META_RE.exec(line);
		if (!m && line.trim()) throw new Error(`line ${w.lineNo + i + 1}: unexpected worksheet line "${line}"`);
		if (m) {
			const v = m[2].trim();
			if (m[1] === 'Set date') w.out.set_date = v;
			if (m[1] === 'Mode') w.out.mode = v;
			if (m[1] === 'Time limit') w.out.time_limit_min = /^none$/i.test(v) ? null : Number.parseInt(v, 10);
			if (m[1] === 'Extra') w.out.extra = /^yes$/i.test(v);
			if (m[1] === 'Runs table' && v) {
				w.out.runs_table = Object.fromEntries(v.split(',').map((p) => p.split('=').map((x) => x.trim())).map(([d, r]) => [d, Number(r)]));
			}
		}
	}
}

// Splits the markdown into sections and questions, each holding its raw body lines.
function scan(text) {
	const doc = { week: null, sections: [] };
	let sec = null;
	let item = null; // the question, twin or worksheet whose body lines are being read
	let last = null; // the latest ### question, which a #### Twin belongs to
	let idOk = false; // an id comment is read only on the line right after a heading
	for (const [i, raw] of text.split(/\r?\n/).entries()) {
		const line = raw.replace(/\s+$/, '');
		const lineNo = i + 1;
		let h = /^(#{1,4}) (.*)$/.exec(line);
		if (h && h[1] === '#') {
			const w = /^Week (\d+)\b/.exec(h[2]);
			if (!w) throw new Error(`line ${lineNo}: title must start with "Week <number>"`);
			doc.week = Number(w[1]);
			h = null;
		} else if (h && h[1] === '##') {
			const ws = /^Worksheet: (.+)$/.exec(h[2]);
			sec = ws ? { kind: 'worksheet', title: ws[1].trim(), items: [], lines: [], lineNo, out: {} } : { kind: h[2].trim(), items: [], lineNo };
			doc.sections.push(sec);
			item = ws ? sec : null;
			last = null;
		} else if (h) {
			if (!sec) throw new Error(`line ${lineNo}: question before any "## kind" section`);
			const head = parseHeading(h[2], lineNo);
			item = { ...head, lines: [], lineNo, twins: [] };
			if (h[1] === '###') {
				sec.items.push(item);
				last = item;
			} else {
				if (head.label !== 'Twin' || !last) throw new Error(`line ${lineNo}: "#### Twin" must follow a "### Q" question`);
				last.twins.push(item);
			}
		} else if (idOk && ID_RE.test(line)) {
			item.id = Number(ID_RE.exec(line)[1]);
		} else if (item) {
			item.lines.push(line);
		} else if (line.trim()) {
			throw new Error(`line ${lineNo}: text outside a question`);
		}
		idOk = !!h && !!item;
	}
	if (doc.week === null) throw new Error('no "# Week <number>: ..." title');
	return doc;
}

const withId = (id, o) => (id ? { id, ...o } : o);
const fields = (q) => ({ topic: q.topic, difficulty: q.difficulty, ...parseBody(q) });

function twinJson(t, orig, week, number) {
	const o = { of: orig.prompt, ...(orig.kind ? { ofk: orig.kind } : {}), ...(orig.id ? { of_id: orig.id } : {}) };
	if (number) o.of_number = number;
	return withId(t.id, { ...o, week, kind: 'twin', ...fields(t) });
}

export function mdToJson(text) {
	const doc = scan(text);
	const { week } = doc;
	const out = { week, questions: [], twins: [], worksheets: [] };
	for (const sec of doc.sections) {
		if (sec.kind === 'worksheet') {
			parseMeta(sec);
			const w = withId(sec.id, { title: sec.title, week, ...sec.out, questions: [], twins: [] });
			for (const [i, q] of sec.items.entries()) {
				const f = fields(q);
				w.questions.push(withId(q.id, f));
				for (const t of q.twins) w.twins.push(twinJson(t, { ...f, id: q.id }, week, i + 1));
			}
			out.worksheets.push(w);
		} else {
			for (const q of sec.items) {
				const f = { week, kind: sec.kind, ...fields(q) };
				out.questions.push(withId(q.id, f));
				for (const t of q.twins) out.twins.push(twinJson(t, { ...f, id: q.id }, week));
			}
		}
	}
	return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const file = process.argv[2];
	if (!file) {
		console.error('Usage: node scripts/content-md-to-json.mjs week-09.md > week-09.json');
		process.exit(2);
	}
	try {
		process.stdout.write(`${JSON.stringify(mdToJson(readFileSync(file, 'utf8')), null, 2)}\n`);
	} catch (e) {
		console.error(`${file}: ${e.message}`);
		process.exit(1);
	}
}
