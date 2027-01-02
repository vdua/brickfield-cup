// Local test server (no Cloudflare needed): node test/dev-server.mjs
// Uses Node's built-in SQLite as a stand-in for D1. For real deploys use `npx wrangler pages dev`.
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { handle } from '../lib/api.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// A D1 prepared statement: bind() returns a fresh statement carrying the arguments.
const stmt = (db, sql, args = []) => ({
	bind: (...a) => stmt(db, sql, a),
	all: async () => ({ results: db.prepare(sql).all(...args) }),
	first: async () => db.prepare(sql).get(...args) ?? null,
	run: async () => {
		const r = db.prepare(sql).run(...args);
		return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } };
	},
});
export class FakeD1 {
	constructor(file = ':memory:') { this.db = new DatabaseSync(file); }

	prepare(sql) { return stmt(this.db, sql); }

	// eslint-disable-next-line class-methods-use-this -- D1 interface: batch() needs no state of ours
	async batch(stmts) {
		const out = [];
		for (const s of stmts) out.push(await s.run());
		return out;
	}

	exec(sql) { this.db.exec(sql); }
}

// Demo logins for local dev and tests (issue #95): parent 1 signs in as DEMO.email / DEMO.password, kid 1's PIN is
// DEMO.pin. Hashed like lib/api/passwords.js does, with a low iteration count (PBKDF2_ITERATIONS, dev and tests only)
// so tests stay fast. Only filled in while parent 1 has no password, so a dev database keeps what was changed in it.
export const DEMO = { email: 'parent@example.com', password: 'brickfield-demo', pin: '1234' };
export const DEV_ITERATIONS = 1000;
export function devHash(secret, iterations = DEV_ITERATIONS) {
	const salt = randomBytes(16);
	const hash = pbkdf2Sync(String(secret), salt, iterations, 32, 'sha256');
	return `pbkdf2$${iterations}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function seedLogins(db) {
	db.prepare('UPDATE parents SET email=?, password_hash=? WHERE id=1 AND password_hash IS NULL').run(DEMO.email, devHash(DEMO.password));
	db.prepare('UPDATE kids SET pin_hash=? WHERE id=1 AND pin_hash IS NULL').run(devHash(DEMO.pin));
}

export function makeEnv(file = ':memory:') {
	const DB = new FakeD1(file);
	DB.exec(readFileSync(join(root, 'schema.sql'), 'utf8'));
	if (DB.db.prepare('SELECT COUNT(*) n FROM questions').get().n === 0) {
		DB.exec(readFileSync(join(root, 'seed.sql'), 'utf8'));
	}
	seedLogins(DB.db);
	return { DB, SESSION_SECRET: 'dev-secret-change-me', PBKDF2_ITERATIONS: String(DEV_ITERATIONS) };
}

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.css': 'text/css',
	'.js': 'text/javascript',
	'.png': 'image/png',
	'.webmanifest': 'application/manifest+json',
	'.jpg': 'image/jpeg',
	'.webp': 'image/webp',
	'.svg': 'image/svg+xml',
	'.mp3': 'audio/mpeg',
	'.json': 'application/json',
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const env = makeEnv(process.env.DB_FILE || join(root, 'test/local.sqlite'));
	const port = Number(process.env.PORT || 8788);
	createServer(async (req, res) => {
		const url = new URL(req.url, `http://localhost:${port}`);
		if (url.pathname.startsWith('/api/')) {
			const chunks = []; for await (const c of req) chunks.push(c);
			const hasBody = !['GET', 'HEAD'].includes(req.method);
			const request = new Request(url, {
				method: req.method, headers: req.headers, body: hasBody ? Buffer.concat(chunks) : undefined,
			});
			const r = await handle(request, env)
				.catch((e) => new Response(JSON.stringify({ error: e.message }), { status: 500 }));
			const headers = Object.fromEntries([...r.headers].filter(([k]) => k !== 'set-cookie'));
			const cookies = r.headers.getSetCookie(); // several cookies (bc_sess and bc_dev) must stay separate headers
			if (cookies.length) headers['set-cookie'] = cookies;
			res.writeHead(r.status, headers);
			res.end(Buffer.from(await r.arrayBuffer()));
			return;
		}
		let file = join(root, 'public', decodeURIComponent(url.pathname));
		if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
		if (!existsSync(file) && existsSync(`${file}.html`)) file += '.html';
		if (!existsSync(file)) { res.writeHead(404); res.end('Not found'); return; }
		res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
		res.end(readFileSync(file));
	}).listen(port, () => console.log(`Brickfield Cup on http://localhost:${port}  (parent ${DEMO.email} / ${DEMO.password}; kid PIN ${DEMO.pin} once a device is set up)`));
}
