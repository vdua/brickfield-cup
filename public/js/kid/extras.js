// Extra practice: worksheets outside the weekly plan. He plays one whenever he likes, on screen or on paper (print the
// sheet, then fill in the answer grid). Shown on home right under the week's missions and on the Worksheets page.
// They count for nothing: no runs, wickets or streak, just his score at hand-in.
import { api, esc, toast } from '/js/common.js';
import { app, ctx } from './state.js';
import { openSheet } from './sheet-play.js';

const letter = (j) => String.fromCharCode(65 + j);

// Before a new sitting: how it works and when the clock starts. Resolves true to start.
function intro(w, mode) {
	return new Promise((resolve) => {
		const paper = mode === 'paper';
		app.innerHTML = `<div class="pitch"><div class="qcard"><h2 style="margin-top:0">${esc(w.title)}</h2>
      <p class="qtext">Extra practice: ${w.questions} questions. It won't change your runs, wickets or streak. You see your score when you hand in.</p>
      <p>${w.time_limit_min ? `Try to finish in <b>${w.time_limit_min} minutes</b>. The clock starts when you press Start.` : 'No clock: take your time.'}</p>
      ${paper ? `<p><a href="#print/${w.id}" target="_blank" rel="noopener">Print the sheet</a> and work on paper. Then fill in the answer grid on this page and hand in.</p>` : '<p>You answer on screen. You can skip and come back until you hand in.</p>'}
      <div class="answer-row"><button class="brick ghost" type="button" id="no">Not now</button><button class="brick green" type="button" id="go">Start</button></div></div></div>`;
		app.querySelector('#no').onclick = () => { window.location.hash = 'home'; resolve(false); };
		app.querySelector('#go').onclick = () => resolve(true);
	});
}

export async function playExtra(id, mode) {
	ctx.nav += 1;
	const my = ctx.nav;
	ctx.I = null;
	app.innerHTML = '<div class="pitch"><div class="loading">Opening the worksheet…</div></div>';
	let list;
	try { list = await api('/worksheets'); } catch (e) { toast(e.message, 'error'); window.location.hash = 'home'; return; }
	if (my !== ctx.nav) return;
	const w = list.find((x) => x.id === id && x.extra);
	if (!w) { toast('That worksheet is not here any more.', 'error'); window.location.hash = 'home'; return; }
	if (w.done_session) { toast('You already handed in this one.', 'error'); window.location.hash = 'sheets'; return; }
	if (!w.in_progress && !(await intro(w, mode))) return;
	let d;
	try { d = await api('/session/start', { body: { worksheet_id: id, mode } }); } catch (e) { toast(e.message, 'error'); window.location.hash = 'home'; return; }
	if (my !== ctx.nav) return;
	await openSheet(d, { sheetLink: `#print/${id}`, sheetText: 'Open the sheet' });
}

// Printable sheet: questions, options and space to work, for doing it on paper.
export async function printSheet(id) {
	ctx.nav += 1;
	ctx.I = null;
	let d;
	try { d = await api(`/worksheets/${id}`); } catch (e) { toast(e.message, 'error'); window.location.hash = 'sheets'; return; }
	const { worksheet: w, questions: qs } = d;
	document.body.classList.add('printing');
	app.innerHTML = `<main class="printsheet">
    <p class="noprint answer-row"><button class="brick green" type="button" id="pr">Print</button><button class="brick ghost" type="button" id="back">Back</button></p>
    <h1>${esc(w.title)}</h1>
    <p class="meta">${qs.length} questions${w.time_limit_min ? ` · ${w.time_limit_min} minutes` : ''} · Name ____________ · Date ____________</p>
    <ol>${qs.map((q) => `<li><p>${esc(q.prompt)}</p>
      ${q.options ? `<p class="popts">${q.options.map((o, j) => `<span>(${letter(j)}) ${esc(o)}</span>`).join('')}</p>` : ''}
      <div class="work"></div><p class="pans">Answer: ________________</p></li>`).join('')}</ol>
  </main>`;
	app.querySelector('#pr').onclick = () => window.print();
	app.querySelector('#back').onclick = () => { document.body.classList.remove('printing'); window.location.hash = 'sheets'; };
}
