import { api, esc } from '/js/common.js';
import { main } from './parent/state.js';
import { overview } from './parent/overview.js';
import { activity, sessions } from './parent/history.js';
import { errors } from './parent/errors.js';
import { plan } from './parent/plan.js';
import { daily } from './parent/daily.js';
import { worksheets } from './parent/worksheets.js';
import { calendar } from './parent/calendar.js';
import { questions } from './parent/questions.js';
import { family, settings } from './parent/family.js';

// ---------------- routing ----------------
let shown = '';
async function route() {
	const [name, arg] = (window.location.hash.slice(1) || 'overview').split('/');
	if (name !== shown) window.scrollTo(0, 0); // a new section starts at its top (matters on a phone's long pages)
	shown = name;
	main.innerHTML = `<p class="empty">Loading…</p>`;
	try {
		if (name === 'activity') await activity();
		else if (name === 'daily') await daily();
		else if (name === 'worksheets') await worksheets();
		else if (name === 'sessions') await sessions(arg);
		else if (name === 'errors') await errors();
		else if (name === 'plan') await plan(arg);
		else if (name === 'calendar') await calendar(arg);
		else if (name === 'questions') await questions();
		else if (name === 'family') await family();
		else if (name === 'settings') await settings();
		else await overview();
	} catch (e) { main.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', route);
document.getElementById('refresh').onclick = route;
document.getElementById('logout').onclick = async () => { await api('/logout', { body: {} }).catch(() => {}); window.location.href = '/parent-login'; };
api('/me').then((r) => { if (r.role !== 'parent') window.location.href = '/kid'; else route(); });
