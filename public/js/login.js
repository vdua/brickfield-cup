// Player login (/): the PIN pad, on a device a parent has set up (issue #95). GET /api/device says whether this
// browser is a set-up device and whose; if not, the page says how to set it up instead of showing the pad.
import { api, hydrateAssets } from '/js/common.js';
import { stadiumSVG } from '/js/art.js';

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'Go'];
const dots = document.getElementById('dots');
const err = document.getElementById('err');
const pinArea = document.getElementById('pin-area');
const notSetUp = document.getElementById('not-set-up');
let pin = '';

document.getElementById('scene').innerHTML = stadiumSVG(6, 2026, true);
hydrateAssets();
api('/me', { noRedirect: true }).then((r) => { window.location.href = r.role === 'parent' ? '/parent' : '/kid'; }).catch((e) => {
	// offline with a downloaded pack: the player can still bat (parents need the internet)
	if (e.offline && localStorage.getItem('bc_pack')) window.location.href = '/kid';
});

const showPad = (name) => {
	if (name) document.getElementById('greet').textContent = `Hi ${name}! Your PIN`;
	notSetUp.hidden = true;
	pinArea.hidden = false;
};
const showNotSetUp = () => { pinArea.hidden = true; notSetUp.hidden = false; };
api('/device', { noRedirect: true }).then((d) => (d.set_up ? showPad(d.kid.display_name) : showNotSetUp())).catch(() => showPad());

document.getElementById('pad').innerHTML = keys.map((k) => `<button class="brick ${k === 'Go' ? 'green' : 'ghost'}" type="button" data-k="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>`).join('');

const draw = () => { dots.innerHTML = Array.from({ length: Math.max(4, pin.length) }, (_, i) => `<span class="${i < pin.length ? 'on' : ''}"></span>`).join(''); };

async function go() {
	if (!pin) return;
	try {
		await api('/login', { body: { role: 'kid', pin }, noRedirect: true });
		window.location.href = '/kid';
	} catch (e) {
		err.textContent = e.message;
		pin = '';
		draw();
		if (/not set up/.test(e.message)) { err.textContent = ''; showNotSetUp(); }
	}
}

document.getElementById('pad').addEventListener('click', (e) => {
	const k = e.target.closest('button')?.dataset.k;
	if (!k) return;
	if (k === '⌫') pin = pin.slice(0, -1);
	else if (k === 'Go') { go(); return; } else if (pin.length < 8) pin += k;
	err.textContent = '';
	draw();
});
window.addEventListener('keydown', (e) => {
	if (pinArea.hidden) return;
	if (/^\d$/.test(e.key) && pin.length < 8) { pin += e.key; draw(); } else if (e.key === 'Backspace') { pin = pin.slice(0, -1); draw(); } else if (e.key === 'Enter') go();
});
draw();
