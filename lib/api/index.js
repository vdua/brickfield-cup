// Brickfield Cup API — runs as a Cloudflare Pages Function (a Worker) with a D1 binding named DB.
import { json, fail } from './util.js';
import { publicRoutes } from './login.js';
import { authenticate, me } from './session.js';
import { kidRoutes } from './routes-kid.js';
import { parentRoutes } from './routes-parent.js';
import { accountRoutes } from './accounts.js';

export { isCorrect } from './answers.js';

// testKid: tests only (handleAsKid below); every real request takes its kid from the signed-in session.
async function route(request, env, testKid = null) {
	if (!env.DB) return fail(500, "D1 binding 'DB' is missing — see README.");
	if (!env.SESSION_SECRET) return fail(500, 'SESSION_SECRET is not set — see README.');
	const db = env.DB;
	const url = new URL(request.url);
	const path = url.pathname.replace(/^\/api/, '').replace(/\/+$/, '') || '/';
	const { method } = request;
	const body = method === 'GET' || method === 'DELETE' ? {} : await request.json().catch(() => ({}));
	const seg = path.split('/').filter(Boolean);
	const secure = url.protocol === 'https:';

	const base = {
		request, env, db, url, path, method, body, seg, secure,
	};
	const pub = await publicRoutes(base);
	if (pub) return pub;

	// the session says who is asking and which kid; authenticate re-checks the family (or the kid's device) every time
	const session = await authenticate(request, env, db);
	if (!session) return fail(401, 'Please log in');
	const { role } = session;
	// kidId: the kid every per-kid read and write is scoped to (issue #94); parentId: the parent signed in, if any
	const ctx = {
		...base, role, kidId: testKid ?? session.kidId, parentId: session.parentId,
	};
	if (path === '/me') return json(await me(db, { ...session, kidId: ctx.kidId }));

	const kid = await kidRoutes(ctx);
	if (kid) return kid;

	if (seg[0] !== 'parent') return fail(404, 'Not found');
	if (role !== 'parent') return fail(403, 'Parents only');
	return (await accountRoutes(ctx)) || (await parentRoutes(ctx)) || fail(404, 'Not found');
}

export const handle = (request, env) => route(request, env);

// Tests only: the same request, signed in as usual, but scoped to another kid (test/scope-by-kid.test.mjs uses it for
// parent pages of a second kid until a kid switcher exists, #97). Nothing in functions/ calls it, so no HTTP request can
// choose its kid.
export const handleAsKid = (request, env, kidId) => route(request, env, kidId);
