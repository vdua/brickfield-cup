// Wording for any parent and any kid (issue #92): node test/wording.test.mjs
// Fails when a user-facing string in the app (string or template literals in public/js and lib/api, or the text of
// public/*.html) says "Dad", "he", "him" or "his". Code comments are ignored; CSS class names like dad-msg are not
// words here (a hyphen joined to the word does not count).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const WORDS = /(?<![\w-])(dad|he|him|his)(?![\w-])/i;

function walk(dir, ext) {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) return walk(p, ext);
		return p.endsWith(ext) ? [p] : [];
	});
}

// String and template literals of a JS source, comments skipped; code inside a template's ${...} is scanned as code,
// so nested templates are found too. Regex literals are not parsed; a quote inside one can only start a false string
// that ends at the line's end, so the damage stays on that line.
export function literals(src) {
	const out = [];
	const lineAt = (i) => src.slice(0, i).split('\n').length;
	// scans code from i; inside a ${...} it returns just past the closing brace
	function code(from, inExpr) {
		let i = from;
		let depth = 0;
		while (i < src.length) {
			const c = src[i];
			const two = src.slice(i, i + 2);
			if (two === '//') {
				const end = src.indexOf('\n', i);
				i = end === -1 ? src.length : end;
			} else if (two === '/*') {
				const end = src.indexOf('*/', i + 2);
				i = end === -1 ? src.length : end + 2;
			} else if (c === '\'' || c === '"') {
				let j = i + 1;
				let text = '';
				while (j < src.length && src[j] !== c && src[j] !== '\n') {
					if (src[j] === '\\') j += 1;
					else text += src[j];
					j += 1;
				}
				out.push({ text, line: lineAt(i) });
				i = j + 1;
			} else if (c === '`') {
				i = template(i);
			} else {
				if (c === '{') depth += 1;
				if (c === '}') {
					if (inExpr && depth === 0) return i + 1;
					depth -= 1;
				}
				i += 1;
			}
		}
		return i;
	}
	// one template literal starting at the backtick; its text parts are joined with a space
	function template(from) {
		let j = from + 1;
		let text = '';
		while (j < src.length && src[j] !== '`') {
			if (src[j] === '\\') j += 2;
			else if (src.slice(j, j + 2) === '${') {
				j = code(j + 2, true);
				text += ' ';
			} else {
				text += src[j];
				j += 1;
			}
		}
		out.push({ text, line: lineAt(from) });
		return j + 1;
	}
	code(0, false);
	return out;
}

const hits = [];
const jsFiles = [...walk(join(root, 'public/js'), '.js'), ...walk(join(root, 'lib/api'), '.js')];
for (const f of jsFiles) {
	for (const { text, line } of literals(readFileSync(f, 'utf8'))) {
		const m = text.match(WORDS);
		if (m) hits.push(`${relative(root, f)}:${line}: "${m[0]}" in ${JSON.stringify(text.trim().slice(0, 80))}`);
	}
}

const htmlFiles = readdirSync(join(root, 'public')).filter((n) => n.endsWith('.html')).map((n) => join(root, 'public', n));
for (const f of htmlFiles) {
	const text = readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
	text.split('\n').forEach((l, n) => {
		const m = l.match(WORDS);
		if (m) hits.push(`${relative(root, f)}:${n + 1}: "${m[0]}"`);
	});
}

// the scanner itself: comments skipped, literals found, class names not words
// eslint-disable-next-line no-template-curly-in-string
const sample = '// Dad\nconst a = \'x\'; /* his */ const b = `y ${c ? `in ${\'z\'}` : 1} w`;';
assert.deepEqual(literals(sample).map((l) => l.text), ['x', 'z', 'in  ', 'y   w']);
assert.ok(!WORDS.test('class="dad-msg"') && WORDS.test('Ask Dad') && WORDS.test("he's") && !WORDS.test('the them'));

assert.ok(jsFiles.length > 20 && htmlFiles.length > 0, 'found the source files');
assert.deepEqual(hits, [], `strings that assume a dad and a son:\n${hits.join('\n')}`);
console.log(`wording: ${jsFiles.length} js + ${htmlFiles.length} html files, no Dad/he/him/his in user-facing text`);
