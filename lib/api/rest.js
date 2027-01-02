// Rest weekdays (the kid's rest_days; default Friday) and parent-set holidays: days with no play that never break the streak.
// The parent can cancel a weekly rest day on that day itself (table rest_cancels): it is then a normal day.
import { all, one, run, nowIso, istDay, json, fail } from './util.js';

const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 = Sunday ... 5 = Friday

// Days whose weekly rest the parent cancelled. Empty until migrations/2026-12-rest-cancels.sql has run, so code deployed
// before the migration keeps working (only cancelling fails).
async function cancelledDays(db, kidId) {
	try {
		return new Set((await all(db, 'SELECT day FROM rest_cancels WHERE kid_id=?', kidId)).map((r) => r.day));
	} catch {
		return new Set();
	}
}

// restReason(day) returns why the day is not a working day, or null.
// weeklyRest(day) is true when the day falls on a weekly rest weekday, cancelled or not.
export async function restRules(db, kidId) {
	const k = await one(db, 'SELECT rest_days FROM kids WHERE id=?', kidId);
	const weekdays = String(k ? k.rest_days : '5').split(',').filter((x) => x.trim() !== '').map(Number);
	const holidays = new Map((await all(db, 'SELECT day, note FROM holidays WHERE kid_id=?', kidId)).map((h) => [h.day, h.note || 'holiday']));
	const cancelled = await cancelledDays(db, kidId);
	const weeklyRest = (d) => weekdays.includes(weekday(d));
	const restReason = (d) => {
		if (holidays.has(d)) return `holiday: ${holidays.get(d)}`;
		return weeklyRest(d) && !cancelled.has(d) ? 'rest day' : null;
	};
	return { restReason, weeklyRest, cancelled };
}

// Today's weekly rest day as the parent dashboard shows it: { day, restDay, cancelled }.
// restDay: today is a weekly rest day (not a holiday), so the parent may cancel it or, once cancelled, bring it back.
export async function restTodayView(db, kidId, today = istDay(nowIso())) {
	const { restReason, weeklyRest, cancelled } = await restRules(db, kidId);
	const holiday = (restReason(today) || '').startsWith('holiday');
	return { day: today, restDay: weeklyRest(today) && !holiday, cancelled: cancelled.has(today) };
}

// POST /parent/rest-today/cancel makes today a normal day; DELETE puts the rest day back. Only today, and only on a rest day.
export async function restParentRoutes({
	db, kidId, method, seg,
}) {
	if (seg[1] !== 'rest-today') return null;
	const today = istDay(nowIso());
	if (method === 'GET' && !seg[2]) return json(await restTodayView(db, kidId, today));
	if (seg[2] !== 'cancel' || !['POST', 'DELETE'].includes(method)) return null;
	const v = await restTodayView(db, kidId, today);
	if (!v.restDay) return fail(409, 'Today is not a rest day, so there is nothing to cancel.');
	try {
		if (method === 'POST') await run(db, 'INSERT OR IGNORE INTO rest_cancels(kid_id, day, created_at) VALUES (?, ?, ?)', kidId, today, nowIso());
		else await run(db, 'DELETE FROM rest_cancels WHERE kid_id=? AND day=?', kidId, today);
	} catch {
		return fail(503, 'The database needs an update first (migrations/2026-12-rest-cancels.sql).');
	}
	return json(await restTodayView(db, kidId, today));
}
