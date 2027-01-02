// Extra practice lists: the home panel and the Worksheets page rows. Pure HTML, so home and the list need no player code.
// Extra worksheets are played whenever he likes, on screen or on paper, and count for nothing: no runs, wickets or streak.
import { esc } from '/js/common.js';

const facts = (x) => `${x.questions} questions${x.time_limit_min ? ` · ${x.time_limit_min} min` : ' · no clock'}`;
const startButtons = (x) => `<a class="brick green" href="#extra/${x.id}/screen">Play on screen</a>
      <a class="brick yellow" href="#extra/${x.id}/paper">Do on paper</a>`;
const printLink = (x) => `<a class="brick ghost" href="#print/${x.id}" target="_blank" rel="noopener">Print</a>`;

// Home panel: the extra worksheets he has not handed in yet (from /api/state).
export function extrasHtml(list) {
	if (!list?.length) return '';
	return `<section class="panel span2 extras">
      <h2>Extra practice</h2>
      <p class="sub">Practice sheets from your parent. Play one whenever you like, on screen or on paper. Your runs, wickets and streak stay as they are: you just see your score.</p>
      <div class="sheetlist">${list.map((x) => `<div class="sheet"><div><b>${esc(x.title)}</b><small>${facts(x)}${x.open_source ? ' · started' : ''}</small></div>
        <div class="acts">${x.open_source ? `<a class="brick green" href="#extra/${x.id}/screen">Carry on</a>` : startButtons(x)}</div></div>`).join('')}</div>
    </section>`;
}

// A row on the Worksheets page (from /api/worksheets).
export function extraRowHtml(w) {
	const done = !!w.done_session;
	let acts = startButtons(w);
	if (done) acts = '<span class="chip pace1">Done</span>';
	else if (w.in_progress) acts = `<a class="brick green" href="#extra/${w.id}/screen">Carry on</a>`;
	return `<div class="sheet ${done ? 'done' : ''}"><div><b>${esc(w.title)}</b>
      <small>Extra practice · ${facts(w)}</small>${done ? `<small>Handed in · ${w.score}/${w.total} correct</small>` : ''}</div>
      <div class="acts">${printLink(w)}${acts}</div></div>`;
}
