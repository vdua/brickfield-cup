// Kid devices (issue #95). A parent signed in on the kid's phone or tablet sets it up: the server makes a random token,
// keeps only its SHA-256 in devices, and the browser keeps <device id>.<token> in the long-lived bc_dev cookie. A kid
// PIN only works with that cookie, and checks against that device's kid, so a PIN alone never reaches a kid from an
// unknown device. Revoking the device ends the kid's session on its next request.
import { one, run, nowIso } from './util.js';
import { readCookie, safeEqual } from './auth.js';
import { sha256Hex } from './passwords.js';

// The device row for the request's bc_dev cookie, if its token matches and it isn't revoked; null otherwise.
export async function deviceOf(request, db) {
	const m = (readCookie(request, 'bc_dev') || '').match(/^(\d{1,15})\.([A-Za-z0-9_-]{20,100})$/);
	if (!m) return null;
	const dev = await one(db, 'SELECT id, kid_id, token_hash, last_seen_at FROM devices WHERE id=? AND revoked_at IS NULL', Number(m[1]));
	if (!dev || !safeEqual(await sha256Hex(m[2]), dev.token_hash)) return null;
	return dev;
}

// last_seen_at, written at most once an hour so a busy innings doesn't write on every ball
export async function touchDevice(db, dev, force = false) {
	const now = nowIso();
	if (!force && dev.last_seen_at && Date.parse(now) - Date.parse(dev.last_seen_at) < 3600000) return;
	await run(db, 'UPDATE devices SET last_seen_at=? WHERE id=?', now, dev.id);
}
