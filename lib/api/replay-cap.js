// Replay is capped at REPLAY_ROUNDS_PER_DAY rounds a day (IST). A round counts once he has answered at least one ball
// in it, finished or not. Opening Replay again the same day resumes the unfinished round instead of starting a new one,
// so leaving the app mid-round no longer burns a fresh round. A round opened and left with no answer does not count.
import { all, istDay, nowIso } from './util.js';
import { resumeSession } from './resume.js';

export const REPLAY_ROUNDS_PER_DAY = 2;

// Today's Replay rounds: how many count toward the cap, and the newest unfinished one (if any) to carry on with.
export async function replayToday(db, kidId, today = istDay(nowIso())) {
	const since = new Date(Date.now() - 2 * 864e5).toISOString(); // bounded scan; the IST day filter below is exact
	const rows = await all(
		db,
		`SELECT s.*, (SELECT COUNT(*) FROM attempts a WHERE a.session_id=s.id) answered
      FROM sessions s WHERE s.kid_id=? AND s.kind='revision' AND s.started_at >= ? ORDER BY s.id`,
		kidId,
		since,
	);
	const mine = rows.filter((r) => istDay(r.started_at) === today);
	const used = mine.filter((r) => r.answered > 0).length;
	const open = [...mine].reverse().find((r) => !r.ended_at) || null;
	return { used, left: Math.max(0, REPLAY_ROUNDS_PER_DAY - used), open };
}

export const CAP_MESSAGE = `That's ${REPLAY_ROUNDS_PER_DAY} Replay rounds today, the most for one day. Great work! Come back tomorrow to fix more.`;

// For POST /session/start with kind 'revision': resume today's unfinished round, refuse past the cap, or null to start one.
export async function replayStart(db, kidId) {
	const t = await replayToday(db, kidId);
	if (t.open) return { resume: await resumeSession(db, t.open) };
	if (!t.left) return { capped: CAP_MESSAGE };
	return null;
}
