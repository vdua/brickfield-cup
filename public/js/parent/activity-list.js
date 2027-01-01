// "Everything he did" (Activity tab): his events by day, newest first, India time. Repeated app opens in a row become
// one line with a count, a day when he opened the app but finished no innings is flagged, and parent sign-ins are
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

// events (newest first) -> rows, with a run of app opens folded into one row { open: n, first, last, detail }
export function foldOpens(list) {
	const rows = [];
	for (const e of list) {
		const prev = rows.at(-1);
		if (e.type === 'app_open' && prev?.open && prev.detail === e.detail) {
			prev.open += 1;
			prev.first = e.created_at; // the list runs newest first, so this one is earlier
		} else if (e.type === 'app_open') rows.push({ open: 1, first: e.created_at, last: e.created_at, detail: e.detail });
		else rows.push(e);
	}
	return rows;
}

function rowHtml(r) {
	if (r.open) {
		const when = r.open > 1 && hhmm(r.first) !== hhmm(r.last) ? `${hhmm(r.first)}–${hhmm(r.last)}` : hhmm(r.last);
		const what = r.open > 1 ? `Opened the app ${r.open} times on ${esc(r.detail || 'a device')}` : describe({ type: 'app_open', detail: r.detail });
		return `<div class="tl"><time>${when}</time><span>${what}</span></div>`;
	}
	return `<div class="tl"><time>${hhmm(r.created_at)}</time><span>${describe(r)}${r.session_id ? ` · <a href="#sessions/${r.session_id}">session ${r.session_id}</a>` : ''}</span></div>`;
}

const SHOWN_DAYS = 7;

// "3 innings, 24 min" (or "no innings"), for a day's summary line
export function daySummary(list) {
	const starts = new Map();
	const ends = new Map();
	for (const e of list) {
		if (e.type === 'session_start') starts.set(e.session_id, Date.parse(e.created_at));
		if (e.type === 'session_end') ends.set(e.session_id, Date.parse(e.created_at));
	}
	const ids = new Set([...starts.keys(), ...ends.keys()]);
	if (!ids.size) return 'no innings';
	let ms = 0;
	for (const id of ids) if (starts.has(id) && ends.has(id)) ms += Math.max(0, ends.get(id) - starts.get(id));
	const min = Math.round(ms / 60e3);
	return `${ids.size} innings${min ? `, ${min} min` : ''}`; // innings is the same word for one or many
}

export function activityHtml(events) {
	const kid = events.filter((e) => !isParent(e));
	const parent = events.filter(isParent);
	const byDay = {};
	for (const e of kid) (byDay[istDate(e.created_at).toISOString().slice(0, 10)] ||= []).push(e);
	// each day folds to one summary line; the newest day starts open, days past the first SHOWN_DAYS sit under "Older days"
	const dayHtml = (list, i) => {
		const opened = list.some((e) => e.type === 'app_open' || e.type === 'login');
		const played = list.some((e) => e.type === 'session_start' || e.type === 'session_end');
		const flag = opened && !played ? ' <span class="pill mid">Opened the app, no innings</span>' : '';
		return `<details class="act-day"${i === 0 ? ' open' : ''}><summary class="tl-day">${fmtWhen(list[0].created_at).split(',')[0]} · ${daySummary(list)}${flag}</summary>
      ${foldOpens(list).map(rowHtml).join('')}</details>`;
	};
	const lists = Object.values(byDay);
	const older = lists.slice(SHOWN_DAYS);
	const days = lists.slice(0, SHOWN_DAYS).map(dayHtml).join('')
		+ (older.length ? `<details class="act-older"><summary>Older days (${older.length})</summary>${older.map((l) => dayHtml(l, -1)).join('')}</details>` : '');
	const parents = parent.length
		? `<details style="margin-top:14px"><summary>Parent sign-ins (${parent.length})</summary>${parent.map((e) => `<div class="tl"><time>${fmtWhen(e.created_at)}</time><span>${describe(e)}</span></div>`).join('')}</details>`
		: '';
	return `<div class="timeline">${days || '<p class="empty">Nothing yet.</p>'}</div>${parents}`;
}
