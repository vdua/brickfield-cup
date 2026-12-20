// Weekly worksheets (the Saturday Match): parent upload (questions + printable PDF with OMR sheet), kid download, and OMR-style submission.
import { json, fail, all, one, run, nowIso, istDay } from './util.js';
import { cleanQ, INSERT_Q, normImport } from './clean-question.js';
import { publicQ } from './answers.js';
import { sheetQuestions, submitWorksheet } from './worksheet-play.js';
import { submitExtra } from './extra-sheets.js';
import { parseRunsTable, tableOf } from './runs-table.js';
import { HAS_QUESTIONS } from './slots.js';
import { ROADMAP } from '../content.js';

const MAX_PDF_B64 = 1_800_000; // D1 rows are capped at 2 MB
const WEEK_ERROR = `week must be a whole number from 1 to ${ROADMAP.length}`;
const validWeek = (w) => Number.isInteger(w) && w >= 1 && w <= ROADMAP.length;

// The clock: null (or blank) means no limit, otherwise 1 to 240 whole minutes. Returns { limit } or { error }.
const parseLimit = (raw) => {
	if (raw === null || raw === undefined || raw === '') return { limit: null };
	const limit = Math.round(Number(raw));
	return limit >= 1 && limit <= 240 ? { limit } : { error: 'time_limit_min must be between 1 and 240 minutes' };
};

const summary = (w) => ({
	id: w.id,
	title: w.title,
	set_date: w.set_date,
	week: w.week,
	questions: w.questions,
	has_pdf: !!w.has_pdf,
	mode: w.mode,
	time_limit_min: w.time_limit_min,
	runs_table: tableOf(w),
	extra: !!w.extra,
	in_progress: !!w.in_progress,
	done_session: w.done_session || null,
	score: w.done_session ? w.done_score : null,
	total: w.done_session ? w.done_total : null,
	runs: w.done_session ? w.done_runs : null,
	wickets: w.done_session ? w.done_wickets : null,
	late: w.done_session ? !!w.done_late : null,
});

async function listWorksheets(db, limit) {
	return all(db, `SELECT w.*, (SELECT COUNT(*) FROM questions q WHERE q.worksheet_id=w.id AND q.active=1) questions,
      EXISTS (SELECT 1 FROM worksheet_files f WHERE f.worksheet_id=w.id) has_pdf,
      EXISTS (SELECT 1 FROM sessions s WHERE s.worksheet_id=w.id AND s.ended_at IS NULL) in_progress,
      (SELECT s.id FROM sessions s WHERE s.worksheet_id=w.id AND s.ended_at IS NOT NULL ORDER BY s.id DESC LIMIT 1) done_session,
      (SELECT s.score FROM sessions s WHERE s.worksheet_id=w.id AND s.ended_at IS NOT NULL ORDER BY s.id DESC LIMIT 1) done_score,
      (SELECT s.total FROM sessions s WHERE s.worksheet_id=w.id AND s.ended_at IS NOT NULL ORDER BY s.id DESC LIMIT 1) done_total,
      (SELECT s.runs FROM sessions s WHERE s.worksheet_id=w.id AND s.ended_at IS NOT NULL ORDER BY s.id DESC LIMIT 1) done_runs,
      (SELECT s.wickets FROM sessions s WHERE s.worksheet_id=w.id AND s.ended_at IS NOT NULL ORDER BY s.id DESC LIMIT 1) done_wickets,
      (SELECT s.late FROM sessions s WHERE s.worksheet_id=w.id AND s.ended_at IS NOT NULL ORDER BY s.id DESC LIMIT 1) done_late
    FROM worksheets w WHERE w.active=1 AND ${HAS_QUESTIONS} ORDER BY w.set_date DESC, w.id DESC LIMIT ?`, limit);
}

