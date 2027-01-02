// Extra worksheets: practice sheets outside the weekly plan. He opens one whenever he likes (rest days too), on screen
// or on paper, and hands it in once. Nothing here touches runs, wickets, the streak, byes or badges: the hand-in only
// shows his score and which answers were right or wrong. Wrong answers still come back in Replay, like any other.
// The worksheets are shared; sittings and hand-ins are one kid's (kidId).
import {
	json, fail, all, one, run, nowIso,
} from './util.js';
import { publicQ, displayAnswer } from './answers.js';
import { HAS_QUESTIONS } from './slots.js';
import {
	sheetQuestions, resumeWorksheet, clockInfo, markAnswers, sheetMode,
} from './worksheet-play.js';
import { getSettings, solutionsShown } from './settings.js';

const MAX_MINUTES = 240; // the longest sitting that counts as playing time
const LATE_GRACE_S = 15;

const handedIn = (db, kidId, id) => one(db, 'SELECT id FROM sessions WHERE kid_id=? AND worksheet_id=? AND ended_at IS NOT NULL LIMIT 1', kidId, id);
const openSitting = (db, kidId, id) => one(db, 'SELECT * FROM sessions WHERE kid_id=? AND worksheet_id=? AND ended_at IS NULL ORDER BY id DESC LIMIT 1', kidId, id);

// Extra worksheets he has not handed in yet, newest first, for the home screen.
export const openExtras = (db, kidId) => all(db, `SELECT w.id, w.title, w.week, w.time_limit_min,
    (SELECT COUNT(*) FROM questions q WHERE q.worksheet_id=w.id AND q.active=1) questions,
    EXISTS (SELECT 1 FROM worksheet_files f WHERE f.worksheet_id=w.id) has_pdf,
    (SELECT s.source FROM sessions s WHERE s.kid_id=? AND s.worksheet_id=w.id AND s.ended_at IS NULL ORDER BY s.id DESC LIMIT 1) open_source
  FROM worksheets w WHERE w.active=1 AND w.extra=1 AND ${HAS_QUESTIONS}
    AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.kid_id=? AND s.worksheet_id=w.id AND s.ended_at IS NOT NULL)
  ORDER BY w.id DESC LIMIT 20`, kidId, kidId);

// POST /api/session/start { worksheet_id, mode: "screen" | "paper" }: a new sitting, or the open one picked up again
// (same clock, same draft, same way of answering, whatever mode is sent).
export async function startExtra(db, kidId, body) {
	const w = await one(db, `SELECT * FROM worksheets w WHERE w.id=? AND w.active=1 AND w.extra=1 AND ${HAS_QUESTIONS}`, Number(body.worksheet_id));
	if (!w) return fail(404, 'No such extra worksheet');
	if (await handedIn(db, kidId, w.id)) return fail(409, 'You already handed in this worksheet.');
	const open = await openSitting(db, kidId, w.id);
	if (open) return json(await resumeWorksheet(db, open));
	const qs = await sheetQuestions(db, w.id);
	const source = body.mode === 'paper' ? 'paper' : 'app';
	const started = nowIso();
	const r = await run(
		db,
		"INSERT INTO sessions(kind, week, question_ids, started_at, total, worksheet_id, slot, source, extra, kid_id) VALUES ('worksheet', ?, ?, ?, ?, ?, NULL, ?, 1, ?)",
		w.week,
		JSON.stringify(qs.map((q) => q.id)),
		started,
		qs.length,
		w.id,
		source,
		kidId,
	);
	const id = r.meta?.last_row_id;
	await run(db, "INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_start', 'extra worksheet', ?, ?, ?)", id, started, kidId);
	return json({
		session: {
			id, kind: 'worksheet', week: w.week, slot: null, extra: true, started_at: started, worksheet_id: w.id, ...clockInfo(w), mode: sheetMode({ source }),
		},
		draft: {},
		questions: qs.map(publicQ),
		prior: [],
		parSec: 180,
	});
}

