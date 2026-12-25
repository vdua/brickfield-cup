import { ROADMAP, BADGES, STADIUM } from '../content.js';
import { all, one, istDay, nowIso } from './util.js';
import { getSettings, currentWeek } from './settings.js';
import { playedDays, totals, stageFor } from './stats.js';
import { streakState } from './streak.js';
import { weekSlots, upcoming } from './slots.js';
import { unfixedMistakes, dueReviews } from './pick.js';
import { replayToday } from './replay-cap.js';
import { openExtras } from './extra-sheets.js';

export async function kidState(db) {
	const s = await getSettings(db);
	const week = currentWeek(s);
	const t = await totals(db);
	const days = await playedDays(db);
	const reg = await streakState(db);
	const badgeRows = await all(db, 'SELECT code, earned_at FROM badges');
	const earned = Object.fromEntries(badgeRows.map((r) => [r.code, r.earned_at]));
	const today = istDay(nowIso());
	const plan = await weekSlots(db, week, today);
	const missions = await upcoming(db, today); // next 7 days (locked until their day) plus anything still owed from earlier weeks
	const replay = await one(db, "SELECT COUNT(*) n, MAX(score) best, MAX(total) total FROM sessions WHERE week=? AND kind='revision' AND ended_at IS NOT NULL", week);
	replay.due = (await unfixedMistakes(db, 5)).length + (await dueReviews(db, 2)).length; // mistakes and old right answers waiting in Replay
	const rt = await replayToday(db, today); // daily cap: rounds left today, and whether an unfinished round can be carried on
	Object.assign(replay, { left: rt.left, resumable: !!rt.open });
	const recent = await all(db, 'SELECT id, kind, week, score, total, runs, wickets, duration_s, ended_at FROM sessions WHERE ended_at IS NOT NULL AND extra=0 ORDER BY ended_at DESC LIMIT 6');
	const todayRows = await all(db, 'SELECT duration_s, away_s, ended_at FROM sessions WHERE ended_at IS NOT NULL AND ended_at >= ?', new Date(Date.now() - 2 * 864e5).toISOString());
	const todaySecs = todayRows.filter((r) => istDay(r.ended_at) === today)
		.reduce((a, r) => a + Math.max(0, r.duration_s - r.away_s), 0);
	const todayMin = Math.round(todaySecs / 60);
	const message = await one(db, 'SELECT id, body, created_at, seen_at, reaction FROM messages ORDER BY id DESC LIMIT 1');
	const extras = (await openExtras(db)).map((x) => ({ ...x, has_pdf: !!x.has_pdf })); // extra worksheets not handed in yet
	const rewards = await all(db, "SELECT id, title, cost, status FROM rewards WHERE status != 'archived' ORDER BY cost");
	const stage = stageFor(t.runs);
	return {
		player: s.player_name || 'Captain',
		team: s.team_name || 'Brickers',
		week,
		today, // the server's IST day, so the home screen can tell today's missions from catch-ups
		roadmap: ROADMAP,
		thisWeek: ROADMAP[week - 1],
		plan,
		missions,
		replay,
		totals: t,
		streak: reg.streak,
		playedToday: days.includes(today),
		regularity: {
			nextBonus: reg.nextBonus,
			wicketsLeft: reg.wicketsLeft,
			wickets: reg.wickets,
			rest: reg.rest,
			idle: reg.idle,
		},
		todayMin,
		goalMin: Number(s.daily_goal_min || 30),
		badges: BADGES.map((b) => ({ ...b, earned_at: earned[b.code] || null })),
		stadium: { stage, stages: STADIUM, next: STADIUM[stage + 1] || null },
		recent,
		message,
		rewards,
		extras,
	};
}
