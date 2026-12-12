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

export function dueTodayHtml({ dueToday: d }) {
	const rows = d.missions.map((m) => {
		const [text, cls] = STATUS[m.status] || [m.status, ''];
		return `<li>${esc(m.label)} · week ${m.week} <span class="pill ${cls}">${text}</span></li>`;
	}).join('');
	const warns = d.warnings.map((w) => `<li>${esc(w.text)} ${LINK[w.type](w)}.</li>`).join('');
	return `<section class="card due-today${d.warnings.length ? ' alert' : ''}">
    <h2>Due today</h2>
    ${rows ? `<ul class="due-list">${rows}</ul>` : '<p class="sub">Nothing scheduled for today.</p>'}
    ${warns ? `<ul class="due-warn">${warns}</ul>` : '<p class="sub" style="margin:0">Nothing needs you before he plays.</p>'}
  </section>`;
}
