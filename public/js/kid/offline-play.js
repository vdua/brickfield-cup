// Playing an innings with no connection, from the downloaded pack (see offline-store.js).
// The phone applies the same rules as the server, for today's date: rest days, the day's mission limit, catch-ups,
// lapsed checks, and the Replay rounds a day. When the innings syncs, the server checks it all again and has the
// final say; anything that no longer fits is kept as practice, so no answer is ever lost.
// play.js calls startInnings / sendAnswer / tagMistake / finishInnings; online they go to the API as before.
import { api } from '/js/common.js';
import { ctx } from './state.js';
import { isCorrect } from './offline-check.js';
import { store, istToday, istDayOf, keyOf, newId, localInnings } from './offline-store.js';

export const REPLAY_ROUNDS = 2;
const dayRule = (pack, day) => pack.days.find((d) => d.day === day) || { day, rest: null, allowance: 1 };
const publicQ = ({ id, topic, difficulty, prompt, options }) => ({ id, topic, difficulty, prompt, options });

// The pack's missions as they stand today on this phone. status: open | missed | locked | saved (played offline).
// A lapsed check is left out, as online.
export function offlineMissions(today = istToday()) {
	const { pack } = store;
	if (!pack) return [];
	const finished = new Set(localInnings().filter((x) => x.ended_at).map((x) => keyOf(x.week, x.slot)));
	const { open } = store;
	return pack.missions.map((m) => {
		const key = keyOf(m.week, m.slot);
		let status;
		if (finished.has(key)) status = 'saved';
		else if (m.day > today) status = 'locked';
		else if (m.lapse_day && today >= m.lapse_day) return null;
		else status = m.day === today ? 'open' : 'missed';
		return { ...m, key, status, resumable: !!open[key] };
	}).filter(Boolean);
}

// Missions dated today or later started today use up today's allowance (late catch-ups don't), counting the ones
// already started online before the pack was downloaded.
function claimedToday(pack, today) {
	const dayOf = new Map(pack.missions.map((m) => [keyOf(m.week, m.slot), m.day]));
	const keys = new Set(localInnings().filter((x) => x.slot && istDayOf(x.started_at) === today && (dayOf.get(keyOf(x.week, x.slot)) || '') >= today)
		.map((x) => keyOf(x.week, x.slot)));
	return { keys, n: keys.size + (pack.claimed?.[today] || 0) };
}

export function replayOffline(today = istToday()) {
	const { pack } = store;
	if (!pack || dayRule(pack, today).rest) return { left: 0, questions: [], resumable: false };
	const mine = localInnings().filter((x) => x.kind === 'revision');
	const used = mine.filter((x) => istDayOf(x.started_at) === today && x.answers.length).length;
	const base = pack.replay.day === today ? pack.replay.left : REPLAY_ROUNDS;
	const fixed = new Set(mine.flatMap((x) => x.answers.filter((a) => a.correct).map((a) => a.question_id)));
	const questions = pack.replay.questions.filter((q) => !fixed.has(q.id));
	return { left: Math.max(0, base - used), questions, resumable: !!store.open.replay };
}

// Why a mission can't be started offline today, or null.
export function whyNot(kind, slot, week, today = istToday()) {
	const { pack } = store;
	if (!pack) return 'Connect to the internet to play.';
	if (dayRule(pack, today).rest) return 'No innings today. Back on the next working day!';
	if (kind === 'revision') {
		const r = replayOffline(today);
		if (r.resumable) return null;
		if (!r.questions.length) return 'No mistakes to replay right now.';
		return r.left ? null : `That's ${REPLAY_ROUNDS} Replay rounds today. Come back tomorrow!`;
	}
	const m = offlineMissions(today).find((x) => x.week === Number(week) && x.slot === slot);
	if (!m) return 'This mission needs the internet.';
	if (m.status === 'saved') return 'You already played this one.';
	if (m.status === 'locked') return "This one isn't open yet. It unlocks on its day.";
	if (m.status === 'open' && !m.resumable) {
		const { keys, n } = claimedToday(pack, today);
		const { allowance } = dayRule(pack, today);
		if (!keys.has(m.key) && n >= allowance) return allowance > 1 ? "That's all of today's missions. Come back tomorrow!" : 'One mission a day. Come back tomorrow!';
	}
	return null;
}

export const canPlayOffline = (kind, slot, week) => !whyNot(kind, slot, week);

