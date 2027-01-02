// Brickfield Cup API — runs as a Cloudflare Pages Function (a Worker) with a D1 binding named DB.
import { json, fail } from './util.js';
import { readRole } from './auth.js';
import { publicRoutes, kidRoutes } from './routes-kid.js';
import { parentRoutes } from './routes-parent.js';
import { DEFAULT_KID } from './family.js';

export { isCorrect } from './answers.js';

async function route(request, env, kidId) {
	if (!env.DB) return fail(500, "D1 binding 'DB' is missing — see README.");
	if (!env.SESSION_SECRET) return fail(500, 'SESSION_SECRET is not set — see README.');
	const db = env.DB;
	const url = new URL(request.url);
	const path = url.pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/';
	const { method } = request;
	const body = method === 'GET' || method === 'DELETE' ? {} : await request.json().catch(() => ({}));
	const seg = path.split('/').filter(Boolean);
	const secure = url.protocol === 'https:';

	// kidId: the kid every per-kid read and write is scoped to (issue #94)
	const ctx = {
		request, env, db, url, path, method, body, seg, secure, kidId,
	};
	const pub = await publicRoutes(ctx);
	if (pub) return pub;

	const role = await readRole(request, env);
	if (!role) return fail(401, 'Please log in');
	if (path === '/me') return json({ role });

	const kid = await kidRoutes(ctx);
	if (kid) return kid;

	if (seg[0] !== 'parent') return fail(404, 'Not found');
	if (role !== 'parent') return fail(403, 'Parents only');
	return (await parentRoutes(ctx)) || fail(404, 'Not found');
}

// Every request is DEFAULT_KID's until logins exist; the login phase (#95) takes the kid from the session instead.
export const handle = (request, env) => route(request, env, DEFAULT_KID);

// Tests only: the same request made as another kid, since there is no per-kid login yet (#95). Nothing in functions/
// calls it, so no HTTP request can choose its kid; it goes away when the session carries the kid.
export const handleAsKid = (request, env, kidId) => route(request, env, kidId);
