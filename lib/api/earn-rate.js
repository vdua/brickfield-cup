// How fast he earns runs, for pricing rewards (issue #63): what a usual week has brought over the last 4 weeks
// (innings runs + regularity byes − all-out penalties, extra worksheets excluded, as in the totals), and the most this
// week can bring (the overview's "This week's maximum").
import { one, nowIso } from './util.js';
import { getSettings, currentWeek } from './settings.js';
import { weekPotential } from './potential.js';

const WEEKS = 4;

export async function earnRate(db, kidId, now = nowIso()) {
	const since = new Date(Date.parse(now) - WEEKS * 7 * 864e5).toISOString();
	const sinceDay = since.slice(0, 10);
	const inn = await one(db, 'SELECT COALESCE(SUM(runs),0) n FROM sessions WHERE kid_id=? AND ended_at IS NOT NULL AND extra=0 AND ended_at >= ?', kidId, since);
	const bonus = await one(db, 'SELECT COALESCE(SUM(runs),0) n FROM daily_bonus WHERE kid_id=? AND day >= ?', kidId, sinceDay);
	const out = await one(db, 'SELECT COALESCE(SUM(o.runs),0) n FROM all_outs o JOIN sessions s ON s.id=o.session_id WHERE s.kid_id=? AND o.created_at >= ?', kidId, since);
	const typicalWeek = Math.max(0, Math.round((inn.n + bonus.n - out.n) / WEEKS));
	const pot = await weekPotential(db, kidId, currentWeek(await getSettings(db, kidId)));
	const maxWeek = pot?.hasQuestions ? pot.total.max : null;
	return { typicalWeek, maxWeek, weeks: WEEKS };
}
