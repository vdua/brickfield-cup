// Wrong passwords and PINs, throttled per account or device (issue #95): 8 failures for one key in 15 minutes and that
// key waits. Keys: parent:<id>, device:<id>, setup, or email:<16 hex of SHA-256> for an email with no account (the raw
// email is never stored). One account's failures never block another account.
import { one, run, nowIso } from './util.js';
import { sha256Hex } from './passwords.js';

export const MAX_FAILS = 8;
const WINDOW_MS = 15 * 60000;
const KEEP_MS = 864e5;

export const emailKey = async (email) => `email:${(await sha256Hex(email)).slice(0, 16)}`;

export async function tooMany(db, key) {
	const since = new Date(Date.now() - WINDOW_MS).toISOString();
	return (await one(db, 'SELECT COUNT(*) n FROM login_failures WHERE key=? AND created_at > ?', key, since)).n >= MAX_FAILS;
}

export async function noteFailure(db, key) {
	await db.batch([
		db.prepare('DELETE FROM login_failures WHERE created_at < ?').bind(new Date(Date.now() - KEEP_MS).toISOString()),
		db.prepare('INSERT INTO login_failures(key, created_at) VALUES (?, ?)').bind(key, nowIso()),
	]);
}

export const clearFailures = (db, key) => run(db, 'DELETE FROM login_failures WHERE key=?', key);
