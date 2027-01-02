// Shared end of an innings, used by /session/:id/finish and the worksheet submit:
// skipped rows for unreached questions, session totals, the session_end event, the daily bonus and badges, all for the
// session's own kid (sess.kid_id; callers look the session up for the request's kid).
import { STADIUM } from '../content.js';
import { all, one, run, nowIso } from './util.js';
import { awardBonus, awardAllOuts } from './streak.js';
import { awardBadges } from './badges.js';
import { stageFor } from './stats.js';

const SKIP_ROW = 'INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, created_at) VALUES (?, ?, NULL, 0, 0, 0, 1, ?)';

// Seconds played: from the start, or, for an innings retired and resumed, the seconds already played at the last
// resume plus the time since it (the breaks in between are not playing time).
export async function playedSeconds(db, sess, ended) {
	const r = await one(db, "SELECT detail, created_at FROM events WHERE session_id=? AND type='session_resume' ORDER BY id DESC LIMIT 1", sess.id);
	const from = r ? r.created_at : sess.started_at;
	const since = Math.max(0, Math.round((new Date(ended) - new Date(from)) / 1000));
	return (r ? Number(r.detail) || 0 : 0) + since;
}

// duration (seconds) defaults to the time played (playedSeconds)
export async function settleSession(db, sess, {
	ended = nowIso(), duration, late = false, away_s: awayS, away_count: awayCount,
} = {}) {
	const sid = sess.id;
	const seen = new Set((await all(db, 'SELECT question_id FROM attempts WHERE session_id=?', sid)).map((a) => a.question_id));
	const missing = JSON.parse(sess.question_ids).filter((qid) => !seen.has(qid));
	if (missing.length) await db.batch(missing.map((qid) => db.prepare(SKIP_ROW).bind(sid, qid, ended)));
	const atts = await all(db, 'SELECT * FROM attempts WHERE session_id=? ORDER BY id', sid);
	const score = atts.filter((a) => a.correct).length;
	const runs = atts.reduce((a, x) => a + x.runs, 0);
	const secs = duration ?? await playedSeconds(db, sess, ended);
	const away = Math.max(0, Math.min(secs, Number(awayS) || 0));
	await run(
		db,
		'UPDATE sessions SET ended_at=?, score=?, runs=?, wickets=?, duration_s=?, away_s=?, away_count=?, late=? WHERE id=?',
		ended,
		score,
		runs,
		sess.kind === 'revision' ? 0 : atts.length - score, // Replay is revision: wrong answers there are not wickets
		secs,
		away,
		Number(awayCount) || 0,
		late ? 1 : 0,
		sid,
	);
	const note = { paper: ' paper', offline: ' offline' }[sess.source] || '';
	await run(db, "INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_end', ?, ?, ?, ?)", `${score}/${sess.total}${note}`, sid, ended, sess.kid_id);
	const session = await one(db, 'SELECT * FROM sessions WHERE id=?', sid);
	const bonus = await awardBonus(db, sess.kid_id, ended);
	const allOut = await awardAllOuts(db, session);
	const newBadges = late ? [] : await awardBadges(db, session, atts); // a late worksheet earns nothing
	return {
		session, atts, score, runs, bonus, allOut, newBadges,
	};
}

// Totals and stadium stage before and after, for the end-of-innings screen.
export const outcome = (before, after, extra) => ({
	...extra,
	totals: after,
	stageBefore: stageFor(before.runs),
	stageAfter: stageFor(after.runs),
	stages: STADIUM,
});
