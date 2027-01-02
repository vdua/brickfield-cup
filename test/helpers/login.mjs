// Test helpers for signing in (issue #95).
// - client(env, route?): call(who, method, path, body, ...extra) makes an API request with `who`'s cookies (one cookie
//   jar per name, like one browser each) and keeps every cookie the response sets (bc_sess, bc_dev). Returns
//   { status, data, headers } (data is parsed JSON, or the text for markdown). `route` swaps the handler (see
//   second-kid.mjs). call.cookie(who) is the Cookie header for a request made by hand; call.jars holds the cookies.
// - signIn(call, opts): the usual start of a test. The parent signs in with email + password; then, in the parent's
//   browser, sets up a device for the kid, which is handed to the kid's browser; then the kid signs in with the PIN.
//   opts: { parent: 'parent', kid: 'kid' (null to skip the kid), email, password, pin, kidId }.
import assert from 'node:assert/strict';
import { handle } from '../../lib/api.js';
import { DEMO } from '../dev-server.mjs';

export { DEMO };

export function client(env, route = (req) => handle(req, env)) {
	const jars = {};
	const cookieOf = (who) => Object.entries(jars[who] || {}).map(([k, v]) => `${k}=${v}`).join('; ');
	async function call(who, method, path, body, ...extra) {
		const jar = jars[who] || {};
		const cookie = cookieOf(who);
		const req = new Request(`http://localhost${path}`, {
			method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
		});
		const r = await route(req, ...extra);
		if (who) {
			for (const sc of r.headers.getSetCookie()) {
				const [pair] = sc.split(';');
				const i = pair.indexOf('=');
				const [name, value] = [pair.slice(0, i), pair.slice(i + 1)];
				if (/Max-Age=0\b/.test(sc) || value === '') delete jar[name];
				else jar[name] = value;
			}
			jars[who] = jar;
		}
		const text = await r.text();
		let data = text;
		try { data = JSON.parse(text); } catch { /* markdown or pdf */ }
		return { status: r.status, data, headers: r.headers };
	}
	call.jars = jars;
	call.cookie = cookieOf; // the Cookie header `who` sends, for requests made by hand
	return call;
}

const ok = (r, what) => { assert.equal(r.status, 200, `${what}: ${JSON.stringify(r.data)}`); return r.data; };

export const loginParent = async (call, who = 'parent', email = DEMO.email, password = DEMO.password) => ok(await call(who, 'POST', '/api/login', { role: 'parent', email, password }), `${who} login`);

// sets up a device for kidId in the parent's browser and moves its bc_dev cookie to the kid's browser
export async function setUpDevice(call, { parent = 'parent', kid = 'kid', kidId = 1 } = {}) {
	const d = ok(await call(parent, 'POST', '/api/parent/devices', { kid_id: kidId }), 'set up device');
	call.jars[kid] = { ...call.jars[kid], bc_dev: call.jars[parent].bc_dev };
	delete call.jars[parent].bc_dev;
	return d;
}

export async function signIn(call, {
	parent = 'parent', kid = 'kid', email = DEMO.email, password = DEMO.password, pin = DEMO.pin, kidId = 1,
} = {}) {
	await loginParent(call, parent, email, password);
	if (!kid) return;
	await setUpDevice(call, { parent, kid, kidId });
	ok(await call(kid, 'POST', '/api/login', { role: 'kid', pin }), `${kid} login`);
}
