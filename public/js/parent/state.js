// Shared parent-dashboard state and small helpers.
import { topTabsHtml, barHtml, sheetHtml, sectionTitle } from './nav.js';

export const main = document.getElementById('main');
export const tabs = document.getElementById('tabs');
export const ctx = { OV: null, pending: 0, nav: 0 }; // OV: cached /api/parent/overview, pending: reward requests waiting, nav: navigation count
export const KIND = { diagnostic: 'Diagnostic', before: 'Before-check', after: 'After-check', practice: 'Practice', puzzle: 'Puzzles', worksheet: 'Worksheet', revision: 'Replay (mistakes)', mock: 'Mock', twin: 'Twin (Replay only)' };
export const MISTAKE = { careless: 'Silly slip', method: "Didn't know how", misread: 'Misread', guess: 'Guessed', untagged: 'Not tagged' };
export const MCOL = { careless: '#f08c00', method: '#1c7ed6', misread: '#e03131', guess: '#7048e8', untagged: '#ced4da' };
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
export const score = (x) => (x ? `${x.score}/${x.total}` : '—');
export const level = (p) => {
	if (p === null) return '';
	if (p >= 80) return 'good';
	return p >= 60 ? 'mid' : 'bad';
};

export function renderTabs(active) {
	tabs.innerHTML = topTabsHtml(active, ctx.pending);
	const bar = document.getElementById('bnav');
	const sheet = document.getElementById('more');
	const title = document.getElementById('section-title');
	if (title) title.textContent = sectionTitle(active);
	if (bar) {
		bar.innerHTML = barHtml(active, ctx.pending);
		bar.querySelector('#more-open').onclick = () => sheet?.showModal();
	}
	if (sheet) {
		sheet.innerHTML = sheetHtml(active, ctx.pending);
		sheet.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => sheet.close()));
		sheet.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
			sheet.close();
			document.getElementById(b.dataset.act)?.click();
		}));
		// tap on the dimmed backdrop (outside the sheet's box) closes it
		sheet.onclick = (e) => {
			const r = sheet.getBoundingClientRect();
			if (e.target === sheet && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right)) sheet.close();
		};
	}
}

// A section's data can arrive after the parent has already moved on (tapped another tab, or opened another week).
// begin(name) marks the section as shown and returns live(promise): it waits for a load and then throws Stale if this
// section is no longer the one on screen, so a late answer never draws over the newer page. route() and the
// unhandledrejection handler in parent.js ignore Stale.
export class Stale extends Error {
	constructor() { super('stale page load'); this.stale = true; }
}
const sectionNow = () => (window.location.hash.slice(1) || 'overview').split('/')[0];
export function begin(name) {
	renderTabs(name);
	const nav = ctx.nav;
	return async (promise) => {
		const r = await promise;
		if (nav !== ctx.nav || sectionNow() !== name) throw new Stale();
		return r;
	};
}
