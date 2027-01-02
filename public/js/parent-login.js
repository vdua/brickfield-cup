// Parent sign-in (/parent-login): email and password (issue #95). While the one-time switch-over from the shared PINs
// is still open (GET /api/setup -> needed), the page shows the setup form instead: today's parent PIN, then the
// parent's email, a new password and (optionally) a name.
import { api, hydrateAssets } from '/js/common.js';
import { stadiumSVG } from '/js/art.js';

const err = document.getElementById('err');
const signin = document.getElementById('signin');
const setup = document.getElementById('setup');

document.getElementById('scene').innerHTML = stadiumSVG(6, 2026, true);
hydrateAssets();
api('/me', { noRedirect: true }).then((r) => { window.location.href = r.role === 'parent' ? '/parent' : '/kid'; }).catch(() => {});

const show = (form) => {
	signin.hidden = form !== signin;
	setup.hidden = form !== setup;
	form.querySelector('input').focus();
};
api('/setup', { noRedirect: true }).then((r) => show(r.needed ? setup : signin)).catch(() => show(signin));

async function send(form, path, body, next) {
	const button = form.querySelector('button[type=submit]');
	err.textContent = '';
	button.disabled = true;
	try {
		await api(path, { body, noRedirect: true });
		window.location.href = next;
	} catch (e) {
		err.textContent = e.message;
		button.disabled = false;
	}
}

signin.addEventListener('submit', (e) => {
	e.preventDefault();
	send(signin, '/login', { role: 'parent', email: signin.email.value, password: signin.password.value }, '/parent');
});

setup.addEventListener('submit', (e) => {
	e.preventDefault();
	const f = Object.fromEntries(new FormData(setup));
	if (f.password !== f.password2) { err.textContent = 'The two passwords are not the same.'; return; }
	// then straight to Settings, where the Devices card sets up the kid's phone
	send(setup, '/setup', {
		parent_pin: f.parent_pin, email: f.email, password: f.password, display_name: f.display_name,
	}, '/parent#settings');
});
