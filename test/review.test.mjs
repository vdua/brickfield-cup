// Replay brings back right answers a week later (spaced review), after his real mistakes.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { pick, dueReviews } from '../lib/api/pick.js';

const env = makeEnv(':memory:');
const run = (q, ...b) => env.DB.db.prepare(q).run(...b);
run('DELETE FROM questions');
run("INSERT INTO sessions(id, kind, week, question_ids, started_at) VALUES (1, 'practice', 1, '[]', '2026-12-01T00:00:00Z')"); // attempts below belong to session 1
const add = (p) => Number(run("INSERT INTO questions(week, kind, topic, difficulty, prompt, answer) VALUES (1, 'practice', 'T', 2, ?, '1')", p).lastInsertRowid);
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();
const answer = (id, correct, days) => run("INSERT INTO attempts(session_id, question_id, given, correct, created_at) VALUES (1, ?, '1', ?, ?)", id, correct, ago(days));

const [oldWin, twiceWin, freshWin, mistake, fixedNow] = ['old', 'twice', 'fresh', 'mistake', 'fixed'].map(add);
answer(oldWin, 1, 10); // right once, 10 days ago: due
answer(twiceWin, 1, 20); answer(twiceWin, 1, 12); // right twice: due, but after the one he has only got right once
answer(freshWin, 1, 2); // right 2 days ago: not due yet
answer(mistake, 0, 3); // still a mistake
answer(fixedNow, 1, 30); answer(fixedNow, 0, 1); // latest answer wrong: a mistake now, not a review

assert.deepEqual((await dueReviews(env.DB, 1, 5)).map((q) => q.id), [oldWin, twiceWin], 'due ones only, fewest right answers first');
const replay = (await pick(env.DB, 1, 'revision', 1)).map((q) => q.id);
assert.deepEqual(replay.slice(0, 2).sort(), [mistake, fixedNow].sort(), 'mistakes come first');
assert.deepEqual(replay.slice(2), [oldWin, twiceWin], 'then up to 2 reviews');

run('DELETE FROM attempts');
answer(freshWin, 1, 2);
assert.equal((await pick(env.DB, 1, 'revision', 1)).length, 0, 'nothing wrong and nothing due: no Replay');
console.log('ALL REVIEW TESTS PASSED');
