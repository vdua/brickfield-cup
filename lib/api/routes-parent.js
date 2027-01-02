// Parent-only routes (everything under /api/parent). Returns a Response, or null when no route matches.
// Per-kid data is the request's kid's (kidId): another kid's session or reward by id is 404. Questions are shared.
import { json, fail, all, one, run, nowIso } from './util.js';
import { getSettings, currentWeek } from './settings.js';
import { saveKidSetting } from './family.js';
import { displayAnswer } from './answers.js';
import { cleanQ, INSERT_Q, normImport, skipExisting } from './clean-question.js';
import { worksheetParentRoutes } from './worksheets.js';
import { guideParentRoutes } from './guides.js';
import { slotParentRoutes } from './slots.js';
import { parentOverview, OVERVIEW_PARTS } from './overview.js';
import { dailyStats } from './daily.js';
import { calendar } from './calendar.js';
import { twinParentRoutes } from './twins.js';
import { restParentRoutes } from './rest.js';
import { errorNotebook } from './errors.js';
import { earnRate } from './earn-rate.js';
import { contentParentRoutes } from './content-md.js';

// the settings plus the plan week they currently resolve to (so the form can say "currently week N")
const settingsView = async (db, kidId) => {
	const s = await getSettings(db, kidId);
	return { ...s, week: currentWeek(s) };
};

