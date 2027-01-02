// Offline play, part 2: innings played on the phone with no connection come back here (POST /api/offline/sync).
// The server stays the judge: it re-marks every answer, re-checks the mission rules for the IST day the innings was
// played (offline-rules.js), and settles it with the times it was really played, so runs, wickets, streak, byes and
// badges land on the right day. Each innings carries a client id, recorded in offline_innings, so sending it twice
// (a retry, two tabs, a lost reply) never counts it twice.
// An innings that no longer fits the rules (the mission was already played on another device, or it was over the
// day's limit) is still kept, as practice that counts for nothing (extra=1, no runs), so his answers and mistakes are
// never lost: wrong ones still go to Replay.
// Every innings is recorded for the request's kid (kidId); a client id another kid already used is rejected, and so is
// an innings whose pack was another kid's (its kid_id, #95).
import { RUNS_FOR, MISTAKES } from '../content.js';
import { json, fail, all, one, run, nowIso, istDay } from './util.js';
import { isCorrect } from './answers.js';
import { getSettings, currentWeek } from './settings.js';
import { settleSession } from './finish.js';
import { missionAllowedOn } from './offline-rules.js';
import { OFFLINE_KINDS, buildPack } from './offline-pack.js';

export const MAX_PER_SYNC = 30;
const MAX_AGE_MS = 30 * 864e5;
const FUTURE_SLACK_MS = 10 * 60000;
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const KINDS = [...OFFLINE_KINDS, 'revision'];
const SKIP_ROW = 'INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, created_at) VALUES (?, ?, NULL, 0, 0, 0, 1, ?)';

const ms = (iso) => (typeof iso === 'string' ? Date.parse(iso) : NaN);
const inWindow = (t, now) => Number.isFinite(t) && t <= now + FUTURE_SLACK_MS && t >= now - MAX_AGE_MS;
const clamp = (t, lo, hi) => Math.min(hi, Math.max(lo, t));
const iso = (t) => new Date(t).toISOString();

