// Practice top-up: a short week fills from his weakest topics first.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { pick } from '../lib/api/pick.js';

const env = makeEnv(':memory:');
const run = (q, ...b) => env.DB.db.prepare(q).run(...b);
const add = (week, topic, prompt) => Number(run("INSERT INTO questions(week, kind, topic, difficulty, prompt, answer) VALUES (?, 'practice', ?, 2, ?, '1')", week, topic, prompt).lastInsertRowid);
run('DELETE FROM questions');
const strong = [1, 2, 3, 4, 5].map((i) => add(1, 'Strong', `s${i}`));
const weak = [1, 2, 3, 4, 5].map((i) => add(1, 'Weak', `w${i}`));
run("INSERT INTO sessions(id, kind, week, question_ids, started_at, kid_id) VALUES (1, 'practice', 1, '[]', '2026-12-01', 1)"); // his answers hang off his session
const answer = (id, correct) => run("INSERT INTO attempts(session_id, question_id, given, correct, created_at) VALUES (1, ?, '1', ?, '2026-12-01')", id, correct);
strong.slice(0, 3).forEach((id) => answer(id, 1));
weak.slice(0, 3).forEach((id) => answer(id, 0));
answer(weak[3], 1);

const got = await pick(env.DB, 1, 'practice', 9); // week 9 has no practice questions of its own
assert.equal(got.length, 4);
assert.ok(got.every((q) => q.topic === 'Weak'), 'all four come from the weakest topic');
assert.ok(!got.some((q) => q.id === weak[3]), 'within a topic, questions he already got right come last');

run('DELETE FROM attempts');
assert.equal((await pick(env.DB, 1, 'practice', 9)).length, 4, 'no answers yet: still fills the session');
console.log('ALL PICK TESTS PASSED');