export async function parentRoutes({
	db, kidId, url, method, body, seg,
}) {
	const p = `/${seg.slice(1).join('/')}`;

	if (p === '/overview' && method === 'GET') return json(await parentOverview(db, kidId));
	if (seg[1] === 'overview' && seg[2] && method === 'GET') {
		return Object.hasOwn(OVERVIEW_PARTS, seg[2]) ? json(await OVERVIEW_PARTS[seg[2]](db, kidId)) : fail(404, 'Not found');
	}

	if (p === '/calendar' && method === 'GET') return json(await calendar(db, kidId, url.searchParams.get('from'), url.searchParams.get('days')));

	if (p === '/daily' && method === 'GET') return json(await dailyStats(db, kidId, Math.min(120, Number(url.searchParams.get('days')) || 30)));

	if (p === '/sessions' && method === 'GET') {
		const limit = Math.min(200, Number(url.searchParams.get('limit')) || 50);
		return json(await all(db, 'SELECT id, kind, week, source, late, worksheet_id, started_at, ended_at, score, total, runs, wickets, duration_s, away_s, away_count FROM sessions WHERE kid_id=? ORDER BY id DESC LIMIT ?', kidId, limit));
	}
	if (seg[1] === 'sessions' && seg[2] && method === 'GET') {
		const sess = await one(db, 'SELECT * FROM sessions WHERE id=? AND kid_id=?', Number(seg[2]), kidId);
		if (!sess) return fail(404, 'Not found');
		const atts = await all(db, `SELECT a.*, q.prompt, q.topic, q.difficulty, q.answer, q.options, q.method FROM attempts a JOIN questions q ON q.id=a.question_id WHERE a.session_id=? ORDER BY a.id`, sess.id);
		const events = await all(db, 'SELECT type, detail, created_at FROM events WHERE session_id=? AND kid_id=? ORDER BY id', sess.id, kidId);
		return json({ session: sess, attempts: atts.map((a) => ({ ...a, answer: displayAnswer(a) })), events });
	}
	if (p === '/errors' && method === 'GET') return json(await errorNotebook(db, kidId));
	if (p === '/events' && method === 'GET') {
		// the kid's own events only; logins carry the kid they opened on (#95), so no other family's sign-ins show here
		return json(await all(db, 'SELECT * FROM events WHERE kid_id=? ORDER BY id DESC LIMIT ?', kidId, Math.min(500, Number(url.searchParams.get('limit')) || 150)));
	}

	const ws = await worksheetParentRoutes({ db, url, method, body, seg });
	if (ws) return ws;
	const sl = await slotParentRoutes({
		db, kidId, method, body, seg,
	});
	if (sl) return sl;
	const gd = await guideParentRoutes({
		db, kidId, method, body, seg,
	});
	if (gd) return gd;
	const tw = await twinParentRoutes({ db, method, body, seg });
	if (tw) return tw;
	const rt = await restParentRoutes({
		db, kidId, method, seg,
	});
	if (rt) return rt;
	const cm = await contentParentRoutes({ db, method, seg }); // week of content as markdown; admin-only once #96 lands
	if (cm) return cm;

	// questions
	if (p === '/questions' && method === 'GET') {
		const his = 'FROM attempts a JOIN sessions s ON s.id=a.session_id WHERE s.kid_id=? AND a.question_id=q.id'; // the kid's answers only
		const rows = await all(db, `SELECT q.*, (SELECT COUNT(*) ${his}) tries,
        (SELECT SUM(a.correct) ${his}) rights FROM questions q WHERE q.active=1 ORDER BY q.week, q.kind, q.id`, kidId, kidId);
		return json(rows.map((r) => ({ ...r, options: r.options ? JSON.parse(r.options) : null })));
	}
	if (p === '/questions' && method === 'POST') {
		try {
			const v = cleanQ(body);
			const r = await run(db, INSERT_Q, ...v);
			return json({ id: r.meta?.last_row_id });
		} catch (e) { return fail(400, e.message); }
	}
	if (p === '/questions/import' && method === 'POST') {
		if (!Array.isArray(body.questions)) return fail(400, 'Send { questions: [...] }');
		let w = null; // with worksheet_id the rows join that worksheet: kind and week come from it, array order = question number
		if (body.worksheet_id !== undefined) {
			w = await one(db, 'SELECT * FROM worksheets WHERE id=? AND active=1', Number(body.worksheet_id));
			if (!w) return fail(404, 'No such worksheet');
			// content guard: the worksheet is shared, so any kid's sitting counts
			if (await one(db, 'SELECT id FROM sessions WHERE worksheet_id=? LIMIT 1', w.id)) return fail(409, 'Already started. Delete it and upload again to change its questions.');
		}
		let rows;
		try {
			rows = body.questions.map((q) => (w ? cleanQ({ ...normImport(q), kind: 'worksheet', week: w.week }, w.id) : cleanQ(normImport(q))));
		} catch (e) { return fail(400, e.message); }
		// bank questions already there (same kind, week and prompt, the seed.sql rule) are skipped, so a re-run adds nothing
		const fresh = w ? rows : await skipExisting(db, rows);
		if (fresh.length) await db.batch(fresh.map((v) => db.prepare(INSERT_Q).bind(...v)));
		return json({ imported: fresh.length, skipped: rows.length - fresh.length });
	}
	if (seg[1] === 'questions' && seg[2] && method === 'PUT') {
		try {
			const v = cleanQ(body);
			await run(db, 'UPDATE questions SET week=?, kind=?, topic=?, difficulty=?, prompt=?, answer=?, options=?, method=? WHERE id=?', ...v.slice(0, 8), Number(seg[2]));
			return json({ ok: true });
		} catch (e) { return fail(400, e.message); }
	}
	if (seg[1] === 'questions' && seg[2] && method === 'DELETE') {
		await run(db, 'UPDATE questions SET active=0 WHERE id=?', Number(seg[2]));
		return json({ ok: true });
	}

	// holidays: days with no play that never break the regularity streak
	if (p === '/holidays' && method === 'GET') return json(await all(db, 'SELECT day, note FROM holidays WHERE kid_id=? ORDER BY day DESC LIMIT 120', kidId));
	if (p === '/holidays' && method === 'POST') {
		const day = String(body.day || '');
		if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail(400, 'Pick a date');
		await run(db, 'INSERT INTO holidays(kid_id, day, note, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(kid_id, day) DO UPDATE SET note=excluded.note', kidId, day, String(body.note || '').trim().slice(0, 60) || null, nowIso());
		return json({ ok: true });
	}
	if (seg[1] === 'holidays' && seg[2] && method === 'DELETE') {
		await run(db, 'DELETE FROM holidays WHERE kid_id=? AND day=?', kidId, seg[2]);
		return json({ ok: true });
	}

	// settings
	if (p === '/settings' && method === 'POST') {
		const allowed = ['player_name', 'team_name', 'start_date', 'week_override', 'daily_goal_min', 'rest_days', 'show_solutions'];
		if (body.show_solutions !== undefined && !['0', '1'].includes(String(body.show_solutions))) return fail(400, 'show_solutions must be 0 or 1');
		for (const k of allowed) {
			if (body[k] === undefined) continue; // eslint-disable-line no-continue
			const v = String(body[k]).slice(0, 80);
			await saveKidSetting(db, kidId, k, v); // the kid's row (and, for kid 1, `settings` too, for a rollback)
		}
		return json(await settingsView(db, kidId));
	}
	if (p === '/settings' && method === 'GET') return json(await settingsView(db, kidId));

	// messages & rewards
	if (p === '/messages' && method === 'GET') return json(await all(db, 'SELECT * FROM messages WHERE kid_id=? ORDER BY id DESC LIMIT 30', kidId));
	if (p === '/messages' && method === 'POST') {
		const text = String(body.body || '').trim().slice(0, 280);
		if (!text) return fail(400, 'Write a message first');
		await run(db, 'INSERT INTO messages(body, created_at, kid_id) VALUES (?, ?, ?)', text, nowIso(), kidId);
		return json({ ok: true });
	}
	if (p === '/rewards' && method === 'GET') return json(await all(db, "SELECT * FROM rewards WHERE kid_id=? AND status != 'archived' ORDER BY status, cost", kidId));
	if (p === '/rewards/rate' && method === 'GET') return json(await earnRate(db, kidId)); // usual and best week's runs, for pricing
	if (p === '/rewards' && method === 'POST') {
		const cost = Math.round(Number(body.cost));
		if (!String(body.title || '').trim() || !(cost > 0)) return fail(400, 'Give the reward a title and a run cost');
		await run(db, 'INSERT INTO rewards(title, cost, kid_id) VALUES (?, ?, ?)', String(body.title).trim().slice(0, 80), cost, kidId);
		return json({ ok: true });
	}
	if (seg[1] === 'rewards' && seg[2] && method === 'POST') {
		const st = body.status;
		if (!['available', 'approved', 'archived'].includes(st)) return fail(400, 'Bad status');
		const rw = await one(db, 'SELECT * FROM rewards WHERE id=? AND kid_id=?', Number(seg[2]), kidId);
		if (!rw) return fail(404, 'Not found');
		await run(db, "UPDATE rewards SET status=?, approved_at=CASE WHEN ?='approved' THEN ? ELSE approved_at END WHERE id=?", st, st, nowIso(), rw.id);
		// approved rewards stay as history; put a fresh copy back on the shelf so it can be earned again
		if (st === 'approved' && rw.status !== 'approved' && body.repeat !== false) await run(db, 'INSERT INTO rewards(title, cost, kid_id) VALUES (?, ?, ?)', rw.title, rw.cost, kidId);
		return json({ ok: true });
	}
	return null;
}
