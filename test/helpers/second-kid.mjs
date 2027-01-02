// Test helpers for the per-kid scoping tests (issue #94).
// - client(env): call(who, method, path, body, kidId) makes an API request as the kid or a parent, for kid 1 through
//   handle() (what the site does) or for another kid through handleAsKid() (there is no per-kid login until #95).
// - addSecondKid(env, today): puts kid 2 (family 1) straight into the database with play of its own: a finished innings
//   with wrong answers, an old Replay round that got every week 1 Nets question right (the questions kid 1 plays, so
//   any unscoped answer count shows up for kid 1), an unfinished Replay round today, an open worksheet sitting with a draft, badges, rewards, a
//   message, a holiday, today's rest day cancelled, regularity bonuses (one in week 1), an all out, a published week, a taught guide,
//   an offline innings and events. Returns the ids the tests need.
import { handle } from '../../lib/api.js';
import { handleAsKid } from '../../lib/api/index.js';

export const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export function client(env) {
	const cookie = { kid: '', parent: '' };
	return async function call(who, method, path, body, kidId = 1) {
		const req = new Request(`http://localhost${path}`, {
			method, headers: { 'content-type': 'application/json', cookie: cookie[who] || '' }, body: body ? JSON.stringify(body) : undefined,
		});
		const r = kidId === 1 ? await handle(req, env) : await handleAsKid(req, env, kidId);
		const sc = r.headers.get('set-cookie');
		if (sc && who) [cookie[who]] = sc.split(';');
		const text = await r.text();
		let data = text;
		try { data = JSON.parse(text); } catch { /* markdown or pdf */ }
		return { status: r.status, data };
	};
}

export function addSecondKid(env, today) {
	const d = env.DB.db;
	const run = (sql, ...b) => Number(d.prepare(sql).run(...b).lastInsertRowid);
	const yesterday = addDay(today, -1);
	const at = (day, hh = '05') => `${day}T${hh}:30:00.000Z`; // morning in India
	const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
	run(`INSERT INTO kids(id, family_id, display_name, team_name, start_date, week_override, daily_goal_min, rest_days, show_solutions, created_at)
		VALUES (2, 1, 'Second', 'Twos', '2026-11-23', 2, 15, ?, 1, ?)`, String(weekday), at(yesterday));

	const qs = d.prepare("SELECT id FROM questions WHERE active=1 AND kind='practice' AND week=2 ORDER BY id LIMIT 4").all().map((q) => q.id);
	const done = run(`INSERT INTO sessions(kind, week, question_ids, started_at, ended_at, score, total, runs, wickets, duration_s, slot, kid_id)
		VALUES ('practice', 2, ?, ?, ?, 2, 4, 8, 2, 300, 'nets1', 2)`, JSON.stringify(qs), at(yesterday), at(yesterday, '06'));
	const atts = qs.map((qid, i) => run(
		'INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, mistake, created_at) VALUES (?, ?, ?, ?, 9000, ?, 0, ?, ?)',
		done,
		qid,
		i < 2 ? 'right' : 'wrong',
		i < 2 ? 1 : 0,
		i < 2 ? 4 : 0,
		i === 2 ? 'careless' : null,
		at(yesterday, '06'),
	));
	// today's Replay round, one ball answered: it counts toward kid 2's daily cap and can be carried on
	const replay = run("INSERT INTO sessions(kind, week, question_ids, started_at, total, kid_id) VALUES ('revision', 2, ?, ?, 2, 2)", JSON.stringify([qs[2], qs[3]]), new Date().toISOString());
	run("INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, created_at) VALUES (?, ?, 'x', 0, 5000, 0, 0, ?)", replay, qs[2], new Date().toISOString());
	const old = addDay(today, -10);
	const w1 = d.prepare("SELECT id FROM questions WHERE active=1 AND kind='practice' AND week=1 ORDER BY id").all().map((q) => q.id);
	const oldRound = run(`INSERT INTO sessions(kind, week, question_ids, started_at, ended_at, score, total, runs, wickets, duration_s, kid_id)
		VALUES ('revision', 1, ?, ?, ?, ?, ?, 0, 0, 600, 2)`, JSON.stringify(w1), at(old), at(old, '06'), w1.length, w1.length);
	for (const qid of w1) run("INSERT INTO attempts(session_id, question_id, given, correct, time_ms, runs, skipped, created_at) VALUES (?, ?, 'right', 1, 7000, 0, 0, ?)", oldRound, qid, at(old, '06'));
	const sheet = run("INSERT INTO sessions(kind, week, question_ids, started_at, total, source, kid_id) VALUES ('worksheet', 2, '[]', ?, 0, 'app', 2)", at(yesterday));
	run("INSERT INTO worksheet_drafts(session_id, answers, updated_at) VALUES (?, '{}', ?)", sheet, at(yesterday));
	run('INSERT INTO all_outs(session_id, outs, runs, created_at) VALUES (?, 1, 10, ?)', done, at(yesterday, '06'));

	for (const c of ['fifty', 'big_gain']) run('INSERT INTO badges(kid_id, code, earned_at) VALUES (2, ?, ?)', c, at(yesterday, '06'));
	const bike = run("INSERT INTO rewards(title, cost, status, kid_id) VALUES ('Kid2 bike', 100, 'available', 2)");
	const book = run("INSERT INTO rewards(title, cost, status, requested_at, kid_id) VALUES ('Kid2 book', 20, 'requested', ?, 2)", at(today));
	const message = run("INSERT INTO messages(body, created_at, kid_id) VALUES ('For kid two', ?, 2)", at(yesterday));
	run("INSERT INTO holidays(kid_id, day, note, created_at) VALUES (2, ?, 'Kid2 trip', ?)", addDay(today, 3), at(yesterday));
	run('INSERT INTO rest_cancels(kid_id, day, created_at) VALUES (2, ?, ?)', today, at(today));
	run('INSERT INTO daily_bonus(kid_id, day, runs, created_at) VALUES (2, ?, 3, ?), (2, ?, 2, ?)', yesterday, at(yesterday, '06'), '2026-11-24', at('2026-11-24'));
	run("INSERT INTO week_slots(kid_id, week, slot, day, published_at) VALUES (2, 2, 'nets1', ?, ?), (2, 2, 'puzzle', ?, ?)", yesterday, at(yesterday), addDay(today, 2), at(yesterday));
	run('INSERT INTO guide_status(kid_id, week, taught_at) VALUES (2, 2, ?)', at(yesterday));
	run("INSERT INTO offline_innings(client_id, session_id, status, created_at, kid_id) VALUES ('kid2-client-0001', ?, 'saved', ?, 2)", done, at(yesterday));
	run("INSERT INTO events(type, detail, session_id, created_at, kid_id) VALUES ('session_start', 'practice', ?, ?, 2), ('session_end', '2/4', ?, ?, 2), ('app_open', '', NULL, ?, 2)", done, at(yesterday), done, at(yesterday, '06'), at(today));
	const sessions = [done, oldRound, replay, sheet];
	return {
		qs, w1, done, oldRound, atts, replay, sheet, bike, book, message, sessions, runs: 8 + 3 + 2 - 10, // innings + byes - all out
	};
}
