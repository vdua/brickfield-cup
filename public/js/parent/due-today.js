// "Due today" card at the top of the overview: today's missions with their status, and warnings that would leave him
// with nothing to play (an empty mission today, this or next week unpublished or without questions, missions still owed).
import { esc } from '/js/common.js';

const STATUS = {
	open: ['To play', 'mid'], done: ['Done', 'good'], na: ['No questions', 'bad'], skip: ['Rest day', ''], locked: ['Later', ''], unpublished: ['Not published', ''],
};
const LINK = {
	empty: (w) => `<a href="#${w.kind === 'worksheet' ? 'worksheets' : 'questions'}">Add ${w.kind === 'worksheet' ? 'a worksheet' : 'questions'}</a> or <a href="#plan/${w.week}">move it</a>`,
	unpublished: (w) => `<a href="#plan/${w.week}">Publish week ${w.week}</a>`,
	'no-questions': () => '<a href="#questions">Question bank</a>',
	owed: () => '<a href="#calendar">See the calendar</a>',
};

// Today's weekly rest day: a button to cancel it (only shown on that day), and once cancelled, a button to bring it back.
function restHtml(d) {
	const r = d.rest;
	if (!r || !r.restDay) return '';
	if (!r.cancelled) {
		return `<div class="rest-today"><p class="sub">Today is your kid's weekly rest day, so they can't play. Cancel it to make today a normal day.</p>
      <button class="btn sm" type="button" data-rest="cancel">Cancel rest day</button></div>`;
	}
	const none = d.missions.length ? '' : ' Nothing is scheduled for today, so a missed day won\'t break their streak. To give them a mission, <a href="#plan/0">move one to today</a>.';
	return `<div class="rest-today"><p class="sub">You cancelled today's rest day, so today is a normal day: your kid can play today's missions and catch up on missed ones.${none}</p>
    <button class="btn sm light" type="button" data-rest="restore">Bring back the rest day</button></div>`;
}

export function dueTodayHtml({ dueToday: d }) {
	const rows = d.missions.map((m) => {
		const [text, cls] = STATUS[m.status] || [m.status, ''];
		return `<li>${esc(m.label)} · week ${m.week} <span class="pill ${cls}">${text}</span></li>`;
	}).join('');
	const warns = d.warnings.map((w) => `<li>${esc(w.text)} ${LINK[w.type](w)}.</li>`).join('');
	return `<section class="card due-today${d.warnings.length ? ' alert' : ''}">
    <h2>Due today</h2>
    ${restHtml(d)}
    ${rows ? `<ul class="due-list">${rows}</ul>` : '<p class="sub">Nothing scheduled for today.</p>'}
    ${warns ? `<ul class="due-warn">${warns}</ul>` : '<p class="sub" style="margin:0">Nothing needs you before your kid plays.</p>'}
  </section>`;
}
