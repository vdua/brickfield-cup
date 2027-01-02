// Families, parents and kids (issue #93). Every per-kid row carries kid_id. Until logins exist (#95) there is one
// kid, so writes use DEFAULT_KID; the API scoping phase (#94) passes the request's kid instead.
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

// Mirror a per-kid setting into the kid's row, so kids stays in step with `settings` until reads move to kids (#94).
export async function saveKidSetting(db, kidId, key, value) {
	const col = KID_SETTING_COLUMNS[key];
	if (!col) return;
	await run(db, `UPDATE kids SET ${col}=? WHERE id=?`, value, kidId);
}
