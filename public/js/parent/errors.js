// Error notebook: one card per question he got wrong (a question and its twins together), newest miss first, with
// when he missed it and every later try, India time. "Fixed" follows Replay's rule, so a right twin counts.
import { api, esc, fmtDur, fmtWhen } from '/js/common.js';
import { main, KIND, MISTAKE, begin } from './state.js';

const where = (t) => `${t.kind === 'revision' ? 'Replay' : KIND[t.kind] || t.kind}, week ${t.week}${t.source === 'paper' ? ', paper' : ''}`;
const said = (v, skipped) => (skipped || v === null ? 'left it blank' : `said <b>${esc(v)}</b>`);
const reason = (m) => `<span class="pill ${m || 'untagged'}">${MISTAKE[m || 'untagged']}</span>`;

function tryChip(t) {
	const bits = [fmtWhen(t.at), where(t)];
	if (!t.correct) bits.push(t.skipped ? 'blank' : `said ${esc(t.given)}`);
	if (t.twin) bits.push('twin');
	return `<li><a class="try ${t.correct ? 'good' : 'bad'}" href="#sessions/${t.session_id}" title="${t.correct ? 'Right' : MISTAKE[t.mistake || 'untagged']}${t.time_ms ? ` · ${fmtDur(t.time_ms / 1000)}` : ''}">${t.correct ? '✓' : '✗'} ${bits.join(' · ')}</a></li>`;
}

function card(r) {
	const first = r.tries.find((t) => !t.correct && !t.twin) || r.tries.find((t) => !t.correct);
	const when = r.misses === 1
		? `Missed on <b>${fmtWhen(r.last_missed_at)}</b>${first ? ` in ${where(first)}` : ''}`
		: `Missed ${r.misses} times · last on <b>${fmtWhen(r.last_missed_at)}</b> · first on ${fmtWhen(r.first_missed_at)}`;
	const status = r.fixed
		? `<span class="pill good">Fixed ${fmtWhen(r.fixed_at)}${r.fixed_with ? ` (with ${r.fixed_with === 'twin' ? 'a twin' : 'the original'})` : ''}</span>`
		: '<span class="pill bad">Not fixed yet</span>';
	const trail = r.tries.length > 1
		? `<div class="tries-h">Every try${r.more_tries ? ` (newest ${r.tries.length} of ${r.tries.length + r.more_tries})` : ''}:</div><ol class="tries">${r.tries.map(tryChip).join('')}</ol>`
		: '';
	const body = `<div class="meta"><span>Answer <b>${esc(r.answer)}</b></span>${r.mistakes.map(reason).join('')}<span>${esc(r.topic)}</span>${status}</div>
    ${r.method ? `<div class="how">How: ${esc(r.method)}</div>` : ''}${trail}`;
	return `<details class="err"><summary><div class="q">${esc(r.prompt)}</div>
    <div class="when">${when}</div>
    <div class="said">They ${said(r.given, r.skipped)}</div></summary>${body}</details>`;
}

export async function errors() {
	const live = begin('errors');
	const rows = await live(api('/parent/errors'));
	const topics = [...new Set(rows.map((r) => r.topic))].sort();
	main.innerHTML = `<section class="card"><h2>Error notebook</h2><p class="sub">Every question your kid got wrong, with when and what they answered. Tap a card for the answer, working and each try since (India time; tap a try to open its session). “Fixed” means they later got it, or a twin of it, right. Use it for weekend review.</p>
    <div class="filters">
      <select id="fm" aria-label="Reason"><option value="">All reasons</option>${Object.entries(MISTAKE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <select id="ft" aria-label="Topic"><option value="">All topics</option>${topics.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
      <select id="ff" aria-label="Status"><option value="open">Not fixed yet</option><option value="">All</option><option value="fixed">Fixed</option></select>
      <button class="btn light" type="button" onclick="window.print()">Print</button>
    </div><div id="elist"></div></section>`;
	const draw = () => {
		const m = main.querySelector('#fm').value;
		const t = main.querySelector('#ft').value;
		const f = main.querySelector('#ff').value;
		const list = rows.filter((r) => (!m || r.mistakes.includes(m)) && (!t || r.topic === t) && (!f || (f === 'fixed' ? r.fixed : !r.fixed)));
		main.querySelector('#elist').innerHTML = list.map(card).join('') || '<p class="empty">Nothing here.</p>';
	};
	main.querySelectorAll('.filters select').forEach((s) => s.addEventListener('change', draw));
	draw();
}
