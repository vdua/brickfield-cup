// Public and kid-facing routes. Each returns a Response, or null when no route matches.
// Everything is for the request's kid (kidId): another kid's session, attempt, message or reward is 404.
import { restToday } from './streak.js';
import { RUNS_FOR, MISTAKES, EVENT_TYPES } from '../content.js';
import { json, fail, one, run, nowIso, istDay } from './util.js';
import { safeEqual, sessionCookie } from './auth.js';
import { getSettings, currentWeek, solutionsShown } from './settings.js';
import { isCorrect, displayAnswer, publicQ } from './answers.js';
import { resumeUnfinished } from './resume.js';
import { totals } from './stats.js';
import { pick } from './pick.js';
import { kidState } from './kid-state.js';
import { worksheetKidRoutes } from './worksheets.js';
import { draftRoutes, clockInfo } from './worksheet-play.js';
import { startExtra } from './extra-sheets.js';
import { settleSession, outcome } from './finish.js';
import { GATED, slotForStart } from './slots.js';
import { replayStart, replayToday } from './replay-cap.js';
import { offlineRoutes } from './offline-sync.js';

export async function publicRoutes({ env, db, path, method, body, secure }) {
	if (path === '/login' && method === 'POST') {
		const since = new Date(Date.now() - 15 * 60000).toISOString();
		const fails = await one(db, "SELECT COUNT(*) n FROM events WHERE type='login_fail' AND created_at > ?", since);
		if (fails.n >= 8) return fail(429, 'Too many wrong PINs. Wait 15 minutes.');
		const role = body.role === 'parent' ? 'parent' : 'kid';
		const expected = role === 'parent' ? env.PARENT_PIN : env.KID_PIN;
		if (!expected || !safeEqual(String(body.pin || ''), String(expected))) {
			await run(db, "INSERT INTO events(type, detail, created_at, kid_id) VALUES ('login_fail', ?, ?, NULL)", role, nowIso());
			return fail(401, 'Wrong PIN');
		}
		await run(db, "INSERT INTO events(type, detail, created_at, kid_id) VALUES ('login', ?, ?, NULL)", role, nowIso());
		return json({ ok: true, role }, 200, { 'set-cookie': await sessionCookie(role, env, secure) });
	}
	if (path === '/logout' && method === 'POST') {
		return json({ ok: true }, 200, { 'set-cookie': 'bc_sess=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' });
	}
	return null;
}