// Start (or carry on with) an innings on the phone. Same shape as POST /api/session/start.
export function startLocal(kind, slot, week) {
	const why = whyNot(kind, slot, week);
	if (why) throw new Error(why);
	const key = keyOf(week, kind === 'revision' ? null : slot);
	const { open } = store;
	let inn = open[key];
	if (!inn) {
		const qs = kind === 'revision' ? replayOffline().questions : offlineMissions().find((x) => x.key === key).questions;
		inn = {
			client_id: newId(),
			kid_id: store.pack.kid_id ?? null, // the pack's kid: the server rejects it for anyone else (#95)
			kind,
			week: kind === 'revision' ? 0 : Number(week),
			slot: kind === 'revision' ? null : slot,
			question_ids: qs.map((q) => q.id),
			started_at: new Date().toISOString(),
			ended_at: null,
			answers: [],
			away_s: 0,
			away_count: 0,
		};
		open[key] = inn;
		store.open = open;
	}
	const qs = questionsOf(inn);
	const done = new Set(inn.answers.map((a) => a.question_id));
	return {
		session: { id: inn.client_id, kind, week: inn.week, slot: inn.slot, started_at: inn.started_at, offline: true },
		questions: qs.filter((q) => !done.has(q.id)).map(publicQ),
		prior: inn.answers.map((a) => ({ correct: a.correct, runs: a.runs })),
	};
}

function questionsOf(inn) {
	const { pack } = store;
	const pool = inn.kind === 'revision' ? pack.replay.questions : pack.missions.find((m) => m.week === inn.week && m.slot === inn.slot)?.questions || [];
	const byId = new Map(pool.map((q) => [q.id, q]));
	return inn.question_ids.map((id) => byId.get(id)).filter(Boolean);
}

const findOpen = (cid) => Object.entries(store.open).find(([, v]) => v.client_id === cid) || [];

// Mark a ball on the phone. Same shape as POST /api/session/:id/answer.
export function answerLocal(cid, qid, given, timeMs) {
	const { open } = store;
	const [key, inn] = findOpen(cid);
	if (!inn) throw new Error('This innings is already over');
	const q = questionsOf(inn).find((x) => x.id === qid);
	if (!q || inn.answers.some((a) => a.question_id === qid)) throw new Error('Already answered');
	const correct = isCorrect(q, given);
	const runs = correct ? q.runs : 0;
	inn.answers.push({ question_id: qid, given: String(given ?? ''), time_ms: timeMs, at: new Date().toISOString(), correct, runs });
	open[key] = inn;
	store.open = open;
	const shown = {}; // the same rule as online: the answer to a miss and the method only when the parent shows solutions
	if (correct || (store.pack.solutions && inn.kind === 'revision')) shown.answer = q.display;
	if (store.pack.solutions && shown.answer !== undefined && q.method) shown.method = q.method;
	return { attempt_id: `${cid}:${qid}`, correct, runs, ...shown };
}

export function tagLocal(attemptId, type) {
	const [cid, qid] = String(attemptId).split(':');
	const { open } = store;
	const [key, inn] = findOpen(cid);
	const a = inn?.answers.find((x) => x.question_id === Number(qid));
	if (!a || a.correct) return;
	a.mistake = type;
	open[key] = inn;
	store.open = open;
}

// End the innings on the phone and queue it for syncing. Same shape as POST /api/session/:id/finish, with offline: true
// (runs total, badges and byes are worked out by the server when it syncs).
export function finishLocal(cid, { away_s: awayS = 0, away_count: awayCount = 0 } = {}) {
	const { open } = store;
	const [key, inn] = findOpen(cid);
	if (!inn) throw new Error('This innings is already over');
	inn.ended_at = new Date().toISOString();
	inn.away_s = Math.round(awayS);
	inn.away_count = awayCount;
	delete open[key];
	store.open = open;
	store.outbox = [...store.outbox, inn];
	const score = inn.answers.filter((a) => a.correct).length;
	const runs = inn.answers.reduce((s, a) => s + a.runs, 0);
	const pending = store.outbox.reduce((s, x) => s + x.answers.reduce((t, a) => t + a.runs, 0), 0);
	return {
		offline: true,
		session: {
			runs,
			score,
			total: inn.question_ids.length,
			wickets: inn.kind === 'revision' ? 0 : inn.question_ids.length - score, // as online: an unplayed ball is out
			duration_s: Math.round((Date.parse(inn.ended_at) - Date.parse(inn.started_at)) / 1000),
		},
		newBadges: [],
		stageBefore: 0,
		stageAfter: 0,
		totals: { runs: (store.state?.totals?.runs || 0) + pending },
		...(inn.kind === 'revision' ? { replayLeft: replayOffline().left } : {}),
	};
}

// ---- what play.js calls: online as before, on the phone when offline ----
export async function startInnings(kind, slot, week) {
	if (!ctx.offline) {
		try {
			return await api('/session/start', { body: { kind, slot, week } });
		} catch (e) {
			if (!e.offline || whyNot(kind, slot, week)) throw e;
			ctx.offline = true;
		}
	}
	return startLocal(kind, slot, week);
}
export const sendAnswer = async (inn, qid, given, timeMs) => (inn.offline
	? answerLocal(inn.id, qid, given, timeMs)
	: api(`/session/${inn.id}/answer`, { body: { question_id: qid, given, time_ms: timeMs } }));
export const tagMistake = async (inn, attemptId, type) => (inn.offline
	? tagLocal(attemptId, type)
	: api(`/attempt/${attemptId}/mistake`, { body: { type } }));
export const finishInnings = async (inn, away) => (inn.offline
	? finishLocal(inn.id, away)
	: api(`/session/${inn.id}/finish`, { body: away }));
