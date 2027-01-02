// Password and PIN hashing (issue #95): PBKDF2-SHA256 through crypto.subtle, stored as pbkdf2$<iterations>$<salt>$<hash>
// (salt and hash in base64). Workers caps PBKDF2 at 100000 iterations, so that is the default and the maximum.
// env.PBKDF2_ITERATIONS may lower it for tests and local dev only; a stored hash always verifies with its own count.
import { safeEqual } from './auth.js';

export const MAX_ITERATIONS = 100000;
const enc = (s) => new TextEncoder().encode(s);
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

export const iterationsFor = (env) => {
	const n = Math.floor(Number(env?.PBKDF2_ITERATIONS) || MAX_ITERATIONS);
	return Math.min(MAX_ITERATIONS, Math.max(1, n));
};

async function derive(secret, salt, iterations) {
	const key = await crypto.subtle.importKey('raw', enc(secret), 'PBKDF2', false, ['deriveBits']);
	return crypto.subtle.deriveBits({
		name: 'PBKDF2', hash: 'SHA-256', salt, iterations,
	}, key, 256);
}

export async function hashSecret(secret, env) {
	const iterations = iterationsFor(env);
	const salt = crypto.getRandomValues(new Uint8Array(16));
	return `pbkdf2$${iterations}$${b64(salt)}$${b64(await derive(String(secret), salt, iterations))}`;
}

// true when secret matches the stored hash. A missing or malformed hash still costs one derivation (with the env's
// count), so an unknown email or a kid with no PIN takes about as long as a wrong password.
export async function verifySecret(secret, stored, env) {
	const parts = typeof stored === 'string' ? stored.split('$') : [];
	const iterations = Number(parts[1]);
	const valid = parts.length === 4 && parts[0] === 'pbkdf2' && Number.isInteger(iterations) && iterations > 0 && iterations <= MAX_ITERATIONS;
	if (!valid) {
		await derive(String(secret), new Uint8Array(16), iterationsFor(env));
		return false;
	}
	let salt;
	try { salt = unb64(parts[2]); } catch { return false; }
	return safeEqual(b64(await derive(String(secret), salt, iterations)), parts[3]);
}

export const sha256Hex = async (s) => hex(await crypto.subtle.digest('SHA-256', enc(s)));

// n random bytes as base64url (device tokens)
export function randomToken(n = 32) {
	return b64(crypto.getRandomValues(new Uint8Array(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const PASSWORD_MIN = 10;
export function passwordProblem(p) {
	if (typeof p !== 'string' || p.length < PASSWORD_MIN) return `Use a password of at least ${PASSWORD_MIN} characters.`;
	return p.length > 200 ? 'That password is too long.' : null;
}
export const validPin = (p) => typeof p === 'string' && /^\d{4,6}$/.test(p);
export const normEmail = (e) => String(e ?? '').trim().toLowerCase();
export const validEmail = (e) => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
