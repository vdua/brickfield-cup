// Parent navigation. On a computer: the row of tabs under the header. On a phone (CSS decides, at 760px and below):
// a thumb-reach tab bar fixed to the bottom with the four sections used most, and "More" opening a bottom sheet
// with the rest, so every section stays one or two taps away. These functions only build HTML, so tests can run them.

// [key, label, short label for the bottom bar, icon]
export const SECTIONS = [
	['overview', 'Overview', 'Today', 'home'],
	['plan', 'Week plan', 'Plan', 'plan'],
	['calendar', 'Calendar', 'Calendar', 'cal'],
	['activity', 'Activity', 'Activity', 'pulse'],
	['daily', 'Daily', 'Daily', 'bars'],
	['sessions', 'Sessions', 'Sessions', 'list'],
	['worksheets', 'Worksheets', 'Sheets', 'sheet'],
	['errors', 'Error notebook', 'Notebook', 'book'],
	['questions', 'Question bank', 'Questions', 'bank'],
	['family', 'Messages & rewards', 'Rewards', 'gift'],
	['settings', 'Settings', 'Settings', 'gear'],
];
// the bottom bar: these four, then More
export const BAR = ['overview', 'plan', 'calendar', 'errors'];

const PATHS = {
	home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5h4v5',
	plan: 'M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01',
	cal: 'M4 6.5h16V20H4zM4 10.5h16M8.5 3.5v5M15.5 3.5v5',
	pulse: 'M3 12h4l2.5-6 5 12 2.5-6h4',
	bars: 'M5 20V11M10 20V5M15 20v-7M20 20V9',
	list: 'M4 5h16v4H4zM4 11h16v4H4zM4 17h10',
	sheet: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7',
	book: 'M5 4.5A2.5 2.5 0 0 1 7.5 2H19v17H7.5A2.5 2.5 0 0 0 5 21.5zM5 21.5V4.5M9 7h6',
	bank: 'M4 6h16M4 12h16M4 18h10M18 16v5M15.5 18.5h5',
	gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7C9 7 7.5 3 10 3c1.5 0 2 2 2 4 0-2 .5-4 2-4 2.5 0 1 4-2 4',
	gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
	more: 'M5 12h.01M12 12h.01M19 12h.01',
	refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6',
	out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
};
export const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${PATHS[name]}"/></svg>`;

const label = (key) => SECTIONS.find((s) => s[0] === key)?.[1] || 'Overview';
const dot = (key, pending) => (key === 'family' && pending ? ` <span class="dot" aria-label="${pending} waiting">${pending}</span>` : '');
const current = (key, active) => (key === active ? ' aria-current="page"' : '');

// the computer's tab row (unchanged from before)
export const topTabsHtml = (active, pending) => SECTIONS.map(([k, l]) => `<a href="#${k}"${current(k, active)}>${l}${dot(k, pending)}</a>`).join('');

// the phone's bottom bar
export function barHtml(active, pending) {
	const inMore = !BAR.includes(active);
	const items = BAR.map((k) => {
		const [, , short, ic] = SECTIONS.find((s) => s[0] === k);
		return `<a href="#${k}"${current(k, active)}>${icon(ic)}<span>${short}</span></a>`;
	}).join('');
	return `${items}<button type="button" id="more-open" aria-haspopup="dialog"${inMore ? ' aria-current="page"' : ''}>${icon('more')}<span>${inMore ? SECTIONS.find((s) => s[0] === active)[2] : 'More'}</span>${pending ? `<span class="dot" aria-label="${pending} reward requests waiting">${pending}</span>` : ''}</button>`;
}

// the More sheet: every section not on the bar, as big tiles, then refresh and log out
export function sheetHtml(active, pending) {
	const tiles = SECTIONS.filter(([k]) => !BAR.includes(k)).map(([k, l, , ic]) => `<a class="tile" href="#${k}"${current(k, active)}>${icon(ic)}<span>${l}${dot(k, pending)}</span></a>`).join('');
	return `<div class="sheet-grab" aria-hidden="true"></div><h2 class="sheet-h">More</h2><nav class="tiles" aria-label="More sections">${tiles}</nav>
    <div class="sheet-actions"><button class="btn light" type="button" data-act="refresh">${icon('refresh')}Refresh</button><button class="btn light" type="button" data-act="logout">${icon('out')}Log out</button></div>`;
}

export const sectionTitle = label;
