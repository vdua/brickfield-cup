// Uploads bank questions to a running Brickfield Cup site through POST /api/parent/questions/import, then any twins
// (k "twin") through POST /api/parent/questions/twins, which links each one to its original by the prompt in "of".
// Questions already there (same kind, week and prompt) are skipped by the server, so re-running is safe.
// usage: BRICKFIELD_EMAIL=... BRICKFIELD_PASSWORD=... node scripts/upload-questions.mjs BASE_URL FILE.json [--week N] [--dry-run]
//   e.g. BRICKFIELD_EMAIL=parent@example.com BRICKFIELD_PASSWORD=brickfield-demo \
//        node scripts/upload-questions.mjs http://localhost:8788 data/questions.json --week 4   (demo login of dev:node)
// It signs in as a parent with that email and password (issue #95); the password is read from the environment only.
// FILE is an array in the short-key format of data/questions.json (w, k, t, d, q, a, o, m); extra keys such as c are ignored.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, name === '--week' ? 2 : 1).at(-1); };
const week = flag('--week');
const dry = flag('--dry-run') !== null;
const [base, file] = args;
const { BRICKFIELD_EMAIL: email, BRICKFIELD_PASSWORD: password } = process.env;
if (!base || !file || ((!email || !password) && !dry)) {
	console.error('usage: BRICKFIELD_EMAIL=... BRICKFIELD_PASSWORD=... node scripts/upload-questions.mjs BASE_URL FILE.json [--week N] [--dry-run]');
	process.exit(2);
}

let qs = JSON.parse(readFileSync(file, 'utf8'));
if (week !== null) qs = qs.filter((q) => String(q.w ?? q.week) === String(week));
if (!qs.length) { console.error('no questions to upload'); process.exit(1); }
const counts = qs.reduce((m, q) => ({ ...m, [q.k ?? q.kind]: (m[q.k ?? q.kind] || 0) + 1 }), {});
console.log(`${qs.length} questions${week !== null ? ` for week ${week}` : ''}: ${JSON.stringify(counts)}`);
if (dry) process.exit(0);

let cookie = '';
const call = async (method, path, body) => {
	const r = await fetch(`${base}/api${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
	const [sc] = r.headers.getSetCookie();
	if (sc) [cookie] = sc.split(';');
	const data = await r.json().catch(() => ({}));
	if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${data.error || ''}`);
	return data;
};
try {
	await call('POST', '/login', { role: 'parent', email, password });
	const isTwin = (q) => (q.k ?? q.kind) === 'twin';
	const bank = qs.filter((q) => !isTwin(q));
	const twins = qs.filter(isTwin);
	let imported = 0;
	let skipped = 0;
	for (let i = 0; i < bank.length; i += 40) { // small batches keep each request short on the free tier
		const r = await call('POST', '/parent/questions/import', { questions: bank.slice(i, i + 40) });
		imported += r.imported;
		skipped += r.skipped ?? 0;
	}
	if (bank.length) console.log(`imported ${imported}, skipped ${skipped} already in the bank`);
	if (twins.length) { // after the bank, so each twin's original is there to link to
		const t = { imported: 0, linked: 0, skipped: 0, missing: [] };
		for (let i = 0; i < twins.length; i += 20) {
			const r = await call('POST', '/parent/questions/twins', { twins: twins.slice(i, i + 20) });
			['imported', 'linked', 'skipped'].forEach((k) => { t[k] += r[k] ?? 0; });
			t.missing.push(...(r.missing || []).map((m) => ({ ...m, index: m.index + i })));
		}
		console.log(`twins: imported ${t.imported}, linked ${t.linked}, skipped ${t.skipped} already there`);
		if (t.missing.length) {
			t.missing.forEach((m) => console.error(`twin ${m.index} ("${twins[m.index].q}"): ${m.why}`));
			process.exit(1);
		}
	}
} catch (e) {
	console.error(e.message);
	process.exit(1);
}
