// One row of "Recent innings" on the kid home: what was played, then the scoreboard figure with words under it,
// so "48/1" reads as runs and wickets and "5/6" as questions right.
import { esc, fmtDur, fmtWhen } from '/js/common.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function inningsRowHtml(r, kindName) {
	const said = `${plural(r.runs, 'run', 'runs')} for ${plural(r.wickets, 'wicket', 'wickets')}, ${r.score} of ${r.total} right`;
	return `<div class="inn"><div><b>${esc(kindName)}</b><small> · Week ${r.week} · ${fmtWhen(r.ended_at)} · ${fmtDur(r.duration_s)}</small></div>
        <div class="inn-score" aria-label="${said}"><span class="led">${r.runs}/${r.wickets}</span><small>runs/wickets</small><small>${r.score} of ${r.total} right</small></div></div>`;
}
