// Offline play, part 1: the pack the kid app downloads while online (GET /api/offline/pack).
// It holds ready-to-play innings for the next PACK_DAYS days and every catch-up still owed (not the Saturday Match,
// which stays online), one Replay round, and the day rules the phone needs to stay fair offline: rest days, how many
// missions each day allows, and when a missed Toss or Super over lapses. Answers are included so the phone can mark
// balls with no connection (the parent agreed to answers being kept on the device). The server re-checks everything
// when the innings syncs back (offline-sync.js).
import { RUNS_FOR } from '../content.js';
import { all, istDay, nowIso, addDays } from './util.js';
import { getSettings, solutionsShown } from './settings.js';
import { restRules } from './rest.js';
import { upcoming } from './slots.js';
import { lapseDay } from './lapse.js';
import { pick } from './pick.js';
import { publicQ, displayAnswer } from './answers.js';
import { replayToday } from './replay-cap.js';
import { claimedOn } from './offline-rules.js';

export const PACK_DAYS = 7;
export const OFFLINE_KINDS = ['practice', 'puzzle', 'before', 'after'];

// A question as the phone needs it: what the kid sees, plus what marking needs. The worked method only travels when
// the parent's switch shows solutions, the same rule as online.
export function packQuestion(q, kind, sol) {
	return {
		...publicQ(q),
		answer: q.answer,
		display: displayAnswer(q),
		runs: kind === 'revision' ? 0 : RUNS_FOR[q.difficulty] || 4,
		...(sol && q.method ? { method: q.method } : {}),
	};
}

export async function buildPack(db, kidId, now = nowIso()) {
	const today = istDay(now);
	const sol = solutionsShown(await getSettings(db, kidId));
	const { restReason } = await restRules(db, kidId);
	const plans = new Map();
	const planOf = async (week) => {
		if (!plans.has(week)) plans.set(week, await all(db, 'SELECT slot, day FROM week_slots WHERE kid_id=? AND week=?', kidId, week));
		return plans.get(week);
	};
	const missions = [];
	const playable = (await upcoming(db, kidId, today, PACK_DAYS))
		.filter((x) => OFFLINE_KINDS.includes(x.kind) && ['open', 'missed', 'locked'].includes(x.status));
	for (const x of playable) {
		const qs = await pick(db, kidId, x.kind, x.week);
		if (qs.length) {
			missions.push({
				week: x.week,
				slot: x.slot,
				kind: x.kind,
				base: x.base,
				label: x.label,
				hint: x.hint,
				day: x.day,
				lapse_day: lapseDay(x.base, x.day, await planOf(x.week)),
				questions: qs.map((q) => packQuestion(q, x.kind, sol)),
			});
		}
	}
	const sched = await all(db, "SELECT day, COUNT(*) n FROM week_slots WHERE kid_id=? AND day BETWEEN ? AND ? AND slot != 'match' GROUP BY day", kidId, today, addDays(today, PACK_DAYS));
	const allowance = new Map(sched.map((r) => [r.day, r.n]));
	const days = Array.from({ length: PACK_DAYS + 1 }, (_, i) => {
		const day = addDays(today, i);
		return { day, rest: restReason(day), allowance: Math.max(1, allowance.get(day) || 0) };
	});
	const replay = await replayToday(db, kidId, today);
	const replayQs = await pick(db, kidId, 'revision', 0);
	return {
		version: 1,
		kid_id: kidId, // the phone sends it back with each innings; sync rejects innings from another kid's pack (#95)
		generated_at: now,
		today,
		solutions: sol,
		missions,
		days,
		claimed: { [today]: await claimedOn(db, kidId, today) }, // missions already started today, online
		replay: { day: today, left: replay.left, questions: replayQs.map((q) => packQuestion(q, 'revision', sol)) },
	};
}
