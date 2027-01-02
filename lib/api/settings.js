import { ROADMAP } from '../content.js';
import { all, one } from './util.js';
import { KID_SETTING_COLUMNS } from './family.js';

// The settings one kid plays by: the site-wide rows of `settings` plus the kid's own settings from `kids`, under the
// old `settings` key names and as strings (as `settings` stores them), so every existing comparison keeps working:
// { player_name, team_name, start_date, week_override, daily_goal_min, rest_days, show_solutions, ...site-wide keys }.
// A kid with no row gets only the site-wide keys (and so the defaults everywhere).
export async function getSettings(db, kidId) {
	const site = (await all(db, 'SELECT key, value FROM settings'))
		.filter((r) => !Object.hasOwn(KID_SETTING_COLUMNS, r.key)) // per-kid keys there are only kid 1's rollback copy
		.map((r) => [r.key, r.value]);
	const kid = await one(db, 'SELECT * FROM kids WHERE id=?', kidId);
	const own = kid ? Object.entries(KID_SETTING_COLUMNS).map(([key, col]) => [key, String(kid[col] ?? '')]) : [];
	return Object.fromEntries([...own, ...site]);
}
export function currentWeek(s) {
	const o = Number(s.week_override || 0);
	if (o > 0) return Math.min(o, ROADMAP.length);
	const start = new Date(`${s.start_date || '2026-11-23'}T00:00:00+05:30`).getTime();
	const w = Math.floor((Date.now() - start) / (7 * 864e5)) + 1;
	return Math.max(1, Math.min(ROADMAP.length, w));
}

// Parent switch (settings.show_solutions): '1' shows him worked solutions; anything else, including no row, hides them.
// Hidden means the kid never gets the method ("How:") or the right answer to a question he missed, anywhere:
// innings, Replay and the worksheet review. The parent dashboard always shows both.
export const solutionsShown = (s) => String(s.show_solutions ?? '0') === '1';
