// "Everything he did" (Activity tab): his events by day, newest first, India time. Each innings is one line, repeated
// app opens in a row become one line with a count, a day when he opened the app but finished no innings is flagged, and parent sign-ins are
// kept out of his list (they are listed apart, under the timeline).
import { esc, fmtWhen, istDate } from '/js/common.js';
import { KIND } from './state.js';

export const EVT = {
	login: (d) => `Logged in (${d === 'parent' ? 'parent' : 'player'})`,
	login_fail: (d) => `Wrong PIN tried (${d})`,
	app_open: (d) => `Opened the app on ${d}`,
	session_start: (d) => `Started ${KIND[d] || d}`,
	session_end: (d) => `Finished — ${d} correct`,
	session_quit: (d) => `Retired early ${d}`,
	page_hidden: (d) => `Switched away from the app (${d})`,
	page_visible: (d) => `Came back — ${d}`,
	sound_toggle: (d) => `Sound ${d}`,
	reaction: (d) => `Reacted: ${d}`,
	view: (d) => d,
};
export const describe = (e) => esc((EVT[e.type] || ((x) => `${e.type} ${x}`))(e.detail || ''));
const hhmm = (iso) => istDate(iso).toISOString().slice(11, 16);
const isParent = (e) => (e.type === 'login' || e.type === 'login_fail') && e.detail === 'parent';

// events (newest first) -> rows. Everything that belongs to one innings (start, finish or early exit, switching away and
// back) becomes one innings row; a run of app opens on one device becomes one row, and a sign-in just before it joins it;
// wrong PINs in a row become one row with a count.
const SIGN_IN_GAP_MS = 60e3;
export function foldOpens(list) {
	const rows = [];
	const innings = new Map();
	for (const e of list) {
		const prev = rows.at(-1);
		if (e.session_id) {
			let r = innings.get(e.session_id);
			if (!r) { r = { innings: e.session_id, events: [] }; innings.set(e.session_id, r); rows.push(r); }
			r.events.push(e);
		} else if (e.type === 'app_open' && prev?.open && prev.detail === e.detail && !prev.signedIn) {
			prev.open += 1;
			prev.first = e.created_at; // the list runs newest first, so this one is earlier
		} else if (e.type === 'app_open') {
			rows.push({ open: 1, first: e.created_at, last: e.created_at, detail: e.detail });
		} else if (e.type === 'login' && prev?.open && !prev.signedIn && Date.parse(prev.first) - Date.parse(e.created_at) <= SIGN_IN_GAP_MS) {
			prev.signedIn = true; // signed in, then the app opened: one line
		} else if (e.type === 'login_fail' && prev?.fails && prev.detail === e.detail) {
			prev.fails += 1;
			prev.first = e.created_at;
		} else if (e.type === 'login_fail') {
			rows.push({ fails: 1, first: e.created_at, last: e.created_at, detail: e.detail });
		} else rows.push(e);
	}
	return rows;
}

const times = (n) => (n === 1 ? 'once' : `${n === 2 ? 'twice' : `${n} times`}`);
const span = (first, last) => (hhmm(first) !== hhmm(last) ? `${hhmm(first)}–${hhmm(last)}` : hhmm(last));

// one innings: "Nets · 3/4 correct · 7 min · switched away twice"
export function inningsText(events) {
	const of = (t) => events.find((x) => x.type === t);
	const start = of('session_start');
	const end = of('session_end');
	const kind = String(start?.detail || '').replace(/ offline$/, '');
	const name = KIND[kind] || kind.replace(/^./, (c) => c.toUpperCase()) || 'Innings';
	const bits = [esc(name)];
	if (end) {
		const m = String(end.detail || '').match(/^(\d+\/\d+)\s*(.*)$/);
		const note = m && m[2] && !kind.includes(m[2]) ? ` (${esc(m[2])})` : ''; // "paper"; not "extra" on an extra worksheet
		bits.push(m ? `${m[1]} correct${note}` : esc(end.detail));
	} else bits.push(of('session_quit') ? 'retired early' : 'not finished');
	if (start && end) bits.push(`${Math.max(1, Math.round((Date.parse(end.created_at) - Date.parse(start.created_at)) / 60e3))} min`);
	const away = events.filter((x) => x.type === 'page_hidden').length;
	if (away) bits.push(`switched away ${times(away)}`);
	if (/ offline$/.test(String(start?.detail || ''))) bits.push('played offline');
	return bits.join(' · ');
}

function rowHtml(r) {
	if (r.innings) {
		const first = r.events.at(-1).created_at;
		const last = r.events[0].created_at;
		return `<div class="tl"><time>${span(first, last)}</time><span><a href="#sessions/${r.innings}">${inningsText(r.events)}</a></span></div>`;
	}
	if (r.open) {
		const device = esc(r.detail || 'a device');
		let what = r.open > 1 ? `Opened the app ${r.open} times on ${device}` : `Opened the app on ${device}`;
		if (r.signedIn) what = r.open > 1 ? `Signed in and opened the app ${r.open} times on ${device}` : `Signed in and opened the app on ${device}`;
		return `<div class="tl"><time>${r.open > 1 ? span(r.first, r.last) : hhmm(r.last)}</time><span>${what}</span></div>`;
	}
	if (r.fails) return `<div class="tl"><time>${span(r.first, r.last)}</time><span>Wrong PIN tried${r.fails > 1 ? ` ${r.fails} times` : ''} (${esc(r.detail)})</span></div>`;
	return `<div class="tl"><time>${hhmm(r.created_at)}</time><span>${describe(r)}</span></div>`;
}

export function activityHtml(events) {
	const kid = events.filter((e) => !isParent(e));
	const parent = events.filter(isParent);
	const byDay = {};
	for (const e of kid) (byDay[istDate(e.created_at).toISOString().slice(0, 10)] ||= []).push(e);
	const days = Object.values(byDay).map((list) => {
		const opened = list.some((e) => e.type === 'app_open' || e.type === 'login');
		const played = list.some((e) => e.type === 'session_start' || e.type === 'session_end');
		const flag = opened && !played ? ' <span class="pill mid">Opened the app, no innings</span>' : '';
		return `<div class="tl-day">${fmtWhen(list[0].created_at).split(',')[0]}${flag}</div>${foldOpens(list).map(rowHtml).join('')}`;
	}).join('');
	const parents = parent.length
		? `<details style="margin-top:14px"><summary>Parent sign-ins (${parent.length})</summary>${parent.map((e) => `<div class="tl"><time>${fmtWhen(e.created_at)}</time><span>${describe(e)}</span></div>`).join('')}</details>`
		: '';
	return `<div class="timeline">${days || '<p class="empty">Nothing yet.</p>'}</div>${parents}`;
}
