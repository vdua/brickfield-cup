import { STADIUM } from '../content.js';
import { all, one, istDay } from './util.js';

export async function playedDays(db) {
	const rows = await all(db, 'SELECT ended_at FROM sessions WHERE ended_at IS NOT NULL AND extra=0 ORDER BY ended_at DESC LIMIT 400');
	return [...new Set(rows.map((r) => istDay(r.ended_at)))];
}
export async function totals(db) {
	const t = await one(db, 'SELECT COALESCE(SUM(s.runs),0) runs, COUNT(*) sessions, COALESCE(SUM(s.score),0) correct, COALESCE(SUM(s.total),0) balls FROM sessions s WHERE s.ended_at IS NOT NULL AND s.extra=0'); // extra worksheets count for nothing
	const spent = await one(db, "SELECT COALESCE(SUM(cost),0) s FROM rewards WHERE status IN ('requested','approved')");
	const bonus = await one(db, 'SELECT COALESCE(SUM(runs),0) n FROM daily_bonus');
	const out = await one(db, 'SELECT COALESCE(SUM(outs),0) outs, COALESCE(SUM(runs),0) penalty FROM all_outs');
	const runs = t.runs + bonus.n - out.penalty;
	return {
		...t, runs, bonus: bonus.n, outs: out.outs, penalty: out.penalty, spent: spent.s, wallet: runs - spent.s,
	};
}
export const stageFor = (runs) => STADIUM.reduce((acc, s, i) => (runs >= s.runs ? i : acc), 0);
