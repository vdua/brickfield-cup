// Signed cookies (issue #95).
// bc_sess: who is signed in and which kid the requests are for. Value v2.<role>.<parentId>.<kidId>.<deviceId>.<exp>.<sig>
//   role 'parent' (parentId set, deviceId 0) or 'kid' (parentId 0, deviceId = the set-up device it signed in on);
//   sig = HMAC-SHA256 of everything before it with SESSION_SECRET. The old shared-PIN cookie (role.exp.sig) no longer
//   reads, so it gets a clean 401 and the app sends the person to the login page.
// bc_dev: a kid device, <device id>.<token>; the token is checked against devices.token_hash (see devices.js).
const enc = (s) => new TextEncoder().encode(s);
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(data, secret) {
	const key = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return b64url(await crypto.subtle.sign('HMAC', key, enc(data)));
}
export function safeEqual(a, b) {
	if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
	let r = 0;
	// Bitwise on purpose: XOR/OR accumulates every difference so the loop never exits early (constant-time compare).
	// eslint-disable-next-line no-bitwise
	for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return r === 0;
}

export const PARENT_DAYS = 14;
export const KID_DAYS = 60;
export const DEVICE_DAYS = 400; // the longest cookie life browsers allow

export function readCookie(request, name) {
	const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
	if (!m) return null;
	try { return decodeURIComponent(m[1]); } catch { return null; }
}

const posInt = (s) => (/^\d{1,15}$/.test(s) ? Number(s) : NaN);

// { role, parentId, kidId, deviceId, exp } from a valid, unexpired bc_sess, or null
export async function readSession(request, env) {
	const v = readCookie(request, 'bc_sess');
	const parts = v ? v.split('.') : [];
	if (parts.length !== 7 || parts[0] !== 'v2') return null;
	const [, role, p, k, d, e, sig] = parts;
	const [parentId, kidId, deviceId, exp] = [p, k, d, e].map(posInt);
	if (![parentId, kidId, deviceId, exp].every(Number.isFinite) || Date.now() > exp || !kidId) return null;
	const shapeOk = role === 'parent' ? parentId > 0 && deviceId === 0 : role === 'kid' && parentId === 0 && deviceId > 0;
	if (!shapeOk) return null;
	if (!safeEqual(sig, await hmac(parts.slice(0, 6).join('.'), env.SESSION_SECRET))) return null;
	return {
		role, parentId: parentId || null, kidId, deviceId: deviceId || null, exp,
	};
}

const attrs = (maxAge, secure) => `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

// session: { role: 'parent', parentId, kidId } or { role: 'kid', kidId, deviceId }
export async function sessionCookie(session, env, secure) {
	const days = session.role === 'kid' ? KID_DAYS : PARENT_DAYS;
	const exp = Date.now() + days * 864e5;
	const kid = session.role === 'kid';
	const body = ['v2', kid ? 'kid' : 'parent', kid ? 0 : session.parentId, session.kidId, kid ? session.deviceId : 0, exp].join('.');
	return `bc_sess=${encodeURIComponent(`${body}.${await hmac(body, env.SESSION_SECRET)}`)}; ${attrs(days * 86400, secure)}`;
}
export const clearSessionCookie = (secure) => `bc_sess=; ${attrs(0, secure)}`;
export const deviceCookie = (id, token, secure) => `bc_dev=${id}.${token}; ${attrs(DEVICE_DAYS * 86400, secure)}`;
