// One-time switch-over from the shared PINs (issue #95): node test/logins-setup.test.mjs
// Parent 1 and kid 1 start with no email, password or PIN (as on the live site after the migration). POST /api/setup
// works only with today's parent PIN, is throttled, sets parent 1's login and kid 1's PIN from KID_PIN, signs the parent
// in, keeps all history, and afterwards answers 410.
import assert from 'node:assert/strict';
import { makeEnv } from './dev-server.mjs';
import { client, setUpDevice } from './helpers/login.mjs';

const base = makeEnv(':memory:');
const D = base.DB.db;
D.exec('UPDATE parents SET email=NULL, password_hash=NULL; UPDATE kids SET pin_hash=NULL;');
// some history from before the switch
D.exec(`INSERT INTO sessions(kind, week, question_ids, started_at, ended_at, score, total, runs, kid_id)
	VALUES ('practice', 1, '[1]', '2026-12-20T05:00:00.000Z', '2026-12-20T05:10:00.000Z', 1, 1, 4, 1);
	INSERT INTO events(type, detail, created_at, kid_id) VALUES ('login', 'kid', '2026-12-20T05:00:00.000Z', 1);`);
const history = () => ({
	sessions: D.prepare('SELECT COUNT(*) n FROM sessions WHERE kid_id=1').get().n,
	runs: D.prepare('SELECT SUM(runs) n FROM sessions WHERE kid_id=1').get().n,
	kid: { ...D.prepare('SELECT id, family_id, display_name FROM kids WHERE id=1').get() },
});
const before = history();

// without PARENT_PIN nothing can be set up
const noPin = client(base);
assert.deepEqual((await noPin(null, 'GET', '/api/setup')).data, { needed: false });
assert.equal((await noPin('p', 'POST', '/api/setup', { parent_pin: '', email: 'a@b.co', password: 'long-enough-pw' })).status, 410);

const env = { ...base, PARENT_PIN: '9999', KID_PIN: '4321' };
const call = client(env);
assert.deepEqual((await call(null, 'GET', '/api/setup')).data, { needed: true });
assert.equal((await call('p', 'POST', '/api/login', { role: 'parent', email: '', password: '' })).status, 401, 'no login before setup');
const good = {
	parent_pin: '9999', email: ' Owner@Example.COM ', password: 'owner-password-1', display_name: 'Sam',
};

// wrong parent PIN: 401, and throttled under one key
assert.equal((await call('p', 'POST', '/api/setup', { ...good, parent_pin: '1234' })).status, 401);
for (let i = 0; i < 7; i++) await call('p', 'POST', '/api/setup', { ...good, parent_pin: `000${i}` });
assert.equal((await call('p', 'POST', '/api/setup', good)).status, 429, 'eight wrong PINs: wait');
assert.equal(D.prepare("SELECT COUNT(*) n FROM login_failures WHERE key='setup'").get().n, 8);
D.exec('DELETE FROM login_failures');

// checks on what is being set
assert.equal((await call('p', 'POST', '/api/setup', { ...good, email: 'not-an-email' })).status, 400);
assert.equal((await call('p', 'POST', '/api/setup', { ...good, password: 'short' })).status, 400);
assert.equal(D.prepare('SELECT password_hash FROM parents WHERE id=1').get().password_hash, null, 'nothing set yet');

// the right PIN: parent 1's login and kid 1's PIN are set, and the parent is signed in
const done = await call('p', 'POST', '/api/setup', good);
assert.equal(done.status, 200, JSON.stringify(done.data));
assert.equal(done.data.kid_pin_set, true);
const me = (await call('p', 'GET', '/api/me')).data;
assert.deepEqual([me.role, me.parent.id, me.parent.email, me.parent.display_name, me.kid.id], ['parent', 1, 'owner@example.com', 'Sam', 1]);
assert.match(D.prepare('SELECT pin_hash FROM kids WHERE id=1').get().pin_hash, /^pbkdf2\$1000\$/);

// afterwards: 410, and the shared PINs sign nobody in
assert.equal((await call('q', 'POST', '/api/setup', good)).status, 410);
assert.deepEqual((await call(null, 'GET', '/api/setup')).data, { needed: false });
assert.equal((await call('q', 'POST', '/api/login', { role: 'parent', pin: '9999' })).status, 401);
assert.equal((await call('q', 'POST', '/api/login', { role: 'kid', pin: '4321' })).status, 403, 'a PIN alone needs a set-up device');

// the owner signs in with the new login, sets up the kid's phone, and the kid signs in with the same PIN as before
assert.equal((await call('q', 'POST', '/api/login', { role: 'parent', email: 'owner@example.com', password: 'owner-password-1' })).status, 200);
await setUpDevice(call, { parent: 'p', kid: 'k' });
assert.equal((await call('k', 'POST', '/api/login', { role: 'kid', pin: '4321' })).status, 200);
assert.equal((await call('k', 'GET', '/api/state')).status, 200);
assert.deepEqual(history(), before, 'all history kept');

// setup without KID_PIN leaves the kid's PIN for the parent to set
const base2 = makeEnv(':memory:');
base2.DB.db.exec('UPDATE parents SET email=NULL, password_hash=NULL; UPDATE kids SET pin_hash=NULL;');
const call2 = client({ ...base2, PARENT_PIN: '9999' });
const d2 = await call2('p', 'POST', '/api/setup', good);
assert.deepEqual([d2.status, d2.data.kid_pin_set], [200, false]);
await setUpDevice(call2, { parent: 'p', kid: 'k' });
assert.equal((await call2('k', 'POST', '/api/login', { role: 'kid', pin: '4321' })).status, 403, 'no PIN yet');
assert.equal((await call2('p', 'POST', '/api/parent/kids/1/pin', { pin: '4321' })).status, 200);
assert.equal((await call2('k', 'POST', '/api/login', { role: 'kid', pin: '4321' })).status, 200);
console.log('logins setup tests passed');
