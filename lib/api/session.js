// Who is asking (issue #95). Reads bc_sess and checks, on every request, that it still holds:
// - parent: still a parent of the active kid's family, and the kid isn't archived;
// - kid: the kid isn't archived, and the request carries the same set-up device it signed in on, not revoked.
// Any failure is null (401 'Please log in'). The kid every per-kid query is scoped to (ctx.kidId) comes only from here.
import { json, one, run, nowIso } from './util.js';
import { readSession, sessionCookie } from './auth.js';
import { kidOfParent, familyKids } from './family.js';
import { deviceOf, touchDevice } from './devices.js';

export async function authenticate(request, env, db) {
	const s = await readSession(request, env);
	if (!s) return null;
	if (s.role === 'parent') return (await kidOfParent(db, s.parentId, s.kidId)) ? s : null;
	const dev = await deviceOf(request, db);
	if (!dev || dev.id !== s.deviceId || dev.kid_id !== s.kidId) return null;
	if (!await one(db, 'SELECT id FROM kids WHERE id=? AND archived=0', s.kidId)) return null;
	await touchDevice(db, dev);
	return s;
}

// GET /api/me: the person and the active kid (a parent also gets the family's kids). No hashes, no other family.
export async function me(db, s) {
	const kid = await one(db, 'SELECT id, display_name FROM kids WHERE id=?', s.kidId);
	if (s.role === 'kid') return { role: 'kid', parent: null, kid };
	const parent = await one(db, 'SELECT id, display_name, email FROM parents WHERE id=?', s.parentId);
	return {
		role: 'parent', parent, kid, kids: await familyKids(db, s.parentId),
	};
}

// Signs the person in: the session cookie, and a 'login' event for the kid the session opens on (parent or kid in
// detail; never an email). Used by POST /api/login and POST /api/setup.
export async function startSession({ db, env, secure }, session, extra = {}) {
	await run(db, "INSERT INTO events(type, detail, created_at, kid_id) VALUES ('login', ?, ?, ?)", session.role, nowIso(), session.kidId);
	return json({ ok: true, role: session.role, ...extra }, 200, { 'set-cookie': await sessionCookie(session, env, secure) });
}
