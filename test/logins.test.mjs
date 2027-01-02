// A login for each parent and kid (issue #95): node test/logins.test.mjs
// Two families. Each parent and kid sees only their own family; a kid PIN needs a set-up device and is checked against
// that device's kid; throttling is per account and per device; revoking a device or removing a parent from the family
// ends the session on the next request; old shared-PIN cookies get 401; offline sync rejects another kid's pack.
// No response ever carries a password or PIN hash or a device token hash. The one-time setup is in logins-setup.test.mjs.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import {
	client, signIn, setUpDevice, loginParent, DEMO,
} from './helpers/login.mjs';
import { hashSecret } from '../lib/api/passwords.js';

const env = makeEnv(':memory:');
const D = env.DB.db;
const raw = client(env);
const seen = [];
const call = async (...args) => { const r = await raw(...args); seen.push(JSON.stringify(r.data)); return r; };
call.jars = raw.jars;
call.cookie = raw.cookie;
const ok = (r, what) => { assert.equal(r.status, 200, `${what}: ${JSON.stringify(r.data)}`); return r.data; };
const T = new Date().toISOString();
const TWO = { email: 'two@example.com', password: 'second-family-pw', pin: '5678' };

// family 2: parent 2 and kid 2, straight into the database, hashed like the app does
D.prepare("INSERT INTO families(id, name, created_at) VALUES (2, 'Family 2', ?)").run(T);
D.prepare("INSERT INTO parents(id, display_name, created_at, email, password_hash) VALUES (2, 'Parent Two', ?, ?, ?)").run(T, TWO.email, await hashSecret(TWO.password, env));
D.prepare("INSERT INTO family_parents(family_id, parent_id, role, created_at) VALUES (2, 2, 'owner', ?)").run(T);
D.prepare("INSERT INTO kids(id, family_id, display_name, start_date, created_at, pin_hash) VALUES (2, 2, 'Kid Two', '2026-11-23', ?, ?)").run(T, await hashSecret(TWO.pin, env));

// --- both families sign in; each sees only its own kids
await signIn(call, { parent: 'p1', kid: 'k1' });
await signIn(call, {
	parent: 'p2', kid: 'k2', kidId: 2, ...TWO,
});
const me1 = ok(await call('p1', 'GET', '/api/me'), 'me p1');
assert.deepEqual(me1, {
	role: 'parent', parent: { id: 1, display_name: 'Parent', email: DEMO.email }, kid: me1.kid, kids: [{ id: 1, display_name: me1.kid.display_name }],
});
const me2 = ok(await call('p2', 'GET', '/api/me'), 'me p2');
assert.deepEqual(me2, {
	role: 'parent', parent: { id: 2, display_name: 'Parent Two', email: TWO.email }, kid: { id: 2, display_name: 'Kid Two' }, kids: [{ id: 2, display_name: 'Kid Two' }],
});
assert.deepEqual(ok(await call('k2', 'GET', '/api/me'), 'me k2'), { role: 'kid', parent: null, kid: { id: 2, display_name: 'Kid Two' } });
assert.equal(ok(await call('k1', 'GET', '/api/me'), 'me k1').kid.id, 1);
assert.equal((await call('k1', 'GET', '/api/parent/devices')).status, 403, 'a kid session is not a parent');

// parent endpoints give each parent their own kid's data
ok(await call('p2', 'POST', '/api/parent/settings', { player_name: 'Twosome', rest_days: '' }), 'p2 settings');
ok(await call('p2', 'POST', '/api/parent/messages', { body: 'For family two' }), 'p2 message');
assert.equal(D.prepare('SELECT display_name FROM kids WHERE id=2').get().display_name, 'Twosome');
assert.notEqual(ok(await call('p1', 'GET', '/api/parent/settings'), 'p1 settings').player_name, 'Twosome');
assert.equal(ok(await call('k2', 'GET', '/api/state'), 'k2 state').message?.body, 'For family two');
assert.notEqual(ok(await call('k1', 'GET', '/api/state'), 'k1 state').message?.body, 'For family two');
assert.deepEqual(ok(await call('p1', 'GET', '/api/parent/messages'), 'p1 messages').filter((m) => m.body === 'For family two'), []);
const ev = ok(await call('p1', 'GET', '/api/parent/events'), 'p1 events');
assert.ok(ev.every((e) => e.kid_id === 1), 'only kid 1\'s events, family 2\'s sign-ins stay out');
assert.ok(ev.some((e) => e.type === 'login' && e.detail === 'parent') && ev.some((e) => e.type === 'login' && e.detail === 'kid'));

