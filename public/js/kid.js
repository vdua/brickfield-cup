import { logEvent } from '/js/common.js';
import { ctx } from './kid/state.js';
import { home } from './kid/home.js';
import { play } from './kid/play.js';
import { sheets } from './kid/sheets.js';
import { playSheet } from './kid/sheet-play.js';
import { playExtra, printSheet } from './kid/extras.js';

// ---------- focus tracking (shown to the parent as "looked away") ----------
document.addEventListener('visibilitychange', () => {
	if (!ctx.I) return;
	if (document.hidden) { ctx.I.hiddenAt = Date.now(); logEvent('page_hidden', `ball ${ctx.I.i + 1}`, ctx.I.offline ? null : ctx.I.id); } else if (ctx.I.hiddenAt) {
		const secs = (Date.now() - ctx.I.hiddenAt) / 1000;
		ctx.I.away += secs;
		ctx.I.awayCount += 1;
		ctx.I.hiddenAt = null;
		ctx.I.t0 += secs * 1000; // don't count time away against the ball
		logEvent('page_visible', `away ${Math.round(secs)}s`, ctx.I.offline ? null : ctx.I.id);
	}
});

// ---------- routing ----------
function route() {
	document.querySelectorAll('.overlay').forEach((o) => o.remove());
	const [name, arg, slot, week] = (window.location.hash.slice(1) || 'home').split('/');
	if (name === 'sheets') sheets();
	else if (name === 'extra') playExtra(Number(arg), slot === 'paper' ? 'paper' : 'screen');
	else if (name === 'print') printSheet(Number(arg));
	else if (name === 'play' && arg === 'worksheet') playSheet(Number(week) || 0);
	else if (name === 'play' && arg) {
		if (ctx.I && ctx.I.kind === arg) return; // already batting
		play(arg, slot, Number(week) || 0);
	} else home();
}
window.addEventListener('hashchange', route);
// back online after playing offline: reload home, which syncs the offline innings (an innings in progress finishes first)
window.addEventListener('online', () => { if (ctx.offline && !ctx.I) route(); });
logEvent('app_open', navigator.userAgent.includes('Mobile') ? 'mobile' : 'desktop');
route();