// POST /api/worksheets/:id/submit for an extra worksheet { session_id?, answers, minutes? }. Marks everything together,
// pays nothing and settles nothing beyond the sitting itself.
export async function submitExtra({
	db, kidId, w, body,
}) {
	const qs = await sheetQuestions(db, w.id);
	if (!qs.length) return fail(404, 'This worksheet has no questions');
	if (await handedIn(db, kidId, w.id)) return fail(409, 'You already handed in this worksheet.');
	const ended = nowIso();
	let sess = body.session_id
		? await one(db, 'SELECT * FROM sessions WHERE id=? AND kid_id=? AND worksheet_id=? AND extra=1 AND ended_at IS NULL', Number(body.session_id), kidId, w.id)
		: await openSitting(db, kidId, w.id);
	if (body.session_id && !sess) return fail(404, 'No such worksheet session');
	let duration;
	let late = false;
	if (sess) {
		const elapsed = Math.max(0, Math.round((new Date(ended) - new Date(sess.started_at)) / 1000));
		const limit = (w.time_limit_min || 0) * 60;
		late = limit > 0 && elapsed > limit + LATE_GRACE_S;
		duration = Math.min(limit || MAX_MINUTES * 60, elapsed);
	} else { // typed in from paper without opening it first: the minutes he enters are the time
		duration = Math.round(Math.max(0, Math.min(MAX_MINUTES, Number(body.minutes) || 0)) * 60);
		const started = new Date(new Date(ended).getTime() - duration * 1000).toISOString();
		const s = await run(
			db,
			"INSERT INTO sessions(kind, week, question_ids, started_at, total, worksheet_id, slot, source, extra, kid_id) VALUES ('worksheet', ?, ?, ?, ?, ?, NULL, 'paper', 1, ?)",
			w.week,
			JSON.stringify(qs.map((q) => q.id)),
			started,
			qs.length,
			w.id,
			kidId,
		);
		sess = await one(db, 'SELECT * FROM sessions WHERE id=?', s.meta?.last_row_id);
	}
	const given = body.answers && typeof body.answers === 'object' ? body.answers : {};
	const marked = markAnswers(qs, given).map((m) => ({ ...m, runs: 0 })); // practice only: no runs
	const per = duration ? Math.round((duration * 1000) / qs.length) : 0;
	await db.batch(marked.map((m) => db.prepare('INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, created_at) VALUES (?,?,?,?,?,?,?,?)')
		.bind(sess.id, m.q.id, m.skipped ? null : m.g, m.correct, per, 0, m.skipped, ended)));
	const score = marked.filter((m) => m.correct).length;
	const skipped = marked.filter((m) => m.skipped).length;
	await db.batch([
		db.prepare('UPDATE sessions SET ended_at=?, score=?, runs=0, wickets=0, duration_s=?, late=? WHERE id=?').bind(ended, score, duration, late ? 1 : 0, sess.id),
		db.prepare("INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_end', ?, ?, ?, ?)").bind(`${score}/${qs.length} extra`, sess.id, ended, kidId),
		db.prepare('DELETE FROM worksheet_drafts WHERE session_id=?').bind(sess.id),
	]);
	const sol = solutionsShown(await getSettings(db, kidId)); // parent switch: the right answer to a miss and the method only when shown
	return json({
		session_id: sess.id,
		extra: true,
		late,
		time_limit_min: w.time_limit_min,
		score,
		total: qs.length,
		skipped,
		wrong: qs.length - score - skipped,
		review: marked.map((m) => ({
			question_id: m.q.id,
			given: m.skipped ? null : m.g,
			correct: !!m.correct,
			skipped: !!m.skipped,
			...(m.correct || sol ? { answer: displayAnswer(m.q) } : {}),
			...(sol && m.q.method ? { method: m.q.method } : {}),
		})),
	});
}