// parent 2 can't reach kid 1 or its devices
const dev1 = Number(call.jars.k1.bc_dev.split('.')[0]);
assert.equal((await call('p2', 'POST', '/api/parent/devices', { kid_id: 1 })).status, 404, 'no device for another family\'s kid');
assert.equal((await call('p2', 'DELETE', `/api/parent/devices/${dev1}`)).status, 404);
assert.equal((await call('p2', 'POST', '/api/parent/kids/1/pin', { pin: '0000' })).status, 404);
assert.deepEqual(ok(await call('p2', 'GET', '/api/parent/devices'), 'p2 devices').map((d) => d.kid_id), [2]);
const list1 = ok(await call('p1', 'GET', '/api/parent/devices'), 'p1 devices');
assert.deepEqual(list1.map((d) => [d.id, d.kid_id, d.revoked]), [[dev1, 1, false]]);
assert.deepEqual(Object.keys(list1[0]).sort(), ['created_at', 'id', 'kid_id', 'kid_name', 'label', 'last_seen_at', 'revoked', 'this_device']);

// --- kid PINs: no device -> 403; kid 2's device checks kid 2's PIN only
const noDev = await call('anon', 'POST', '/api/login', { role: 'kid', pin: DEMO.pin });
assert.equal(noDev.status, 403);
assert.equal(noDev.data.error, 'This device is not set up yet. Ask your parent to sign in here and set it up.');
assert.deepEqual(ok(await call('anon', 'GET', '/api/device'), 'device'), { set_up: false, kid: null });
assert.equal((await call('anon', 'GET', '/api/state')).status, 401);
await setUpDevice(call, { parent: 'p2', kid: 'tab2', kidId: 2 });
assert.deepEqual(ok(await call('tab2', 'GET', '/api/device'), 'device'), { set_up: true, kid: { display_name: 'Twosome' } });
assert.equal((await call('tab2', 'POST', '/api/login', { role: 'kid', pin: DEMO.pin })).status, 401, 'kid 1\'s PIN on kid 2\'s device');
ok(await call('tab2', 'POST', '/api/login', { role: 'kid', pin: TWO.pin }), 'kid 2 on its tablet');
assert.equal(ok(await call('tab2', 'GET', '/api/me'), 'me tab2').kid.id, 2);
assert.equal(D.prepare("SELECT COUNT(*) n FROM events WHERE type='login_fail' AND kid_id=2").get().n, 1, 'the wrong PIN shows in kid 2\'s activity');

// a kid session only works with the device it signed in on
call.jars.thief = { bc_sess: call.jars.k1.bc_sess };
assert.equal((await call('thief', 'GET', '/api/state')).status, 401, 'kid session without its device cookie');
call.jars.thief.bc_dev = call.jars.tab2.bc_dev;
assert.equal((await call('thief', 'GET', '/api/state')).status, 401, 'kid session with another device');

// --- wrong passwords: one account's failures don't block another
for (let i = 0; i < 8; i++) assert.equal((await call('x', 'POST', '/api/login', { role: 'parent', email: DEMO.email, password: `wrong-${i}-password` })).status, 401);
assert.equal((await call('x', 'POST', '/api/login', { role: 'parent', email: DEMO.email, password: DEMO.password })).status, 429, 'parent 1 waits');
ok(await call('y', 'POST', '/api/login', { role: 'parent', email: TWO.email, password: TWO.password }), 'parent 2 is not blocked');
for (let i = 0; i < 8; i++) assert.equal((await call('x', 'POST', '/api/login', { role: 'parent', email: 'Nobody@Example.com ', password: 'whatever-it-is' })).status, 401);
assert.equal((await call('x', 'POST', '/api/login', { role: 'parent', email: 'nobody@example.com', password: 'x' })).status, 429, 'an unknown email is throttled too');
ok(await call('y', 'POST', '/api/login', { role: 'parent', email: TWO.email, password: TWO.password }), 'still not blocked');
assert.equal(ok(await call('p1', 'GET', '/api/me'), 'p1 still signed in').parent.id, 1, 'a session already open keeps working');
const keys = D.prepare('SELECT DISTINCT key FROM login_failures').all().map((r) => r.key).sort();
assert.equal(keys.length, 2);
assert.equal(keys[1], 'parent:1');
assert.match(keys[0], /^email:[0-9a-f]{16}$/, 'an unknown email is kept only as a short hash');
assert.equal(D.prepare("SELECT COUNT(*) n FROM events WHERE detail LIKE '%@%'").get().n, 0, 'no email in events');
D.exec('DELETE FROM login_failures');

