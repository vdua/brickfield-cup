// One-time switch-over from the shared PINs (issue #95). Parent 1 and kid 1 exist from the multi-family migration,
// with no email, password or PIN. POST /api/setup { parent_pin, email, password, display_name? } works only while
// parent 1 has no password AND env.PARENT_PIN is set AND parent_pin matches it, so nobody who doesn't know today's
// parent PIN can claim the account on the public site. It sets parent 1's email and password, sets kid 1's PIN from
// env.KID_PIN (today's kid PIN, when set), and signs the parent in. Afterwards it answers 410, and KID_PIN/PARENT_PIN
// are read nowhere else. GET /api/setup -> { needed }.
import { json, fail, one, run } from './util.js';
import { safeEqual } from './auth.js';
import {
	hashSecret, normEmail, validEmail, passwordProblem,
} from './passwords.js';
import { tooMany, noteFailure, clearFailures } from './throttle.js';
import { familyKids } from './family.js';
import { startSession } from './session.js';

const OWNER = 1;
const KEY = 'setup';
const DONE = 'Setup is already done. Sign in with your email and password.';

const setupOpen = async (db, env) => !!env.PARENT_PIN
	&& !!await one(db, 'SELECT id FROM parents WHERE id=? AND password_hash IS NULL', OWNER);

export async function setupRoutes(ctx) {
	const {
		db, env, path, method, body,
	} = ctx;
	if (path !== '/setup') return null;
	if (method === 'GET') return json({ needed: await setupOpen(db, env) });
	if (method !== 'POST') return null;
	if (!await setupOpen(db, env)) return fail(410, DONE);
	if (await tooMany(db, KEY)) return fail(429, 'Too many wrong tries. Wait 15 minutes.');
	if (!safeEqual(String(body.parent_pin ?? ''), String(env.PARENT_PIN))) {
		await noteFailure(db, KEY);
		return fail(401, 'Wrong parent PIN');
	}
	const email = normEmail(body.email);
	if (!validEmail(email)) return fail(400, 'Enter a valid email address.');
	const problem = passwordProblem(body.password);
	if (problem) return fail(400, problem);
	if (await one(db, 'SELECT id FROM parents WHERE email=? AND id != ?', email, OWNER)) return fail(409, 'That email is already used by another account.');
	const name = String(body.display_name ?? '').trim().slice(0, 40);
	const done = await run(
		db,
		'UPDATE parents SET email=?, password_hash=?, display_name=COALESCE(NULLIF(?, \'\'), display_name) WHERE id=? AND password_hash IS NULL',
		email,
		await hashSecret(body.password, env),
		name,
		OWNER,
	);
	if (!done.meta?.changes) return fail(410, DONE); // a second setup racing this one got there first
	const kidPin = /^\d{4,8}$/.test(String(env.KID_PIN ?? '')) ? String(env.KID_PIN) : null; // today's PIN, as it is
	const kids = await familyKids(db, OWNER);
	let kidPinSet = false;
	if (kidPin && kids.length) {
		const r = await run(db, 'UPDATE kids SET pin_hash=? WHERE id=? AND pin_hash IS NULL', await hashSecret(kidPin, env), kids[0].id);
		kidPinSet = !!r.meta?.changes;
	}
	await clearFailures(db, KEY);
	if (!kids.length) return json({ ok: true, role: 'parent', kid_pin_set: false, signed_in: false });
	return startSession(ctx, { role: 'parent', parentId: OWNER, kidId: kids[0].id }, { kid_pin_set: kidPinSet });
}
