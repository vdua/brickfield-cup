// Service worker for the installable app (Android home screen / app drawer).
// Online, everything comes from the network as before, so a deploy shows up straight away.
// The cache is only a fallback: last-seen pages and art when the phone is offline, and an
// offline page otherwise. /api/* is never cached: scores and answers always go to the server, and so do the login
// checks (/api/me, /api/device, /api/setup), so a signed-out or revoked device never sees a stale answer.
const VERSION = 'v1';
const CACHE = `brickfield-${VERSION}`;
const PRECACHE = ['/offline.html', '/icons/icon-192.png', '/icons/icon-512.png', '/manifest.webmanifest'];
const LONG_LIVED = /^\/(assets|icons)\//; // big images that rarely change

self.addEventListener('install', (e) => {
	e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
	e.waitUntil(caches.keys()
		.then((keys) => Promise.all(keys.filter((k) => k.startsWith('brickfield-') && k !== CACHE).map((k) => caches.delete(k))))
		.then(() => self.clients.claim()));
});

async function networkFirst(req) {
	const cache = await caches.open(CACHE);
	try {
		const res = await fetch(req);
		if (res.ok && res.type === 'basic') cache.put(req, res.clone());
		return res;
	} catch (err) {
		const hit = await cache.match(req);
		if (hit) return hit;
		if (req.mode === 'navigate') return cache.match('/offline.html');
		throw err;
	}
}

async function cacheFirst(req) {
	const cache = await caches.open(CACHE);
	const hit = await cache.match(req);
	const fresh = fetch(req).then((res) => {
		if (res.ok && res.type === 'basic') cache.put(req, res.clone());
		return res;
	});
	if (hit) {
		fresh.catch(() => {});
		return hit;
	}
	return fresh;
}

function strategyFor(url, method, origin) {
	if (method !== 'GET' || url.origin !== origin) return null;
	if (url.pathname.startsWith('/api/')) return null;
	return LONG_LIVED.test(url.pathname) ? 'cache-first' : 'network-first';
}

self.addEventListener('fetch', (e) => {
	const url = new URL(e.request.url);
	const s = strategyFor(url, e.request.method, self.location.origin);
	if (!s) return; // let the browser handle it normally
	e.respondWith(s === 'cache-first' ? cacheFirst(e.request) : networkFirst(e.request));
});