// --- wrong PINs: one device's failures don't block another
for (let i = 0; i < 8; i++) assert.equal((await call('tab2', 'POST', '/api/login', { role: 'kid', pin: '0000' })).status, 401);
assert.equal((await call('tab2', 'POST', '/api/login', { role: 'kid', pin: TWO.pin })).status, 429, 'the tablet waits');
ok(await call('k2', 'POST', '/api/login', { role: 'kid', pin: TWO.pin }), 'kid 2\'s phone is not blocked');

// --- revoking a device ends that kid's session on its next request
const phone2 = Number(call.jars.k2.bc_dev.split('.')[0]);
ok(await call('k2', 'GET', '/api/state'), 'before revoke');
ok(await call('p2', 'DELETE', `/api/parent/devices/${phone2}`), 'revoke');
assert.equal((await call('k2', 'GET', '/api/state')).status, 401, 'revoked device: signed out');
assert.equal((await call('k2', 'POST', '/api/login', { role: 'kid', pin: TWO.pin })).status, 403, 'and its PIN no longer works there');
assert.deepEqual(ok(await call('k2', 'GET', '/api/device'), 'device'), { set_up: false, kid: null });
assert.equal(ok(await call('p2', 'GET', '/api/parent/devices'), 'list').find((d) => d.id === phone2).revoked, true);

// --- removing a parent from the family ends their session on the next request
D.prepare("INSERT INTO parents(id, display_name, created_at, email, password_hash) VALUES (3, 'Parent Three', ?, 'three@example.com', ?)").run(T, await hashSecret('third-parent-pw', env));
D.prepare("INSERT INTO family_parents(family_id, parent_id, role, created_at) VALUES (2, 3, 'parent', ?)").run(T);
await loginParent(call, 'p3', 'three@example.com', 'third-parent-pw');
ok(await call('p3', 'GET', '/api/parent/overview/today'), 'p3 sees family 2');
D.exec('DELETE FROM family_parents WHERE parent_id=3');
assert.equal((await call('p3', 'GET', '/api/parent/overview/today')).status, 401, 'removed: signed out');
assert.equal((await call('p3', 'GET', '/api/me')).status, 401);
assert.equal((await call('p3', 'POST', '/api/login', { role: 'parent', email: 'three@example.com', password: 'third-parent-pw' })).status, 403, 'no family, no session');

