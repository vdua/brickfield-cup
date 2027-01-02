// Public routes (issue #95): sign in, sign out, the kid login page's device check, and the one-time setup.
// - POST /api/login { role: 'parent', email, password }: a parent session on the first kid of the parent's family.
// - POST /api/login { role: 'kid', pin }: only with a set-up device (bc_dev); the PIN is checked against that device's
//   kid, and the session is that kid's.
// - GET /api/device: { set_up, kid: { display_name } | null }, so the kid login page shows the keypad or a message.
// Wrong passwords and PINs are throttled per account or device (throttle.js).
import { json, fail, one, run, nowIso } from './util.js';
import { clearSessionCookie } from './auth.js';
import { verifySecret, normEmail } from './passwords.js';
import { tooMany, noteFailure, clearFailures, emailKey } from './throttle.js';
import { familyKids } from './family.js';
import { deviceOf, touchDevice } from './devices.js';
import { startSession } from './session.js';
import { setupRoutes } from './setup.js';

export const NOT_SET_UP = 'This device is not set up yet. Ask your parent to sign in here and set it up.';
const WAIT = 'Too many wrong tries. Wait 15 minutes.';

async function parentLogin(ctx) {
	const { db, env, body } = ctx;
	const email = normEmail(body.email);
	const parent = email ? await one(db, 'SELECT id, password_hash FROM parents WHERE email=?', email) : null;
	const key = parent ? `parent:${parent.id}` : await emailKey(email);
	if (await tooMany(db, key)) return fail(429, WAIT);
	if (!await verifySecret(String(body.password ?? ''), parent?.password_hash, env)) {
		await noteFailure(db, key);
		return fail(401, 'Wrong email or password');
	}
	const kids = await familyKids(db, parent.id);
	if (!kids.length) return fail(403, 'Your family has no player yet.');
	await clearFailures(db, key);
	return startSession(ctx, { role: 'parent', parentId: parent.id, kidId: kids[0].id });
}

async function kidLogin(ctx) {
	const {
		db, env, body, request,
	} = ctx;
	const dev = await deviceOf(request, db);
	if (!dev) return fail(403, NOT_SET_UP);
	const key = `device:${dev.id}`;
	if (await tooMany(db, key)) return fail(429, 'Too many wrong PINs. Wait 15 minutes.');
	const kid = await one(db, 'SELECT id, pin_hash FROM kids WHERE id=? AND archived=0', dev.kid_id);
	if (!kid) return fail(403, NOT_SET_UP);
	if (!kid.pin_hash) return fail(403, 'No PIN yet. Ask your parent to set one.');
	if (!await verifySecret(String(body.pin ?? '').slice(0, 20), kid.pin_hash, env)) {
		await noteFailure(db, key);
		await run(db, "INSERT INTO events(type, detail, created_at, kid_id) VALUES ('login_fail', 'kid', ?, ?)", nowIso(), kid.id);
		return fail(401, 'Wrong PIN');
	}
	await clearFailures(db, key);
	await touchDevice(db, dev, true);
	return startSession(ctx, { role: 'kid', kidId: kid.id, deviceId: dev.id });
}

export async function publicRoutes(ctx) {
	const {
		db, request, path, method, body, secure,
	} = ctx;
	if (path === '/login' && method === 'POST') return body.role === 'parent' ? parentLogin(ctx) : kidLogin(ctx);
	if (path === '/logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie(secure) });
	if (path === '/device' && method === 'GET') {
		const dev = await deviceOf(request, db);
		const kid = dev ? await one(db, 'SELECT display_name FROM kids WHERE id=? AND archived=0', dev.kid_id) : null;
		return json({ set_up: !!kid, kid: kid ? { display_name: kid.display_name } : null });
	}
	return setupRoutes(ctx);
}
