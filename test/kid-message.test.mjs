// Kid home: Dad's message leaves the bubble once he has reacted (issue #61): node test/kid-message.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/public-loader.mjs', import.meta.url);
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
const { coachBubbleHtml, messageIsNew } = await import('../public/js/kid/coach-msg.js');

const now = Date.parse('2026-12-31T10:00:00Z');
const tip = 'Read the question twice.';
const base = { id: 1, body: 'Great <b>work</b> today!', created_at: '2026-12-31T08:00:00Z', seen_at: null, reaction: null };

// a new message fills the bubble with the reaction buttons
let h = coachBubbleHtml(base, tip, now);
assert.ok(messageIsNew(base, now));
assert.match(h, /Message from your parent/);
assert.equal((h.match(/data-react=/g) || []).length, 3);
assert.match(h, /Great &lt;b&gt;work&lt;\/b&gt; today!/, 'the message is escaped');
assert.doesNotMatch(h, /Coach Stumpy's tip/);

// read a few hours ago, no reaction yet: still his to answer
assert.ok(messageIsNew({ ...base, seen_at: '2026-12-31T09:00:00Z' }, now));

// once he has reacted: the tip is back, the message is one folded line with his reaction, no buttons
h = coachBubbleHtml({ ...base, seen_at: '2026-12-31T09:00:00Z', reaction: 'High five' }, tip, now);
assert.ok(!messageIsNew({ ...base, reaction: 'High five' }, now));
assert.match(h, /^<div class="from">Coach Stumpy's tip<\/div><div>Read the question twice\.<\/div>/);
assert.match(h, /<details class="dad-msg"><summary>Your parent's message, [^<]*· you said “High five”<\/summary><div>Great &lt;b&gt;work/);
assert.doesNotMatch(h, /data-react=/);

// read more than a day ago without a reaction: folded as well, without a reaction note
h = coachBubbleHtml({ ...base, seen_at: '2026-12-30T08:00:00Z' }, tip, now);
assert.match(h, /Coach Stumpy's tip/);
assert.match(h, /<summary>Your parent's message, [^<]*<\/summary>/);
assert.doesNotMatch(h, /you said|data-react=/);

// no message at all: just the tip
assert.equal(coachBubbleHtml(null, tip, now), `<div class="from">Coach Stumpy's tip</div><div>${tip}</div>`);

console.log('kid message tests passed');
