// One row of "Recent innings" on the kid home: what was played, then the runs/wickets figure (the app's usual
// pattern) with "5 of 6 correct" under it in place of a bare 5/6.
import { esc, fmtDur, fmtWhen } from '/js/common.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function inningsRowHtml(r, kindName) {
	const said = `${plural(r.runs, 'run', 'runs')} for ${plural(r.wickets, 'wicket', 'wickets')}, ${r.score} of ${r.total} correct`;
	return `<div class="inn"><div><b>${esc(kindName)}</b><small> · Week ${r.week} · ${fmtWhen(r.ended_at)} · ${fmtDur(r.duration_s)}</small></div>
        <div class="inn-score" aria-label="${said}"><span class="led">${r.runs}/${r.wickets}</span><small>${r.score} of ${r.total} correct</small></div></div>`;
}
