// Twin questions: a twin (kind 'twin', twin_of = the original) asks the same method with new numbers. Twins are never
// served in Nets, puzzles or checks; Replay serves them in place of the question he got wrong, so a mistake is fixed
// by solving a version he has not just seen the answer to, not by recalling the one on screen last time.
import { all, one, run, json, fail } from './util.js';
import { cleanQ, INSERT_Q } from './clean-question.js';

// A family is an original and its twins, keyed by the original's id.
const FAMILY = 'COALESCE(q.twin_of, q.id)';
// families one kid has missed (binds his kid id)
const MISSED_FAMILIES = `SELECT COALESCE(q2.twin_of, q2.id) FROM attempts a2 JOIN questions q2 ON q2.id=a2.question_id
  JOIN sessions s2 ON s2.id=a2.session_id WHERE s2.kid_id=? AND a2.correct=0`;

// Which version to serve: one he has never seen first, then one whose answer he has never been shown (never right,
// never in Replay), then the one he saw longest ago.
function rank(q, atts) {
	const seen = atts.filter((a) => a.qid === q.id);
	if (!seen.length) return [0, 0];
	const shown = seen.some((a) => a.correct || a.skind === 'revision');
	return [shown ? 2 : 1, seen[seen.length - 1].id];
}
const byRank = (atts) => (x, y) => {
	const [a, b] = [rank(x, atts), rank(y, atts)];
	return a[0] - b[0] || a[1] - b[1] || x.id - y.id;
};

// The versions that can fix a family's latest miss: any other active version, or (no twin) the question itself.
// `pool` is the family's active questions; the error notebook uses the same rule to say a miss is fixed.
export function fixingVersions(pool, lastWrong) {
	const others = pool.filter((q) => q.id !== lastWrong.qid);
	return others.length ? others : pool;
}

// Mistakes waiting in Replay, one question per family, in random order. A family is due when its latest wrong answer
// (on any version) has not since been followed by a right answer on a different version. A question with no active
// twin works as before: it is served itself and fixed by getting it right. Only kid `kidId`'s answers count.
export async function replayMistakes(db, kidId, limit) {
	const atts = await all(db, `SELECT a.id, a.question_id qid, a.correct, s.kind skind, ${FAMILY} fam
    FROM attempts a JOIN questions q ON q.id=a.question_id JOIN sessions s ON s.id=a.session_id
    WHERE s.kid_id=? AND ${FAMILY} IN (${MISSED_FAMILIES}) ORDER BY a.id`, kidId, kidId);
	if (!atts.length) return [];
	const members = await all(db, `SELECT q.* FROM questions q WHERE q.active=1 AND ${FAMILY} IN (${MISSED_FAMILIES}) ORDER BY q.id`, kidId);
	const due = [];
	for (const fam of new Set(atts.map((a) => a.fam))) {
		const fa = atts.filter((a) => a.fam === fam);
		const lastWrong = fa.filter((a) => !a.correct).pop();
		const cands = fixingVersions(members.filter((q) => (q.twin_of ?? q.id) === fam), lastWrong);
		const ids = new Set(cands.map((q) => q.id));
		if (cands.length && !fa.some((a) => a.id > lastWrong.id && a.correct && ids.has(a.qid))) {
			due.push(cands.sort(byRank(fa))[0]);
		}
	}
	for (let i = due.length - 1; i > 0; i--) { // shuffle, like the ORDER BY RANDOM() this replaces
		const j = Math.floor(Math.random() * (i + 1));
		[due[i], due[j]] = [due[j], due[i]];
	}
	return due.slice(0, limit);
}

// Finds the original a twin belongs to: `of` is its id, or its exact prompt (plus the week and, when the prompt is used
// by more than one kind, `ofk` = the original's kind). Returns { orig } or { error }.
async function findOriginal(db, t) {
	const of = t.of ?? t.twin_of;
	if (typeof of === 'number' || /^\d+$/.test(String(of ?? ''))) {
		const orig = await one(db, "SELECT * FROM questions WHERE id=? AND kind != 'twin' AND active=1", Number(of));
		return orig ? { orig } : { error: `no active question #${of}` };
	}
	if (!String(of ?? '').trim()) return { error: 'say which question it is a twin of in "of"' };
	const week = t.week ?? t.w;
	const kind = t.ofk ?? t.of_kind;
	const where = ['prompt=?', "kind != 'twin'", 'active=1', 'worksheet_id IS NULL'];
	const binds = [String(of).trim()];
	if (week !== undefined && week !== null) { where.push('week=?'); binds.push(Number(week)); }
	if (kind) { where.push('kind=?'); binds.push(String(kind)); }
	const found = await all(db, `SELECT * FROM questions WHERE ${where.join(' AND ')} ORDER BY id LIMIT 3`, ...binds);
	if (!found.length) return { error: 'no question with that prompt' };
	if (found.length > 1) return { error: `that prompt is used by ${found.map((q) => q.kind).join(' and ')}; say which with "ofk"` };
	return { orig: found[0] };
}

// POST /api/parent/questions/twins { twins: [{ of, q, a, o?, m, d?, t?, w? }] }: adds twins (short or long keys).
// Week, topic and difficulty default to the original's. A twin already linked to the same original with the same
// prompt is skipped; a twin row with that prompt but no link (e.g. sent through the plain import) gets linked.
// Adds one twin. Returns 'imported', 'linked' or 'skipped', or { why } when its original can't be found. Throws on bad input.
async function addTwin(db, t) {
	const { orig, error } = await findOriginal(db, t);
	if (!orig) return { why: error };
	const v = cleanQ({
		week: t.week ?? t.w ?? orig.week,
		kind: 'twin',
		topic: t.topic ?? t.t ?? orig.topic,
		difficulty: t.difficulty ?? t.d ?? orig.difficulty,
		prompt: t.prompt ?? t.q,
		answer: t.answer ?? t.a,
		options: t.options ?? t.o,
		method: t.method ?? t.m,
	});
	const prompt = v[4];
	if (await one(db, "SELECT id FROM questions WHERE kind='twin' AND twin_of=? AND prompt=?", orig.id, prompt)) return 'skipped';
	const orphan = await one(db, "SELECT id FROM questions WHERE kind='twin' AND twin_of IS NULL AND prompt=? AND worksheet_id IS NULL", prompt);
	if (orphan) {
		await run(db, 'UPDATE questions SET twin_of=? WHERE id=?', orig.id, orphan.id);
		return 'linked';
	}
	const r = await run(db, INSERT_Q, ...v);
	await run(db, 'UPDATE questions SET twin_of=? WHERE id=?', orig.id, r.meta?.last_row_id);
	return 'imported';
}

export async function twinParentRoutes({ db, method, body, seg }) {
	if (!(seg[1] === 'questions' && seg[2] === 'twins' && method === 'POST')) return null;
	if (!Array.isArray(body.twins)) return fail(400, 'Send { twins: [...] }');
	const out = {
		imported: 0, linked: 0, skipped: 0, missing: [],
	};
	for (const [i, t] of body.twins.entries()) {
		let res;
		try {
			res = await addTwin(db, t); // one at a time: a later twin may be a repeat of an earlier one
		} catch (e) { return fail(400, `Twin ${i}: ${e.message}`); }
		if (typeof res === 'string') out[res] += 1;
		else out.missing.push({ index: i, why: res.why });
	}
	return json(out);
}
