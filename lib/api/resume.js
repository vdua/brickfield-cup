// Retire leaves an innings unfinished. Starting that mission again resumes the same innings:
// the balls already answered are final (marked, never re-asked) and only the unanswered ones come back.
import { all, one, run, nowIso } from './util.js';
import { publicQ } from './answers.js';
import { resumeWorksheet } from './worksheet-play.js';

export async function resumeUnfinished(db, kidId, week, slot) {
	const s = await one(db, 'SELECT * FROM sessions WHERE kid_id=? AND week=? AND slot=? AND ended_at IS NULL ORDER BY id DESC LIMIT 1', kidId, week, slot);
	if (!s) return null;
	if (s.kind === 'worksheet') return resumeWorksheet(db, s); // a worksheet clock never restarts
	return resumeSession(db, s);
}

// Carry on with an unfinished innings (any kind but a worksheet): only the unanswered balls come back. `s` is a
// sessions row already looked up for the request's kid; the event is his (s.kid_id).
export async function resumeSession(db, s) {
	const answered = await all(db, 'SELECT question_id, correct, runs, time_ms FROM attempts WHERE session_id=? ORDER BY id', s.id);
	const seen = new Set(answered.map((a) => a.question_id));
	const ids = JSON.parse(s.question_ids);
	const rows = await all(db, `SELECT * FROM questions WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
	const byId = new Map(rows.map((q) => [q.id, q]));
	// started_at stays the real start. The break between retiring and resuming is not playing time, so a
	// session_resume event records when play carried on and the seconds already played (the answered balls' times);
	// finish counts those seconds plus the time since the last resume (playedSeconds in finish.js).
	const spent = Math.round(answered.reduce((a, x) => a + x.time_ms, 0) / 1000);
	await run(db, "INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_resume', ?, ?, ?, ?)", String(spent), s.id, nowIso(), s.kid_id);
	return {
		session: { id: s.id, kind: s.kind, week: s.week, slot: s.slot, started_at: s.started_at },
		questions: ids.filter((id) => !seen.has(id) && byId.has(id)).map((id) => publicQ(byId.get(id))),
		prior: answered.map((a) => ({ correct: !!a.correct, runs: a.runs })),
		parSec: s.kind === 'diagnostic' || s.kind === 'mock' ? 216 : 180,
	};
}