export async function kidRoutes({
	db, kidId, path, method, body, seg,
}) {
	if (path === '/state' && method === 'GET') return json(await kidState(db, kidId));
	const sheet = await worksheetKidRoutes({
		db, kidId, method, body, seg,
	});
	if (sheet) return sheet;
	const draft = await draftRoutes({
		db, kidId, method, body, seg,
	});
	if (draft) return draft;
	const offline = await offlineRoutes({
		db, kidId, path, method, body,
	});
	if (offline) return offline;

	if (path === '/session/start' && method === 'POST') {
		if (body.worksheet_id) return startExtra(db, kidId, body); // extra worksheets: any day, outside the plan, count for nothing
		const rest = await restToday(db, kidId);
		if (rest) return fail(403, `No innings today (${rest}). Back on the next working day!`);
		const kinds = ['practice', 'before', 'after', 'puzzle', 'revision', 'diagnostic', 'mock', 'worksheet'];
		const kind0 = kinds.includes(body.kind) ? body.kind : 'practice';
		const s = await getSettings(db, kidId);
		let kind = kind0; let week = Number(body.week) || currentWeek(s); let wsId = null; let
			slot = null;
		if (GATED.has(kind0)) { // this week's missions only open on their day, one a day
			const g = await slotForStart(db, kidId, body, istDay(nowIso()), currentWeek(s));
			if (g.error) return fail(g.code, g.error);
			({ kind, week, slot } = g); wsId = g.worksheetId;
			const again = await resumeUnfinished(db, kidId, week, slot); // retired earlier: carry on with the same innings
			if (again) return json(again);
		}
		if (kind === 'revision') { // at most 2 rounds a day; reopening carries on with today's unfinished round
			const r = await replayStart(db, kidId);
			if (r?.resume) return json(r.resume);
			if (r?.capped) return fail(403, r.capped);
		}
		const qs = await pick(db, kidId, kind, week, wsId);
		if (!qs.length) return fail(404, kind === 'revision' ? 'No mistakes to replay. Nice batting!' : 'No questions here yet. Ask your parent to add some!');
		const started = nowIso();
		const ws = wsId ? await one(db, 'SELECT mode, time_limit_min FROM worksheets WHERE id=?', wsId) : null;
		const r = await run(
			db,
			'INSERT INTO sessions(kind, week, question_ids, started_at, total, worksheet_id, slot, source, kid_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
			kind,
			week,
			JSON.stringify(qs.map((q) => q.id)),
			started,
			qs.length,
			wsId,
			slot,
			ws?.mode === 'paper' ? 'paper' : 'app',
			kidId,
		);
		const id = r.meta?.last_row_id;
		await run(db, "INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_start', ?, ?, ?, ?)", kind, id, started, kidId);
		const emptyDraft = wsId ? { draft: {} } : {};
		return json({ session: { id, kind, week, slot, started_at: started, ...(wsId ? { worksheet_id: wsId, ...clockInfo(ws) } : {}) }, ...emptyDraft, questions: qs.map(publicQ), parSec: kind === 'diagnostic' || kind === 'mock' ? 216 : 180 });
	}

	if (seg[0] === 'session' && seg[1] && seg[2] === 'answer' && method === 'POST') {
		const sid = Number(seg[1]);
		const sess = await one(db, 'SELECT * FROM sessions WHERE id=? AND kid_id=?', sid, kidId);
		if (!sess) return fail(404, 'No such session');
		if (sess.ended_at) return fail(409, 'This innings is already over');
		if (sess.kind === 'worksheet') return fail(400, 'Worksheet answers are handed in together, not one by one');
		const qid = Number(body.question_id);
		if (!JSON.parse(sess.question_ids).includes(qid)) return fail(400, 'That question is not in this innings');
		if (await one(db, 'SELECT id FROM attempts WHERE session_id=? AND question_id=?', sid, qid)) return fail(409, 'Already answered');
		const q = await one(db, 'SELECT * FROM questions WHERE id=?', qid);
		const correct = isCorrect(q, body.given);
		const runs = correct && sess.kind !== 'revision' ? RUNS_FOR[q.difficulty] || 4 : 0; // Replay is revision: the answer is already on screen, so it pays nothing
		const r = await run(
			db,
			'INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
			sid,
			qid,
			String(body.given ?? '').slice(0, 200),
			correct ? 1 : 0,
			Math.max(0, Math.min(3600000, Number(body.time_ms) || 0)),
			runs,
			String(body.given ?? '').trim() === '' ? 1 : 0,
			nowIso(),
		);
		// A right answer echoes the answer. The worked method, and the answer to a miss (Replay only, behind a button), are
		// sent only when the parent switch shows solutions; otherwise he works the method out with Dad.
		const sol = solutionsShown(await getSettings(db, kidId));
		const shown = {};
		if (correct || (sol && sess.kind === 'revision')) shown.answer = displayAnswer(q);
		if (sol && shown.answer !== undefined && q.method) shown.method = q.method;
		return json({ attempt_id: r.meta?.last_row_id, correct, runs, ...shown });
	}

	if (seg[0] === 'attempt' && seg[1] && seg[2] === 'mistake' && method === 'POST') {
		if (!MISTAKES.includes(body.type)) return fail(400, 'Unknown mistake type');
		const att = await one(db, 'SELECT a.id FROM attempts a JOIN sessions s ON s.id=a.session_id WHERE a.id=? AND s.kid_id=?', Number(seg[1]), kidId);
		if (!att) return fail(404, 'No such answer');
		await run(db, 'UPDATE attempts SET mistake=? WHERE id=? AND correct=0', body.type, att.id);
		return json({ ok: true });
	}

	if (seg[0] === 'session' && seg[1] && seg[2] === 'finish' && method === 'POST') {
		const sid = Number(seg[1]);
		const sess = await one(db, 'SELECT * FROM sessions WHERE id=? AND kid_id=?', sid, kidId);
		if (!sess) return fail(404, 'No such session');
		if (sess.kind === 'worksheet' && !sess.ended_at) return fail(400, 'A worksheet is handed in with its answers (POST /api/worksheets/:id/submit)');
		const before = await totals(db, kidId);
		if (sess.ended_at) return json(outcome(before, before, { session: sess, newBadges: [] }));
		const done = await settleSession(db, sess, { away_s: body.away_s, away_count: body.away_count });
		const after = await totals(db, kidId);
		const extra = sess.kind === 'revision' ? { replayLeft: (await replayToday(db, kidId)).left } : {}; // hides "Bat again" at the cap
		return json({
			...outcome(before, after, {
				session: done.session, bonus: done.bonus, allOut: done.allOut, newBadges: done.newBadges,
			}),
			...extra,
		});
	}

	if (path === '/event' && method === 'POST') {
		if (!EVENT_TYPES.includes(body.type)) return fail(400, 'Unknown event');
		// a session id that isn't his is dropped, so it can't land in another kid's session detail
		const sid = body.session_id ? (await one(db, 'SELECT id FROM sessions WHERE id=? AND kid_id=?', Number(body.session_id), kidId))?.id ?? null : null;
		await run(db, 'INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES (?, ?, ?, ?, ?)', body.type, String(body.detail ?? '').slice(0, 200), sid, nowIso(), kidId);
		return json({ ok: true });
	}

	if (seg[0] === 'messages' && seg[1] && method === 'POST') {
		const id = Number(seg[1]);
		if (!await one(db, 'SELECT id FROM messages WHERE id=? AND kid_id=?', id, kidId)) return fail(404, 'No such message');
		if (seg[2] === 'seen') await run(db, 'UPDATE messages SET seen_at=COALESCE(seen_at, ?) WHERE id=?', nowIso(), id);
		if (seg[2] === 'react') await run(db, 'UPDATE messages SET reaction=?, seen_at=COALESCE(seen_at, ?) WHERE id=?', String(body.reaction || '').slice(0, 16), nowIso(), id);
		return json({ ok: true });
	}

	if (seg[0] === 'rewards' && seg[1] && seg[2] === 'request' && method === 'POST') {
		const rw = await one(db, 'SELECT * FROM rewards WHERE id=? AND kid_id=?', Number(seg[1]), kidId);
		if (!rw) return fail(404, 'No such reward');
		if (rw.status !== 'available') return fail(400, "That reward isn't available");
		const t = await totals(db, kidId);
		if (t.wallet < rw.cost) return fail(400, `You need ${rw.cost - t.wallet} more runs`);
		await run(db, "UPDATE rewards SET status='requested', requested_at=? WHERE id=?", nowIso(), rw.id);
		return json({ ok: true });
	}
	return null;
}
