// Families, parents and kids (issue #93). Every per-kid row carries kid_id, and every read and write is scoped by the
// request's kid (ctx.kidId, issue #94). Until logins exist (#95) every request is DEFAULT_KID's (see index.js).
import { run } from './util.js';

export const DEFAULT_KID = 1;

// settings key -> kids column. These settings are per kid; the rest of `settings` is site-wide.
export const KID_SETTING_COLUMNS = {
	player_name: 'display_name',
	team_name: 'team_name',
	start_date: 'start_date',
	week_override: 'week_override',
	daily_goal_min: 'daily_goal_min',
	rest_days: 'rest_days',
	show_solutions: 'show_solutions',
};

// Saves a per-kid setting in the kid's row, where it is read from. For DEFAULT_KID it is also written to `settings`:
// code from before #94 reads kid 1's settings from there, so a rollback still sees the current values. Other kids never
// touch `settings` (it would overwrite kid 1's copy).
export async function saveKidSetting(db, kidId, key, value) {
	const col = KID_SETTING_COLUMNS[key];
	if (!col) return;
	await run(db, `UPDATE kids SET ${col}=? WHERE id=?`, value, kidId);
	if (kidId === DEFAULT_KID) await run(db, 'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value);
}
