// Error notebook (GET /api/parent/errors): one entry per question family (a question and its twins) he has ever got
// wrong, newest miss first. Each entry shows the version he last missed, and `tries` lists every answer to any version
// of it, oldest first, with when, where and how it went. A family counts as fixed by the same rule Replay uses: a
// right answer after the latest miss on another version (or, with no twin, on the question itself).
import { all } from './util.js';
import { displayAnswer } from './answers.js';
import { fixingVersions } from './twins.js';

const FAMILY = 'COALESCE(q.twin_of, q.id)';
// families this kid has missed (binds his kid id)
const MISSED = `SELECT COALESCE(q2.twin_of, q2.id) FROM attempts a2 JOIN questions q2 ON q2.id=a2.question_id
  JOIN sessions s2 ON s2.id=a2.session_id WHERE s2.kid_id=? AND a2.correct=0`;
const MAX_TRIES = 12; // trail shown per entry (the newest ones); misses counts them all

// what he answered, as he saw it (the option text for a multiple-choice question)
const shown = (a) => {
	if (a.skipped || a.given === null || a.given === undefined) return null;
	return a.options ? JSON.parse(a.options)[Number(a.given)] ?? a.given : a.given;
};

// which other version fixed it, if it wasn't the one he missed
const fixedWith = (fix, last) => {
	if (!fix || fix.qid === last.qid) return null;
	return fix.twin_of ? 'twin' : 'original';
};

function entry(fa, pool) {
	const misses = fa.filter((a) => !a.correct);
	const last = misses.at(-1);
	const fixers = fixingVersions(pool, last);
	const ids = new Set((fixers.length ? fixers : [{ id: last.qid }]).map((q) => q.id)); // retired, twinless: itself
	const fix = fa.find((a) => a.id > last.id && a.correct && ids.has(a.qid));
	const tries = fa.map((a) => ({
		at: a.created_at,
		correct: !!a.correct,
		skipped: !!a.skipped,
		given: shown(a),
		mistake: a.correct ? null : a.mistake,
		time_ms: a.time_ms,
		kind: a.skind,
		week: a.sweek,
		source: a.source,
		session_id: a.session_id,
		twin: a.qid !== last.qid, // another version of the question than the one shown
	}));
	return {
		qid: last.qid,
		prompt: last.prompt,
		topic: last.topic,
		method: last.method,
		answer: displayAnswer(last),
		given: shown(last),
		skipped: !!last.skipped,
		mistake: last.mistake,
		mistakes: [...new Set(misses.map((a) => a.mistake || 'untagged'))],
		misses: misses.length,
		first_missed_at: misses[0].created_at,
		last_missed_at: last.created_at,
		fixed: !!fix,
		fixed_at: fix?.created_at ?? null,
		fixed_with: fixedWith(fix, last), // null, or 'twin' / 'original' when another version fixed it
		tries: tries.slice(-MAX_TRIES),
		more_tries: Math.max(0, tries.length - MAX_TRIES),
	};
}

// Only the kid's own answers count (kidId).
export async function errorNotebook(db, kidId) {
	const atts = await all(db, `SELECT a.id, a.question_id qid, a.given, a.correct, a.skipped, a.mistake, a.time_ms, a.created_at, a.session_id,
      q.prompt, q.topic, q.answer, q.options, q.method, q.twin_of, ${FAMILY} fam, s.kind skind, s.week sweek, s.source
    FROM attempts a JOIN questions q ON q.id=a.question_id JOIN sessions s ON s.id=a.session_id
    WHERE s.kid_id=? AND ${FAMILY} IN (${MISSED}) ORDER BY a.id LIMIT 5000`, kidId, kidId);
	const members = await all(db, `SELECT q.id, q.twin_of FROM questions q WHERE q.active=1 AND ${FAMILY} IN (${MISSED})`, kidId);
	const byFam = new Map();
	for (const a of atts) {
		if (!byFam.has(a.fam)) byFam.set(a.fam, []);
		byFam.get(a.fam).push(a);
	}
	const out = [];
	for (const [fam, fa] of byFam) {
		if (fa.some((a) => !a.correct)) out.push(entry(fa, members.filter((q) => (q.twin_of ?? q.id) === fam)));
	}
	return out.sort((x, y) => (x.last_missed_at < y.last_missed_at ? 1 : -1));
}
