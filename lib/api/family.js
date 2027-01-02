// Families, parents and kids (issue #93). Every per-kid row carries kid_id, and every read and write is scoped by the
// request's kid (ctx.kidId, issue #94), which comes from the signed-in session (#95, see session.js).
import { all, one, run } from './util.js';

// Kid 1: the kid from before families existed. Only used to keep `settings` in step for a rollback (below); no request
// picks its kid from it.
export const DEFAULT_KID = 1;

// The kid, if the parent belongs to its family and it isn't archived; null otherwise. Every parent request and every
// parent action on a kid goes through this, so a parent never reaches another family's kid.
export const kidOfParent = (db, parentId, kidId) => one(
	db,
	`SELECT k.id, k.family_id, k.display_name FROM kids k JOIN family_parents fp ON fp.family_id = k.family_id
	WHERE k.id = ? AND fp.parent_id = ? AND k.archived = 0`,
	Number(kidId) || 0,
	parentId,
);

// The parent's families' kids (not archived), oldest first; the first is the kid a new parent session opens on.
export const familyKids = (db, parentId) => all(
	db,
	`SELECT k.id, k.display_name FROM kids k JOIN family_parents fp ON fp.family_id = k.family_id
	WHERE fp.parent_id = ? AND k.archived = 0 ORDER BY k.id`,
	parentId,
);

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
