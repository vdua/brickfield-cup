// Makes the site installable as an app (Android "Install app" / home screen).
// Loaded on every page. Registers the service worker, and on the login pages shows an
// "Install the app" button when the browser offers installing (Chrome on Android does).
let deferred = null;

if ('serviceWorker' in navigator) {
	window.addEventListener('load', () => {
		navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Service worker not registered', e));
	});
}

const button = () => document.getElementById('install');

window.addEventListener('beforeinstallprompt', (e) => {
	e.preventDefault();
	deferred = e;
	const b = button();
	if (b) b.hidden = false;
});

window.addEventListener('appinstalled', () => {
	deferred = null;
	const b = button();
	if (b) b.hidden = true;
});

document.addEventListener('click', async (e) => {
	if (!e.target.closest('#install') || !deferred) return;
	deferred.prompt();
	await deferred.userChoice;
	deferred = null;
	button().hidden = true;
});