export async function worksheetParentRoutes({ db, method, body, seg }) {
	if (seg[1] !== 'worksheets') return null;
	if (!seg[2] && method === 'POST') {
		const title = String(body.title || '').trim().slice(0, 120);
		const setDate = String(body.set_date || istDay(nowIso()));
		if (!title) return fail(400, 'Give the worksheet a title');
		if (!/^\d{4}-\d{2}-\d{2}$/.test(setDate)) return fail(400, 'set_date must look like 2026-11-24');
		if (body.questions !== undefined && !Array.isArray(body.questions)) return fail(400, 'questions must be a list');
		if (body.pdf_base64 && String(body.pdf_base64).length > MAX_PDF_B64) return fail(413, 'PDF is too big (limit about 1.3 MB). Compress it or drop images.');
		const week = Number(body.week);
		if (!validWeek(week)) return fail(400, WEEK_ERROR);
		let rows;
		try { rows = (body.questions || []).map((q) => cleanQ({ ...normImport(q), kind: 'worksheet', week: body.week })); } catch (e) { return fail(400, e.message); }
		const mode = body.mode === 'paper' ? 'paper' : 'screen';
		const { limit, error } = parseLimit(body.time_limit_min);
		if (error) return fail(400, error);
		const table = parseRunsTable(body.runs_table);
		if (table.error) return fail(400, table.error);
		const extra = body.extra ? 1 : 0; // extra practice: played any time, on screen or paper, never a Match
		const w = await run(db, 'INSERT INTO worksheets(title, set_date, week, mode, time_limit_min, runs_table, extra, created_at) VALUES (?,?,?,?,?,?,?,?)', title, setDate, week, mode, limit, table.text, extra, nowIso());
		const id = w.meta?.last_row_id;
		if (rows.length) await db.batch(rows.map((v) => db.prepare(INSERT_Q).bind(...v.slice(0, 8), id)));
		if (body.pdf_base64) await run(db, 'INSERT INTO worksheet_files(worksheet_id, pdf_base64) VALUES (?, ?)', id, String(body.pdf_base64));
		return json({
			id,
			extra: !!extra,
			questions: rows.length,
			has_pdf: !!body.pdf_base64,
			mode,
			time_limit_min: limit,
			runs_table: tableOf({ runs_table: table.text }),
		});
	}
	if (seg[2] && !seg[3] && method === 'PUT') { // { mode?, time_limit_min? (null = no clock), runs_table? (null = global), week?, set_date? }
		const w = await one(db, 'SELECT * FROM worksheets WHERE id=? AND active=1', Number(seg[2]));
		if (!w) return fail(404, 'Not found');
		if (body.mode !== undefined && !['screen', 'paper'].includes(body.mode)) return fail(400, 'mode must be screen or paper');
		const lim = body.time_limit_min === undefined ? { limit: w.time_limit_min } : parseLimit(body.time_limit_min);
		if (lim.error) return fail(400, lim.error);
		const table = body.runs_table === undefined ? { text: w.runs_table } : parseRunsTable(body.runs_table);
		if (table.error) return fail(400, table.error);
		const moving = body.week !== undefined || body.set_date !== undefined;
		const week = body.week === undefined ? w.week : Number(body.week);
		const setDate = body.set_date === undefined ? w.set_date : String(body.set_date);
		// only a week that is being sent is checked, so a legacy week-0 row can still have its other settings edited
		if (body.week !== undefined && !validWeek(week)) return fail(400, WEEK_ERROR);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(setDate)) return fail(400, 'set_date must look like 2026-11-24');
		if (await one(db, 'SELECT id FROM sessions WHERE worksheet_id=? AND ended_at IS NOT NULL LIMIT 1', w.id)) return fail(409, 'Already handed in. Its result was decided with the old settings.');
		if (moving && await one(db, 'SELECT id FROM sessions WHERE worksheet_id=? LIMIT 1', w.id)) return fail(409, 'Already started. Delete it and upload again to move it.');
		const mode = body.mode || w.mode;
		await db.batch([
			db.prepare('UPDATE worksheets SET mode=?, time_limit_min=?, runs_table=?, week=?, set_date=? WHERE id=?').bind(mode, lim.limit, table.text, week, setDate, w.id),
			db.prepare('UPDATE questions SET week=? WHERE worksheet_id=?').bind(week, w.id),
			db.prepare('UPDATE sessions SET source=? WHERE worksheet_id=? AND ended_at IS NULL').bind(mode === 'paper' ? 'paper' : 'app', w.id), // an innings already open follows the new mode
		]);
		return json({
			ok: true,
			mode,
			time_limit_min: lim.limit,
			runs_table: tableOf({ runs_table: table.text }),
			week,
			set_date: setDate,
		});
	}
	if (seg[2] && seg[3] === 'pdf' && method === 'POST') {
		const b64 = String(body.pdf_base64 || '');
		if (!b64 || b64.length > MAX_PDF_B64) return fail(400, 'Send pdf_base64 (under about 1.3 MB)');
		if (!(await one(db, 'SELECT id FROM worksheets WHERE id=?', Number(seg[2])))) return fail(404, 'Not found');
		await run(db, 'INSERT INTO worksheet_files(worksheet_id, pdf_base64) VALUES (?, ?) ON CONFLICT(worksheet_id) DO UPDATE SET pdf_base64=excluded.pdf_base64', Number(seg[2]), b64);
		return json({ ok: true });
	}
	if (seg[2] && !seg[3] && method === 'DELETE') {
		await run(db, 'UPDATE worksheets SET active=0 WHERE id=?', Number(seg[2]));
		await run(db, 'UPDATE questions SET active=0 WHERE worksheet_id=?', Number(seg[2]));
		return json({ ok: true });
	}
	return null;
}

export async function worksheetKidRoutes({ db, method, body, seg }) {
	if (seg[0] !== 'worksheets') return null;
	if (!seg[1] && method === 'GET') return json((await listWorksheets(db, 30)).map(summary));

	const id = Number(seg[1]);
	const w = await one(db, 'SELECT * FROM worksheets WHERE id=? AND active=1', id);
	if (!w) return fail(404, 'No such worksheet');

	if (seg[2] === 'pdf' && method === 'GET') {
		const f = await one(db, 'SELECT pdf_base64 FROM worksheet_files WHERE worksheet_id=?', id);
		if (!f) return fail(404, 'This worksheet has no PDF');
		const bin = atob(f.pdf_base64);
		const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
		const name = `${w.set_date}-${w.title}`.replace(/[^A-Za-z0-9._-]+/g, '-');
		return new Response(bytes, { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}.pdf"`, 'cache-control': 'private, max-age=300' } });
	}
	if (!seg[2] && method === 'GET') {
		const qs = await sheetQuestions(db, id);
		const done = await one(db, 'SELECT id FROM sessions WHERE worksheet_id=? AND ended_at IS NOT NULL ORDER BY id DESC LIMIT 1', id);
		return json({
			worksheet: {
				id: w.id,
				title: w.title,
				set_date: w.set_date,
				week: w.week,
				mode: w.mode,
				time_limit_min: w.time_limit_min,
				runs_table: tableOf(w),
				extra: !!w.extra,
			},
			questions: qs.map(publicQ),
			done_session: done?.id || null,
		});
	}

	if (seg[2] === 'submit' && method === 'POST') return w.extra ? submitExtra({ db, w, body }) : submitWorksheet({ db, w, body }); // answers = { "<question_id>": "<option index or typed answer>" | null }
	return null;
}
