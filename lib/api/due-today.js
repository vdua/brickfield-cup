// "Due today" on the parent overview (GET /parent/overview/today): today's missions, and what would leave the kid with
// nothing to play: a mission today with no questions, this week or next week unpublished or without questions, and
// missions still owed from earlier days.
import { ROADMAP } from '../content.js';
import { all, one, istDay, nowIso, addDays } from './util.js';
import { getSettings, currentWeek } from './settings.js';
import { weekSlots, owedSlots, slotContext } from './slots.js';
import { restTodayView } from './rest.js';

export const SOON_DAYS = 3; // warn about next week once it starts within this many days

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);

// Pure: the warnings for one overview. weeks: [{ week, topic, start, published, questions }] for this week and next.
export function dueWarnings({
	today, missions, owed, weeks,
}) {
	const out = [];
	for (const m of missions) {
		if (m.status === 'na') {
			out.push({
				type: 'empty', week: m.week, slot: m.slot, kind: m.kind, text: `${m.label} (week ${m.week}) is due today but has no ${m.kind === 'worksheet' ? 'worksheet' : 'questions'} yet.`,
			});
		}
	}
	for (const w of weeks) {
		const startsIn = daysBetween(today, w.start);
		const current = startsIn <= 0;
		if (current || startsIn <= SOON_DAYS) {
			const what = current ? `This week (week ${w.week}, ${w.topic}) isn't published, so your kid has no missions.` : `Week ${w.week} (${w.topic}) starts ${w.start} and isn't published yet, so your kid has no missions from that day.`;
			if (!w.published) out.push({ type: 'unpublished', week: w.week, text: what });
			if (!w.questions) out.push({ type: 'no-questions', week: w.week, text: `Week ${w.week} (${w.topic}) has no questions loaded yet.` });
		}
	}
	if (owed) out.push({ type: 'owed', count: owed, text: `${owed} mission${owed === 1 ? '' : 's'} from earlier days ${owed === 1 ? 'is' : 'are'} still owed.` });
	return out;
}

export async function dueToday(db, kidId) {
	const today = istDay(nowIso());
	const shared = await slotContext(db, kidId);
	const cur = currentWeek(await getSettings(db, kidId));
	const missions = [];
	for (const { week } of await all(db, 'SELECT DISTINCT week FROM week_slots WHERE kid_id=? AND day=? ORDER BY week', kidId, today)) {
		missions.push(...(await weekSlots(db, kidId, week, today, shared)).slots.filter((x) => x.day === today));
	}
	const owed = (await owedSlots(db, kidId, today, 0, shared)).length;
	const weeks = [];
	for (const wk of [cur, cur + 1].filter((n) => ROADMAP[n - 1])) {
		const r = ROADMAP[wk - 1];
		weeks.push({
			week: wk,
			topic: r.topic,
			start: r.start,
			end: addDays(r.start, 6),
			published: !!(await one(db, 'SELECT 1 x FROM week_slots WHERE kid_id=? AND week=? LIMIT 1', kidId, wk)),
			questions: (await one(db, 'SELECT COUNT(*) n FROM questions WHERE active=1 AND week=?', wk))?.n || 0,
		});
	}
	return {
		dueToday: {
			today,
			missions,
			owed,
			weeks,
			warnings: dueWarnings({ today, missions, owed, weeks }),
			rest: await restTodayView(db, kidId, today), // today's weekly rest day, which the parent can cancel
		},
	};
}
