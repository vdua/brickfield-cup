import { BADGES } from '../content.js';
import { all, one, run, istHour, istDay } from './util.js';
import { streakState } from './streak.js';
import { weekSlots, cleanWeek } from './slots.js';

// Badges are the session's own kid's.
export async function awardBadges(db, session, atts) {
	const kidId = session.kid_id;
	const have = new Set((await all(db, 'SELECT code FROM badges WHERE kid_id=?', kidId)).map((r) => r.code));
	const earn = new Set();
	const finished = await one(db, 'SELECT COUNT(*) n FROM sessions WHERE kid_id=? AND ended_at IS NOT NULL AND extra=0', kidId);
	if (finished.n >= 1) earn.add('first_innings');
	if (session.runs >= 50) earn.add('fifty');
	let streak = 0; let
		best = 0;
	for (const a of atts) { streak = a.correct ? streak + 1 : 0; best = Math.max(best, streak); }
	if (best >= 6) earn.add('perfect_over');
	if (atts.length >= 5 && atts.every((a) => a.correct)) earn.add('clean_sheet');
	const s = (await streakState(db, kidId)).streak;
	if (s >= 3) earn.add('streak3');
	if (s >= 7) earn.add('streak7');
	if (s >= 14) earn.add('streak14');
	if (session.kind === 'after') {
		if (session.total > 0 && session.score === session.total) earn.add('topic_master');
		const before = await one(db, "SELECT MAX(score) s FROM sessions WHERE kid_id=? AND kind='before' AND week=? AND ended_at IS NOT NULL", kidId, session.week);
		if (before && before.s !== null && session.score - before.s >= 2) earn.add('big_gain');
	}
	if (session.slot) { // every mission of the week finished on its own day
		const w = await weekSlots(db, kidId, session.week, istDay(session.ended_at));
		if (w && cleanWeek(w)) earn.add('full_match');
	}
	if (session.kind === 'revision' && session.score >= 4) earn.add('comeback');
	const topics = await one(db, 'SELECT COUNT(DISTINCT q.topic) n FROM attempts a JOIN questions q ON q.id=a.question_id JOIN sessions s ON s.id=a.session_id WHERE s.kid_id=? AND a.correct=1', kidId);
	if (topics.n >= 6) earn.add('all_rounder');
	if (istHour(session.ended_at) < 8 && atts.every((a) => !a.skipped)) earn.add('early_bird'); // completed, not abandoned
	const tagged = await one(db, 'SELECT COUNT(*) n FROM attempts a JOIN sessions s ON s.id=a.session_id WHERE s.kid_id=? AND a.mistake IS NOT NULL', kidId);
	if (tagged.n >= 10) earn.add('honest_review');
	const fresh = [...earn].filter((c) => !have.has(c));
	for (const c of fresh) await run(db, 'INSERT OR IGNORE INTO badges(kid_id, code, earned_at) VALUES (?, ?, ?)', kidId, c, session.ended_at);
	return BADGES.filter((b) => fresh.includes(b.code));
}
