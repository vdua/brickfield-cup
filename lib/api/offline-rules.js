// The mission rules of slots.js, checked for the IST day an innings was played rather than for today, so an innings
// played offline on Monday and synced on Wednesday is judged as Monday's. Everything is for one kid (kidId).
import { all, one, addDays } from './util.js';
import { weekSlots } from './slots.js';

const startOfDayIso = (day) => new Date(`${day}T00:00:00+05:30`).toISOString();

// Distinct missions (week + slot) dated `day` or later that were started on `day`: they use up that day's allowance.
export async function claimedOn(db, kidId, day, except = null) {
	const rows = await all(db, `SELECT DISTINCT s.week, s.slot FROM sessions s JOIN week_slots w ON w.kid_id=s.kid_id AND w.week=s.week AND w.slot=s.slot
    WHERE s.kid_id=? AND s.kind != 'worksheet' AND s.started_at >= ? AND s.started_at < ? AND w.day >= ?`, kidId, startOfDayIso(day), startOfDayIso(addDays(day, 1)), day);
	return rows.filter((r) => !(except && r.week === except.week && r.slot === except.slot)).length;
}

const WHY = {
	done: 'already played',
	locked: 'not open yet on that day',
	skip: 'a rest day or holiday',
	na: 'no questions for it',
	unpublished: 'the week was not published',
	lapsed: 'its time had passed',
};

// Could mission week/slot of kind `kind` be played on `day`? Returns { ok: true } or { ok: false, reason }.
export async function missionAllowedOn(db, kidId, { week, slot, kind }, day) {
	const w = await weekSlots(db, kidId, week, day);
	const s = w?.slots.find((x) => x.slot === slot);
	if (!s || s.kind !== kind) return { ok: false, reason: 'not in the plan' };
	if (s.status !== 'open' && s.status !== 'missed') return { ok: false, reason: WHY[s.status] || s.status };
	if (s.status === 'open') { // same allowance as online: the missions scheduled that day; late catch-ups are exempt
		const sched = (await one(db, "SELECT COUNT(*) n FROM week_slots WHERE kid_id=? AND day=? AND slot != 'match'", kidId, day))?.n || 0;
		if (await claimedOn(db, kidId, day, { week, slot }) >= Math.max(1, sched)) return { ok: false, reason: "over that day's mission limit" };
	}
	return { ok: true };
}