// --- old shared-PIN cookies (role.exp.sig) are a clean 401
const enc = (s) => new TextEncoder().encode(s);
const key = await crypto.subtle.importKey('raw', enc(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const oldCookie = async (role) => {
	const exp = Date.now() + 864e5;
	const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc(`${role}.${exp}`))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	return encodeURIComponent(`${role}.${exp}.${sig}`);
};
call.jars.old = { bc_sess: await oldCookie('parent') };
assert.equal((await call('old', 'GET', '/api/parent/overview')).status, 401);
call.jars.old = { bc_sess: await oldCookie('kid'), bc_dev: call.jars.k1.bc_dev };
assert.equal((await call('old', 'GET', '/api/state')).status, 401);
assert.equal((await call('old', 'POST', '/api/login', { role: 'parent', pin: '9999' })).status, 401, 'the shared parent PIN no longer signs in');
call.jars.tamper = { bc_sess: call.jars.p1.bc_sess.replace(/^v2\.parent\.1\.1\./, 'v2.parent.1.2.') };
assert.equal((await call('tamper', 'GET', '/api/me')).status, 401, 'a session can\'t be pointed at another kid');

// --- kid PIN and parent password changes
assert.equal((await call('p1', 'POST', '/api/parent/kids/1/pin', { pin: '12' })).status, 400);
assert.equal((await call('p1', 'POST', '/api/parent/kids/1/pin', { pin: '1234567' })).status, 400);
ok(await call('p1', 'POST', '/api/parent/kids/1/pin', { pin: '2468' }), 'new PIN');
assert.equal((await call('k1', 'POST', '/api/login', { role: 'kid', pin: DEMO.pin })).status, 401, 'old PIN');
ok(await call('k1', 'POST', '/api/login', { role: 'kid', pin: '2468' }), 'new PIN signs in');
assert.equal((await call('p1', 'POST', '/api/parent/password', { current: 'not-it-at-all', new: 'a-brand-new-password' })).status, 401);
assert.equal((await call('p1', 'POST', '/api/parent/password', { current: DEMO.password, new: 'short' })).status, 400);
ok(await call('p1', 'POST', '/api/parent/password', { current: DEMO.password, new: 'a-brand-new-password' }), 'password changed');
assert.equal((await call('z', 'POST', '/api/login', { role: 'parent', email: DEMO.email, password: DEMO.password })).status, 401);
ok(await call('z', 'POST', '/api/login', { role: 'parent', email: ' PARENT@example.com', password: 'a-brand-new-password' }), 'new password, any case of email');

// --- a parent setting up a device again on the same browser replaces the old one
await setUpDevice(call, { parent: 'p1', kid: 'phone1', kidId: 1 });
call.jars.p1.bc_dev = call.jars.phone1.bc_dev;
const again = ok(await call('p1', 'POST', '/api/parent/devices', {}), 'set up again');
assert.equal(again.kid.id, 1, 'defaults to the active kid');
assert.equal(D.prepare('SELECT revoked_at IS NOT NULL r FROM devices WHERE id=?').get(Number(call.jars.phone1.bc_dev.split('.')[0])).r, 1);

// --- offline sync rejects innings from another kid's pack
await signIn(call, {
	parent: 'p2b', kid: 'k2b', kidId: 2, ...TWO,
});
const pack1 = ok(await call('k1', 'GET', '/api/offline/pack'), 'pack 1');
assert.equal(pack1.kid_id, 1);
assert.equal(ok(await call('k2b', 'GET', '/api/offline/pack'), 'pack 2').kid_id, 2);
const qid = D.prepare("SELECT id FROM questions WHERE active=1 AND kind='practice' ORDER BY id LIMIT 1").get().id;
const inn = (cid, kidId) => ({
	client_id: cid, kid_id: kidId, kind: 'revision', week: 0, question_ids: [qid], answers: [{ question_id: qid, given: '1' }], started_at: new Date(Date.now() - 60000).toISOString(), ended_at: new Date().toISOString(),
});
const [foreign, own, legacy] = ok(await call('k2b', 'POST', '/api/offline/sync', { innings: [inn('from-kid1-pack', 1), inn('from-kid2-pack', 2), { ...inn('older-no-kid-id'), kid_id: undefined }] }), 'sync').results;
assert.deepEqual([foreign.status, foreign.reason], ['rejected', 'another kid']);
assert.equal(own.status, 'saved');
assert.equal(legacy.status, 'saved', 'an innings stored before packs named their kid counts as the session\'s kid');
assert.equal(D.prepare("SELECT COUNT(*) n FROM offline_innings WHERE client_id='from-kid1-pack'").get().n, 0, 'nothing recorded for it');
assert.equal(D.prepare('SELECT kid_id FROM sessions WHERE id=?').get(own.session_id).kid_id, 2);

// --- no hash or token ever left the server
const out = seen.join('\n');
assert.doesNotMatch(out, /pbkdf2\$|password_hash|pin_hash|token_hash/);
for (const t of Object.values(call.jars).map((j) => j.bc_dev).filter(Boolean)) assert.ok(!out.includes(t.split('.')[1]), 'device tokens only in the cookie');
console.log('logins tests passed');
