// Parent account routes (issue #95). Every kid named here must be in the signed-in parent's family (kidOfParent).
// - POST   /api/parent/devices { kid_id?, label? }: sets up THIS browser as the kid's device (bc_dev cookie). kid_id
//          defaults to the active kid. A device this browser already had in the family is revoked (replaced).
// - GET    /api/parent/devices: the family's devices (no tokens or hashes).
// - DELETE /api/parent/devices/:id: revokes one; that kid's session on it ends on its next request.
// - POST   /api/parent/kids/:id/pin { pin }: the kid's PIN, 4 to 6 digits.
// - POST   /api/parent/password { current, new }: the parent's own password; a wrong current one is 403, throttled.
import { json, fail, all, one, run, nowIso } from './util.js';
import { deviceCookie } from './auth.js';
import {
	hashSecret, verifySecret, sha256Hex, randomToken, validPin, passwordProblem,
} from './passwords.js';
import { tooMany, noteFailure, clearFailures } from './throttle.js';
import { kidOfParent } from './family.js';
import { deviceOf } from './devices.js';

const FAMILY_DEVICES = `SELECT d.id, d.kid_id, k.display_name kid_name, d.label, d.created_at, d.last_seen_at, d.revoked_at IS NOT NULL revoked
	FROM devices d JOIN kids k ON k.id = d.kid_id JOIN family_parents fp ON fp.family_id = k.family_id
	WHERE fp.parent_id = ? ORDER BY d.revoked_at IS NOT NULL, d.id DESC LIMIT 50`;

const deviceInFamily = (db, parentId, id) => one(
	db,
	`SELECT d.id FROM devices d JOIN kids k ON k.id = d.kid_id JOIN family_parents fp ON fp.family_id = k.family_id
	WHERE d.id = ? AND fp.parent_id = ?`,
	Number(id) || 0,
	parentId,
);

async function setUpDevice({
	db, request, body, secure, parentId, kidId,
}) {
	const kid = await kidOfParent(db, parentId, body.kid_id ?? kidId);
	if (!kid) return fail(404, 'No such kid in your family');
	const old = await deviceOf(request, db);
	if (old && await deviceInFamily(db, parentId, old.id)) await run(db, 'UPDATE devices SET revoked_at=? WHERE id=?', nowIso(), old.id);
	const token = randomToken(32);
	const label = String(body.label ?? '').trim().slice(0, 40) || null;
	const r = await run(
		db,
		'INSERT INTO devices(kid_id, token_hash, label, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
		kid.id,
		await sha256Hex(token),
		label,
		parentId,
		nowIso(),
	);
	const id = r.meta?.last_row_id;
	return json({ ok: true, device: { id, label }, kid: { id: kid.id, display_name: kid.display_name } }, 200, { 'set-cookie': deviceCookie(id, token, secure) });
}

async function changePassword({
	db, env, body, parentId,
}) {
	const key = `parent:${parentId}`;
	if (await tooMany(db, key)) return fail(429, 'Too many wrong tries. Wait 15 minutes.');
	const me = await one(db, 'SELECT password_hash FROM parents WHERE id=?', parentId);
	if (!await verifySecret(String(body.current ?? ''), me?.password_hash, env)) {
		await noteFailure(db, key);
		return fail(403, 'Your current password is wrong'); // not 401: that would sign the parent out in the app
	}
	const problem = passwordProblem(body.new);
	if (problem) return fail(400, problem);
	await run(db, 'UPDATE parents SET password_hash=? WHERE id=?', await hashSecret(body.new, env), parentId);
	await clearFailures(db, key);
	return json({ ok: true });
}

export async function accountRoutes(ctx) {
	const {
		db, env, request, method, body, seg, parentId,
	} = ctx;
	if (seg[0] !== 'parent' || !parentId) return null;
	if (seg[1] === 'devices' && !seg[2]) {
		if (method === 'POST') return setUpDevice(ctx);
		if (method === 'GET') {
			const mine = (await deviceOf(request, db))?.id;
			const rows = await all(db, FAMILY_DEVICES, parentId);
			return json(rows.map((d) => ({ ...d, revoked: !!d.revoked, this_device: d.id === mine })));
		}
	}
	if (seg[1] === 'devices' && seg[2] && !seg[3] && method === 'DELETE') {
		const dev = await deviceInFamily(db, parentId, seg[2]);
		if (!dev) return fail(404, 'No such device');
		await run(db, 'UPDATE devices SET revoked_at=COALESCE(revoked_at, ?) WHERE id=?', nowIso(), dev.id);
		return json({ ok: true });
	}
	if (seg[1] === 'kids' && seg[2] && seg[3] === 'pin' && !seg[4] && method === 'POST') {
		const kidInPath = seg[2];
		const kid = await kidOfParent(db, parentId, kidInPath);
		if (!kid) return fail(404, 'No such kid in your family');
		if (!validPin(body.pin)) return fail(400, 'A PIN is 4 to 6 digits.');
		await run(db, 'UPDATE kids SET pin_hash=? WHERE id=?', await hashSecret(body.pin, env), kid.id);
		return json({ ok: true });
	}
	if (seg[1] === 'password' && !seg[2] && method === 'POST') return changePassword(ctx);
	return null;
}
