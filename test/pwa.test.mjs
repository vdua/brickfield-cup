// Installable app (manifest + service worker): node test/pwa.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const pub = (p) => new URL(`../public${p}`, import.meta.url);

// ---- manifest: what Chrome on Android needs to offer "Install app"
const m = JSON.parse(readFileSync(pub('/manifest.webmanifest'), 'utf8'));
assert.ok(m.name && m.short_name, 'name and short_name');
assert.ok(m.short_name.length <= 12, 'short_name fits under a home screen icon');
assert.equal(m.start_url, '/');
assert.equal(m.scope, '/');
assert.ok(['standalone', 'fullscreen'].includes(m.display), 'opens without the browser bar');
assert.match(m.theme_color, /^#[0-9a-f]{6}$/i);
assert.match(m.background_color, /^#[0-9a-f]{6}$/i);

// PNG width/height straight from the IHDR chunk
const pngSize = (path) => {
	const b = readFileSync(pub(path));
	assert.equal(b.toString('ascii', 1, 4), 'PNG', `${path} is a PNG`);
	return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
};
const icons = [...m.icons, ...m.shortcuts.flatMap((s) => s.icons || [])];
for (const icon of icons) {
	assert.ok(existsSync(pub(icon.src)), `${icon.src} exists`);
	assert.equal(pngSize(icon.src), icon.sizes, `${icon.src} is ${icon.sizes}`);
}
const has = (size, purpose) => m.icons.some((i) => i.sizes === size && (i.purpose || 'any').split(' ').includes(purpose));
assert.ok(has('192x192', 'any') && has('512x512', 'any'), '192 and 512 icons');
assert.ok(has('512x512', 'maskable'), 'maskable icon for Android adaptive icons');
for (const s of m.shortcuts) assert.ok(s.url.startsWith('/'), 'shortcuts stay on the site');

// ---- every page links the manifest and loads the installer script
for (const page of ['index.html', 'kid.html', 'parent.html', 'parent-login.html']) {
	const html = readFileSync(pub(`/${page}`), 'utf8');
	assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/, `${page} links the manifest`);
	assert.match(html, /<meta name="theme-color"/, `${page} sets theme-color`);
	assert.match(html, /src="\/js\/pwa\.js"/, `${page} loads pwa.js`);
	const icon = html.match(/rel="icon" href="([^"]+)"/)[1];
	assert.ok(existsSync(pub(icon)), `${page} favicon exists`);
}
for (const page of ['index.html', 'parent-login.html']) {
	assert.match(readFileSync(pub(`/${page}`), 'utf8'), /id="install"[^>]*hidden/, `${page} has a hidden install button`);
}

// ---- service worker: run it in a sandbox and check which requests it answers
const listeners = {};
const cached = new Map();
const cache = {
	addAll: async (list) => list.forEach((u) => cached.set(u, `cached ${u}`)),
	put: async (req, res) => cached.set(new URL(req.url).pathname, res.body),
	match: async (req) => cached.get(typeof req === 'string' ? req : new URL(req.url).pathname),
};
let online = true;
const sandbox = {
	self: {
		addEventListener: (type, fn) => { listeners[type] = fn; },
		location: { origin: 'https://brickfield.test' },
		skipWaiting: async () => {},
		clients: { claim: async () => {} },
	},
	caches: { open: async () => cache, keys: async () => ['brickfield-old', 'other-app'], delete: async (k) => k },
	fetch: async (req) => {
		if (!online) throw new TypeError('offline');
		return { ok: true, type: 'basic', body: `net ${new URL(req.url).pathname}`, clone() { return this; } };
	},
	URL,
	Promise,
};
vm.runInNewContext(readFileSync(pub('/sw.js'), 'utf8'), sandbox);
assert.ok(listeners.install && listeners.activate && listeners.fetch, 'install, activate and fetch handlers');

let waits = [];
const ev = () => ({ waitUntil: (p) => waits.push(p) });
listeners.install(ev());
await Promise.all(waits);
assert.ok(cached.has('/offline.html'), 'offline page precached on install');
waits = [];
listeners.activate(ev());
await Promise.all(waits);

async function fetchVia(url, { method = 'GET', mode = 'cors' } = {}) {
	let answer = null;
	listeners.fetch({ request: { url, method, mode }, respondWith: (p) => { answer = p; } });
	if (!answer) return 'passed through';
	const res = await answer;
	return res.body ?? res;
}

// scores and answers never come from the cache
assert.equal(await fetchVia('https://brickfield.test/api/state'), 'passed through');
for (const p of ['/api/device', '/api/setup', '/api/me']) assert.equal(await fetchVia(`https://brickfield.test${p}`), 'passed through', `${p}: a login answer is never cached (#95)`);
assert.equal(await fetchVia('https://brickfield.test/api/session/answer', { method: 'POST' }), 'passed through');
assert.equal(await fetchVia('https://brickfield.test/kid', { method: 'POST' }), 'passed through');
assert.equal(await fetchVia('https://fonts.googleapis.com/css2?family=Figtree'), 'passed through');

// online: pages and code come fresh from the network
assert.equal(await fetchVia('https://brickfield.test/kid', { mode: 'navigate' }), 'net /kid');
assert.equal(await fetchVia('https://brickfield.test/js/kid.js'), 'net /js/kid.js');
assert.equal(await fetchVia('https://brickfield.test/assets/coach.webp'), 'net /assets/coach.webp');

// offline: last seen copy, or the offline page for a page never opened
online = false;
assert.equal(await fetchVia('https://brickfield.test/kid', { mode: 'navigate' }), 'net /kid');
assert.equal(await fetchVia('https://brickfield.test/parent', { mode: 'navigate' }), 'cached /offline.html');
assert.equal(await fetchVia('https://brickfield.test/assets/coach.webp'), 'net /assets/coach.webp');
await assert.rejects(fetchVia('https://brickfield.test/js/never-seen.js'));

// ---- headers: the service worker and manifest are never cached by the browser
const headers = readFileSync(pub('/_headers'), 'utf8');
assert.match(headers, /\/sw\.js\n\s+Cache-Control: no-cache/);
assert.match(headers, /\/manifest\.webmanifest\n\s+Content-Type: application\/manifest\+json/);

console.log('pwa tests passed');
