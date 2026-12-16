// Chooses the questions for a new session.
import { all } from './util.js';

// Active questions he got wrong and hasn't answered correctly since, in random order.
export const unfixedMistakes = (db, limit) => all(db, `SELECT q.* FROM questions q WHERE q.active=1 AND q.id IN (
    SELECT a.question_id FROM attempts a WHERE a.correct=0 AND NOT EXISTS (
      SELECT 1 FROM attempts b WHERE b.question_id=a.question_id AND b.correct=1 AND b.id > a.id))
  ORDER BY RANDOM() LIMIT ?`, limit);

// Top-up for a short week: earlier practice questions from his weakest topics first (lowest accuracy over at least
// 3 answers, the same rule as the parent's "Focus next"; topics with fewer answers count as 50%), preferring ones he
// hasn't got right yet.
const WEAK_FIRST = `SELECT q.* FROM questions q LEFT JOIN (
    SELECT q2.topic, COUNT(*) n, AVG(a.correct) acc FROM attempts a JOIN questions q2 ON q2.id=a.question_id GROUP BY q2.topic) t ON t.topic=q.topic
  WHERE q.active=1 AND q.kind='practice' AND q.week <= ? /*EXCL*/
  ORDER BY CASE WHEN t.n >= 3 THEN t.acc ELSE 0.5 END,
    q.id IN (SELECT question_id FROM attempts WHERE correct=1), RANDOM() LIMIT ?`;

// Spaced review: questions whose latest answer was right and at least REVIEW_DAYS old, fewest right answers first, then
// the longest since he last saw them. Answering one again (right or wrong) resets its clock; a wrong answer makes it a mistake.
export const REVIEW_DAYS = 7;
export const dueReviews = (db, limit) => all(db, `SELECT q.* FROM questions q
  JOIN (SELECT question_id, MAX(id) last_id, SUM(correct) right_n FROM attempts GROUP BY question_id) s ON s.question_id=q.id
  JOIN attempts l ON l.id=s.last_id
  WHERE q.active=1 AND l.correct=1 AND l.created_at <= ?
  ORDER BY s.right_n, l.created_at LIMIT ?`, new Date(Date.now() - REVIEW_DAYS * 864e5).toISOString(), limit);

export async function pick(db, kind, week, worksheetId = null) {
	const q = (sql, ...b) => all(db, sql, ...b);
	const fill = async (list, n, sql, ...b) => {
		if (list.length >= n) return list;
		const ids = list.map((x) => x.id);
		const more = await q(sql.replace('/*EXCL*/', ids.length ? `AND id NOT IN (${ids.join(',')})` : ''), ...b, n - list.length);
		return list.concat(more);
	};
	switch (kind) {
		case 'worksheet':
			return worksheetId ? q('SELECT * FROM questions WHERE active=1 AND worksheet_id=? ORDER BY id', worksheetId) : [];
		case 'diagnostic':
			return q("SELECT * FROM questions WHERE active=1 AND kind='diagnostic' ORDER BY id");
		case 'before':
		case 'after':
			return q('SELECT * FROM questions WHERE active=1 AND kind=? AND week=? ORDER BY id', kind, week);
		case 'puzzle': {
			// 6 puzzles: this week's first, then any-week ones; prefer ones never answered correctly
			const sql = (extra) => `SELECT * FROM questions WHERE active=1 AND kind='puzzle' AND week IN (0, ?) ${extra} ORDER BY (week = ?) DESC, RANDOM() LIMIT ?`;
			let list = await q(sql('AND id NOT IN (SELECT question_id FROM attempts WHERE correct=1)'), week, week, 6);
			if (list.length < 6) {
				const ids = list.map((x) => x.id);
				list = list.concat(await q(sql(ids.length ? `AND id NOT IN (${ids.join(',')})` : ''), week, week, 6 - list.length));
			}
			return list;
		}
		case 'revision': // up to 5 real mistakes plus up to 2 right answers due for review; nothing due means no session
			return (await unfixedMistakes(db, 5)).concat(await dueReviews(db, 2));
		case 'mock': {
			const list = await q("SELECT * FROM questions WHERE active=1 AND kind='mock' AND week=? ORDER BY id", week);
			if (list.length) return list;
			return q("SELECT * FROM questions WHERE active=1 AND kind IN ('practice','before','after','puzzle','diagnostic') AND week <= ? ORDER BY RANDOM() LIMIT 20", week);
		}
		default: { // practice
			let list = await q("SELECT * FROM questions WHERE active=1 AND kind='practice' AND week=? AND id NOT IN (SELECT question_id FROM attempts WHERE correct=1) ORDER BY RANDOM() LIMIT 4", week);
			list = await fill(list, 4, "SELECT * FROM questions WHERE active=1 AND kind='practice' AND week=? /*EXCL*/ ORDER BY RANDOM() LIMIT ?", week);
			return fill(list, 4, WEAK_FIRST, Math.max(week, 1));
		}
	}
}
