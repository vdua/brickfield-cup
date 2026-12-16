// Before and after checks only mean something close to the week's teaching, so a missed one lapses instead of staying owed.
// - Toss (before-check): lapses on the day of the same plan week's Super over, since a before-check can't come after the
//   after-check; or the day after its own date when the week has no Super over.
// - Super over (after-check): can be caught up for OVER_GRACE_DAYS days after its date, then lapses.
// Nets, Spin puzzle and Match keep the catch-up rule. A lapsed mission can't be started, isn't shown to the kid and isn't owed.
// Like a miss, it still keeps the week from counting as clean (Full Match). Moving it to a later date makes it playable again.
import { addDays } from './util.js';

export const OVER_GRACE_DAYS = 3;

// The IST day from which a missed mission of base `base` dated `day` has lapsed, or null if it never lapses.
// plan: the week's [{ slot, day }] rows.
export function lapseDay(base, day, plan) {
	if (base === 'toss') {
		const over = plan.find((r) => r.slot === 'over');
		return over && over.day > day ? over.day : addDays(day, 1);
	}
	if (base === 'over') return addDays(day, OVER_GRACE_DAYS + 1);
	return null;
}

export function isLapsed(base, day, plan, today) {
	const from = lapseDay(base, day, plan);
	return !!from && today >= from;
}