// Clean up what the phone sent: known kind, real question ids (at most 20), one answer per question, sane times.
async function readInnings(db, it, nowMs) {
	if (!KINDS.includes(it.kind)) return { error: 'Unknown kind' };
	const ids = [...new Set((Array.isArray(it.question_ids) ? it.question_ids : []).map(Number).filter(Number.isInteger))].slice(0, 20);
	if (!ids.length) return { error: 'No questions' };
	const rows = await all(db, `SELECT * FROM questions WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
	const byId = new Map(rows.map((q) => [q.id, q]));
	const qids = ids.filter((id) => byId.has(id));
	if (!qids.length) return { error: 'No questions' };
	let started = ms(it.started_at);
	let ended = it.ended_at ? ms(it.ended_at) : null;
	const trusted = inWindow(started, nowMs) && (ended === null || (inWindow(ended, nowMs) && ended >= started));
	if (!trusted) {
		started = nowMs;
		ended = ended === null ? null : nowMs;
	}
	const seen = new Set();
	const answers = [];
	const fresh = (a) => {
		const qid = Number(a?.question_id);
		if (!qids.includes(qid) || seen.has(qid)) return false;
		seen.add(qid);
		return true;
	};
	for (const a of (Array.isArray(it.answers) ? it.answers : []).filter(fresh)) {
		const qid = Number(a.question_id);
		const at = ms(a.at);
		answers.push({
			q: byId.get(qid),
			given: String(a.given ?? '').slice(0, 200),
			time_ms: Math.max(0, Math.min(3600000, Number(a.time_ms) || 0)),
			at: Number.isFinite(at) ? clamp(at, started, ended ?? nowMs) : (ended ?? nowMs),
			mistake: MISTAKES.includes(a.mistake) ? a.mistake : null,
		});
	}
	return {
		kind: it.kind,
		week: Number(it.week) || 0,
		slot: it.slot ? String(it.slot) : null,
		qids,
		answers,
		started,
		ended,
		trusted,
		away_s: Number(it.away_s) || 0,
		away_count: Number(it.away_count) || 0,
	};
}

// Decide how the innings counts: 'saved' (a mission or Replay, settled as if played online) or 'practice' (kept only).
async function decide(db, kidId, x) {
	if (!x.trusted) return { status: 'practice', reason: 'its time could not be trusted' };
	if (x.kind === 'revision') return { status: 'saved' };
	const ok = await missionAllowedOn(db, kidId, x, istDay(iso(x.started)));
	return ok.ok ? { status: 'saved' } : { status: 'practice', reason: ok.reason };
}

async function record(db, kidId, x) {
	const d = await decide(db, kidId, x);
	const practice = d.status === 'practice';
	const week = x.week || currentWeek(await getSettings(db, kidId));
	// practice is always settled straight away; a saved one stays open (resumable) if he retired it offline
	const ended = x.ended ?? (practice ? Math.max(x.started, ...x.answers.map((a) => a.at)) : null);
	const r = await run(
		db,
		"INSERT INTO sessions(kind, week, question_ids, started_at, total, slot, source, extra, kid_id) VALUES (?, ?, ?, ?, ?, ?, 'offline', ?, ?)",
		x.kind,
		week,
		JSON.stringify(x.qids),
		iso(x.started),
		x.qids.length,
		practice || x.kind === 'revision' ? null : x.slot,
		practice ? 1 : 0,
		kidId,
	);
	const sid = r.meta?.last_row_id;
	const marked = x.answers.map((a) => {
		const correct = isCorrect(a.q, a.given);
		const runs = correct && !practice && x.kind !== 'revision' ? RUNS_FOR[a.q.difficulty] || 4 : 0;
		return { ...a, correct, runs };
	});
	await db.batch([
		db.prepare("INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_start', ?, ?, ?, ?)").bind(`${x.kind} offline`, sid, iso(x.started), kidId),
		...marked.map((m) => db.prepare('INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, mistake, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
			.bind(sid, m.q.id, m.given, m.correct ? 1 : 0, m.time_ms, m.runs, m.given.trim() === '' ? 1 : 0, m.correct ? null : m.mistake, iso(m.at))),
	]);
	const sess = await one(db, 'SELECT * FROM sessions WHERE id=?', sid);
	if (ended === null) return { ...d, session_id: sid, open: true };
	if (!practice) {
		const done = await settleSession(db, sess, { ended: iso(ended), away_s: x.away_s, away_count: x.away_count });
		return { ...d, session_id: sid, runs: done.session.runs, wickets: done.session.wickets, bonus: done.bonus.runs, badges: done.newBadges.map((b) => b.code) };
	}
	// practice: the same as an extra worksheet, settled with no runs and no wickets, and no bonus or badges
	const missing = x.qids.filter((id) => !marked.some((m) => m.q.id === id));
	const score = marked.filter((m) => m.correct).length;
	await db.batch([
		...missing.map((qid) => db.prepare(SKIP_ROW).bind(sid, qid, iso(ended))),
		db.prepare('UPDATE sessions SET ended_at=?, score=?, runs=0, wickets=0, duration_s=? WHERE id=?')
			.bind(iso(ended), score, Math.round((ended - x.started) / 1000), sid),
		db.prepare("INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_end', ?, ?, ?, ?)")
			.bind(`${score}/${x.qids.length} offline practice`, sid, iso(ended), kidId),
	]);
	return { ...d, session_id: sid, runs: 0 };
}

async function syncOne(db, kidId, it, now) {
	const cid = String(it?.client_id ?? '');
	if (!ID_RE.test(cid)) return { client_id: cid, status: 'rejected', reason: 'bad client id' };
	// played from another kid's pack on a shared phone; innings stored before packs named their kid count as this kid's
	if (it.kid_id != null && Number(it.kid_id) !== kidId) return { client_id: cid, status: 'rejected', reason: 'another kid' };
	const claim = await run(db, "INSERT OR IGNORE INTO offline_innings(client_id, status, created_at, kid_id) VALUES (?, 'pending', ?, ?)", cid, now, kidId);
	if (!claim.meta?.changes) {
		const prev = await one(db, 'SELECT session_id, status FROM offline_innings WHERE client_id=? AND kid_id=?', cid, kidId);
		if (!prev) return { client_id: cid, status: 'rejected', reason: 'client id already used' }; // another kid's
		return { client_id: cid, status: 'already', session_id: prev?.session_id ?? null };
	}
	try {
		const x = await readInnings(db, it, Date.parse(now));
		if (x.error) {
			await run(db, "UPDATE offline_innings SET status='rejected' WHERE client_id=? AND kid_id=?", cid, kidId);
			return { client_id: cid, status: 'rejected', reason: x.error };
		}
		const r = await record(db, kidId, x);
		await run(db, 'UPDATE offline_innings SET session_id=?, status=? WHERE client_id=? AND kid_id=?', r.session_id, r.status, cid, kidId);
		return { client_id: cid, ...r };
	} catch (e) {
		await run(db, 'DELETE FROM offline_innings WHERE client_id=? AND kid_id=?', cid, kidId); // not recorded: let the phone try again
		throw e;
	}
}

export async function syncInnings(db, kidId, items, now = nowIso()) {
	const list = (Array.isArray(items) ? items : []).slice(0, MAX_PER_SYNC)
		.sort((a, b) => String(a?.started_at).localeCompare(String(b?.started_at))); // oldest first: streak days in order
	const results = [];
	for (const it of list) results.push(await syncOne(db, kidId, it, now));
	return results;
}

export async function offlineRoutes({
	db, kidId, path, method, body,
}) {
	if (path === '/offline/pack' && method === 'GET') return json(await buildPack(db, kidId));
	if (path === '/offline/sync' && method === 'POST') {
		try {
			await one(db, 'SELECT 1 x FROM offline_innings LIMIT 1');
		} catch {
			return fail(503, 'Offline sync needs the database update in migrations/2026-12-offline-sync.sql');
		}
		return json({ results: await syncInnings(db, kidId, body.innings) });
	}
	return null;
}
