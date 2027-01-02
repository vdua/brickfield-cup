// Regularity streak: one bonus per working day (1, 2, ... capped at BONUS_MAX runs).
// A working day is not a rest day, not a holiday, and has a playable mission scheduled on it.
// Missing one resets the streak; any other day is skipped and never breaks it.
// Replay (revision) is an extra: it never counts toward the streak, its bonus or its wickets. Neither does a worksheet handed in late, nor an extra worksheet (see extra-sheets.js).
// Every WICKETS_PER_OUT wickets (wrong or skipped answers) are an all out: it costs ALL_OUT_PENALTY runs (see awardAllOuts) but never touches the streak.
import { all, one, run, istDay, nowIso, addDays } from './util.js';
import { restRules } from './rest.js';
import { playableDays } from './slots.js';

export { restRules };

export const BONUS_MAX = 6;
export const WICKETS_PER_OUT = 10;
export const ALL_OUT_PENALTY = 10;
// off(day) returns why the day is not a working day (rest day, holiday, nothing scheduled), or null.
export async function workdayRules(db, kidId) {
	const { restReason } = await restRules(db, kidId);
	const playable = await playableDays(db, kidId);
	const off = (d) => restReason(d) || (playable.has(d) ? null : 'nothing scheduled');
	return { restReason, off };
}

const missedWorkingDay = (restReason, from, to) => {
	for (let d = addDays(from, 1); d < to; d = addDays(d, 1)) if (!restReason(d)) return true;
	return false;
};

// sessions: [{ day, wickets }] oldest first. Pure, so it can be tested without a database.
export function replay(sessions, restReason, today) {
	let streak = 0; let wick = 0; let outs = 0; let
		last = null;
	const dayBonus = new Map();
	for (const { day, wickets } of sessions) {
		if (!restReason(day)) {
			if (day !== last) {
				if (last && missedWorkingDay(restReason, last, day)) streak = 0;
				streak += 1;
				dayBonus.set(day, Math.min(streak, BONUS_MAX));
				last = day;
			}
			wick += wickets;
			while (wick >= WICKETS_PER_OUT) { wick -= WICKETS_PER_OUT; outs += 1; }
		}
	}
	const todayOff = !!restReason(today);
	const lapsed = last && last !== today && missedWorkingDay(restReason, last, today);
	const current = lapsed ? 0 : streak;
	const playedToday = last === today;
	return {
		streak: current,
		dayBonus,
		wicketsLeft: WICKETS_PER_OUT - wick,
		wickets: wick,
		outs,
		nextBonus: playedToday || todayOff ? null : Math.min(current + 1, BONUS_MAX),
		playedToday,
	};
}

const countedSessions = (db, kidId) => all(db, "SELECT id, ended_at, wickets FROM sessions WHERE kid_id=? AND ended_at IS NOT NULL AND kind != 'revision' AND late = 0 AND extra = 0 ORDER BY ended_at, id", kidId);
const toReplay = (rows) => rows.map((r) => ({ day: istDay(r.ended_at), wickets: r.wickets }));

export async function streakState(db, kidId, today = istDay(nowIso())) {
	const { restReason, off } = await workdayRules(db, kidId);
	const st = replay(toReplay(await countedSessions(db, kidId)), off, today);
	return { ...st, rest: restReason(today), idle: !restReason(today) && !!off(today) };
}

// The reason today is not a working day, or null. Used to block new sessions.
export async function restToday(db, kidId) {
	return (await restRules(db, kidId)).restReason(istDay(nowIso()));
}

// Pays the day's bonus once, on the first finished session of a working day. Returns { runs, streak }.
export async function awardBonus(db, kidId, endedAt) {
	const day = istDay(endedAt);
	const st = await streakState(db, kidId, day);
	const runs = st.dayBonus.get(day) || 0;
	if (!runs || await one(db, 'SELECT 1 x FROM daily_bonus WHERE kid_id=? AND day=?', kidId, day)) return { runs: 0, streak: st.streak };
	await run(db, 'INSERT INTO daily_bonus(kid_id, day, runs, created_at) VALUES (?, ?, ?, ?)', kidId, day, runs, endedAt);
	return { runs, streak: st.streak };
}

// Charges ALL_OUT_PENALTY runs for every all out (10 wickets) this finished session completed: the outs after it
// minus the outs before it, so older sessions are never charged retroactively. One row per session, so a repeat is ignored.
// Counted over the session's own kid.
export async function awardAllOuts(db, session) {
	if (session.kind === 'revision' || session.late) return { outs: 0, runs: 0 };
	const { off } = await workdayRules(db, session.kid_id);
	const rows = await countedSessions(db, session.kid_id);
	const today = istDay(session.ended_at);
	const before = replay(toReplay(rows.filter((r) => r.id !== session.id)), off, today).outs;
	const outs = replay(toReplay(rows), off, today).outs - before;
	if (outs <= 0) return { outs: 0, runs: 0 };
	const runs = outs * ALL_OUT_PENALTY;
	await run(db, 'INSERT OR IGNORE INTO all_outs(session_id, outs, runs, created_at) VALUES (?, ?, ?, ?)', session.id, outs, runs, session.ended_at);
	return { outs, runs };
}
