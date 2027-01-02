// Overview tiles: each function turns one part of /api/parent/overview/<part> into the HTML of one region of the page.
import { esc } from '/js/common.js';
import { MISTAKE, MCOL, pct, score, level } from './state.js';

export const SPIN = '<span class="spin" role="status" aria-label="Loading"></span>';

const masteryColor = (accuracy) => {
	if (accuracy >= 80) return 'var(--green)';
	return accuracy >= 60 ? 'var(--amber)' : 'var(--red)';
};
const last7Of = (core) => {
	const last7 = core.daily.slice(-7);
	const balls = last7.reduce((a, d) => a + d.balls, 0);
	return { last7, balls, acc: pct(last7.reduce((a, d) => a + d.correct, 0), balls) };
};
const weakestOf = (topics) => [...topics].sort((a, b) => a.accuracy - b.accuracy).find((t) => t.attempts >= 3);

// ---- header: needs core; the weakest topic is added when topics has arrived
export function headHtml(core, topics) {
	const { last7, acc } = last7Of(core);
	const min7 = last7.reduce((a, d) => a + d.minutes, 0);
	const days7 = last7.filter((d) => d.sessions).length;
	const weakest = topics && weakestOf(topics.topics);
	const bits = [`${esc(core.settings.player_name || 'They')} played ${days7} of the last 7 days (${min7} min)`];
	if (acc !== null) bits.push(`with ${acc}% accuracy`);
	const row = core.tracker[core.week - 1];
	return `<p class="sub" style="margin:0 0 4px;color:var(--muted)">Week ${core.week} of 19 · ${esc(row.topic)} · ${esc(row.phase)} phase</p>
    <p class="lead">${bits.join(' ')}.${weakest ? ` Weakest topic so far: ${esc(weakest.topic)} (${weakest.accuracy}%).` : ''}</p>`;
}

// ---- KPI tiles: [label, value, note, alert?]
export const KPIS = {
	runs: (core) => ({ label: 'Total runs', value: core.totals.runs, note: `incl. ${core.totals.bonus} byes · ${core.totals.wallet} left to spend · ${core.stage}` }),
	week: (core) => ({ label: 'This week', value: `${core.tracker[core.week - 1].minutes} min`, note: `focused time (goal ${core.settings.daily_goal_min}/day)` }),
	acc: (core) => {
		const { acc, balls } = last7Of(core);
		return { label: 'Accuracy, 7 days', value: `${acc ?? '—'}${acc !== null ? '%' : ''}`, note: `${balls} questions` };
	},
	rewards: (core) => {
		const n = core.pendingRewards.length;
		return { label: 'Reward requests', value: n, note: n ? '<a href="#family">Review now</a>' : 'none waiting', alert: !!n };
	},
	streak: (data) => ({ label: 'Streak', value: `${data.streak} d`, note: 'days in a row' }),
	slips: ({ mistakes }) => {
		const wrong = mistakes.reduce((a, m) => a + m.n, 0);
		const careless = mistakes.find((m) => m.m === 'careless')?.n || 0;
		return { label: 'Silly slips', value: careless, note: `${wrong ? Math.round((careless / wrong) * 100) : 0}% of all misses`, alert: !!(careless && wrong && careless / wrong >= 0.3) };
	},
};
export const kpiHtml = (k) => `<small>${k.label}</small><b>${k.value}</b><em>${k.note}</em>`;

// ---- this week's maximum
export function weekMaxCard(n) {
	if (!n) return '';
	if (!n.hasQuestions) return `<section class="card"><h2>This week's maximum</h2><p class="sub">Week ${n.week} (${esc(n.topic)}) has no questions loaded yet, so there is nothing to total. Add its questions to see the maximum runs.</p></section>`;
	return `<section class="card"><h2>This week's maximum: up to ${n.total.max} runs</h2>
    <p class="sub">Week ${n.week}, ${esc(n.topic)}. Each part runs from 0 to its maximum (every answer right, the hardest questions drawn). Missed missions stay in because they can still be caught up for runs; rest days and holidays are left out. Earned so far this week: ${n.earned} runs. Use it to set reward prices.</p>
    <table><thead><tr><th>Part</th><th class="num">Questions</th><th class="num">Runs</th></tr></thead><tbody>
    ${n.parts.map((p) => `<tr><td>${esc(p.label)}</td><td class="num">${p.n}</td><td class="num">0–${p.max}</td></tr>`).join('')}
    <tr><td>Regularity bonus (${n.bonus.days} working days)</td><td class="num"></td><td class="num">${n.bonus.banked}–${n.bonus.max}</td></tr>
    <tr><td><b>Total</b></td><td class="num"></td><td class="num"><b>0–${n.total.max}</b></td></tr></tbody></table>
    <p class="sub" style="margin-top:8px">The bonus shows what is banked so far up to what your kid can reach by playing every remaining working day, continuing their current streak (capped at 6 a day). Replay sessions are not counted.</p></section>`;
}

// ---- weekly tracker: a table on a computer; on a phone, a card per week played (this week first) with a
// before→after "dumbbell", and the weeks still to come folded away
const trackerCell = (r) => {
	const b = r.before ? pct(r.before.score, r.before.total) : null;
	const a = r.after ? pct(r.after.score, r.after.total) : null;
	const gain = r.before && r.after
		? r.after.score - Math.round((r.before.score / r.before.total) * r.after.total)
		: null;
	let gainClass = '';
	if (gain > 0) gainClass = 'up';
	else if (gain < 0) gainClass = 'down';
	return { b, a, gain, gainClass, gainText: gain !== null ? `<span class="gain ${gainClass}">${gain > 0 ? '+' : ''}${gain}</span>` : '' };
};

function dumbbell(c) {
	if (c.b === null && c.a === null) return '';
	const lo = Math.min(c.b ?? c.a, c.a ?? c.b);
	const hi = Math.max(c.b ?? c.a, c.a ?? c.b);
	const said = [c.b !== null ? `before-check ${c.b}%` : '', c.a !== null ? `after-check ${c.a}%` : ''].filter(Boolean).join(', ');
	return `<div class="dumbbell ${c.gainClass}" role="img" aria-label="${said}"><i class="db-line" style="left:${lo}%;width:${hi - lo}%"></i>
    ${c.b !== null ? `<i class="db-b" style="left:${c.b}%"></i>` : ''}${c.a !== null ? `<i class="db-a" style="left:${c.a}%"></i>` : ''}</div>`;
}

function weekCard(r, now) {
	const c = trackerCell(r);
	const bits = [
		r.before ? `Before <span class="pill ${level(c.b)}">${score(r.before)}</span>` : 'No before-check yet',
		r.after ? `After <span class="pill ${level(c.a)}">${score(r.after)}</span>` : '',
		r.practice ? `Practice ${r.practice.pct}% (${r.practice.sessions})` : '',
		r.mock ? `Mock ${score(r.mock)}` : '',
		r.careless ? `${r.careless} slip${r.careless > 1 ? 's' : ''}` : '',
		r.minutes ? `${r.minutes} min` : '',
	].filter(Boolean);
	return `<li class="wk${now ? ' now' : ''}"><div class="wk-h"><b>W${r.week}</b><span>${esc(r.topic)}</span>${now ? '<span class="pill mid">This week</span>' : ''}${c.gainText}</div>
    ${dumbbell(c)}<div class="wk-m">${bits.map((x) => `<span>${x}</span>`).join('')}</div></li>`;
}

export function trackerHtml(core) {
	const w = core.week;
	const rows = core.tracker.map((r) => {
		const c = trackerCell(r);
		let rowClass = '';
		if (r.week === w) rowClass = 'now';
		else if (r.week > w) rowClass = 'future';
		return `<tr class="${rowClass}">
          <td data-l="Week">${r.week}</td><td data-l="Topic">${esc(r.topic)}</td>
          <td class="num" data-l="Before">${r.before ? `<span class="pill ${level(c.b)}">${score(r.before)}</span>` : ''}</td>
          <td class="num" data-l="After">${r.after ? `<span class="pill ${level(c.a)}">${score(r.after)}</span>` : ''}</td>
          <td class="num" data-l="Gain">${c.gainText}</td>
          <td class="num" data-l="Practice">${r.practice ? `${r.practice.pct}% <small>(${r.practice.sessions})</small>` : ''}</td>
          <td class="num" data-l="Mock">${r.mock ? score(r.mock) : ''}</td>
          <td class="num" data-l="Slips">${r.careless || ''}</td>
          <td class="num" data-l="Minutes">${r.minutes || ''}</td></tr>`;
	}).join('');
	const played = core.tracker.filter((r) => r.week <= w).reverse();
	const later = core.tracker.filter((r) => r.week > w);
	const cards = `<div class="wk-cards"><div class="legend wk-key"><span><i class="db-b"></i>Before-check</span><span><i class="db-a"></i>After-check</span></div>
    <ol class="wk-list">${played.map((r) => weekCard(r, r.week === w)).join('')}</ol>
    ${later.length ? `<details class="wk-later"><summary>Weeks ${later[0].week}–${later.at(-1).week} still to come</summary><ol>${later.map((r) => `<li><b>W${r.week}</b> ${esc(r.topic)}</li>`).join('')}</ol></details>` : ''}</div>`;
	return `<div class="scroll tracker-table"><table><thead><tr><th>Wk</th><th>Topic</th><th class="num">Before</th><th class="num">After</th><th class="num">Gain</th><th class="num">Practice</th><th class="num">Mock</th><th class="num">Slips</th><th class="num">Min</th></tr></thead><tbody>${rows}</tbody></table></div>${cards}`;
}

// ---- topic mastery
export function masteryHtml({ topics }) {
	const sorted = [...topics].sort((a, b) => a.accuracy - b.accuracy);
	const weakest = weakestOf(sorted);
	return `${weakest ? `<div class="focus" style="margin-bottom:14px"><b>Focus next:</b> ${esc(weakest.topic)} — ${weakest.accuracy}% over ${weakest.attempts} questions${weakest.careless ? `, ${weakest.careless} silly slip${weakest.careless > 1 ? 's' : ''}` : ''}. ${weakest.accuracy < 60 ? 'Re-teach with a bar model this weekend, then a Replay session.' : 'Add a Replay session midweek.'}</div>` : ''}
      <div class="mastery">${sorted.map((t) => `<div class="mrow"><span>${esc(t.topic)}</span>
        <div class="track"><div class="fill" style="width:${t.accuracy}%;background:${masteryColor(t.accuracy)}"></div></div><b class="num" style="text-align:right">${t.accuracy}%</b>
        <div class="meta"><span>${t.attempts} Qs</span><span>avg ${t.avgSec}s</span>${t.careless ? `<span>${t.careless} slip${t.careless > 1 ? 's' : ''}</span>` : ''}<span class="strip">${t.recent.slice().reverse().map((c) => `<i class="${c ? 'ok' : ''}"></i>`).join('')}</span></div></div>`).join('') || `<p class="empty">No answers yet.</p>`}</div>`;
}

// ---- why answers were wrong
export function wrongHtml({ mistakes }) {
	const wrong = mistakes.reduce((a, m) => a + m.n, 0);
	return `<p class="sub">Their own honest review after each miss (${wrong} misses).</p>
      <div class="stack">${mistakes.map((m) => `<span title="${MISTAKE[m.m]}: ${m.n}" style="width:${(m.n / Math.max(1, wrong)) * 100}%;background:${MCOL[m.m]}"></span>`).join('')}</div>
      <div class="legend" style="margin-top:10px">${mistakes.map((m) => `<span><i style="background:${MCOL[m.m]}"></i>${MISTAKE[m.m]} · ${m.n}</span>`).join('')}</div>`;
}

export const badgesHtml = ({ badges, total }) => `<p class="sub">${badges.length} of ${total}</p>
      <div>${badges.map((b) => `<span class="pill" style="margin:0 6px 6px 0;background:${b.color}22;color:${b.color}">${esc(b.name)}</span>`).join('') || '<span class="sub">None yet.</span>'}</div>`;

// ---- daily practice chart
export const dailyLegend = (goal) => `<div class="legend"><span><i style="background:var(--green)"></i>On task</span><span><i style="background:var(--away)"></i>Looked away</span><span><i style="background:none;border-top:2px dashed var(--ink);height:0;border-radius:0"></i>Daily goal (${goal} min)</span></div>`;

export function drawDaily(box, days, goal) {
	const draw = () => {
		const W = box.clientWidth; const H = box.clientHeight; const
			pad = { l: 30, r: 6, t: 10, b: 22 };
		const max = Math.max(goal * 1.2, ...days.map((d) => d.minutes + d.awayMin), 10);
		const bw = (W - pad.l - pad.r) / days.length;
		const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
		const ticks = [0, Math.round(max / 2), Math.round(max)];
		let svg = ticks.map((t) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}" class="ch-grid"/><text x="${pad.l - 6}" y="${y(t) + 4}" font-size="11" text-anchor="end" class="ch-txt">${t}</text>`).join('');
		days.forEach((d, i) => {
			const x = pad.l + i * bw + bw * 0.15; const
				w = bw * 0.7;
			if (d.minutes) svg += `<rect x="${x}" y="${y(d.minutes)}" width="${w}" height="${y(0) - y(d.minutes)}" rx="2" class="ch-on"><title>${d.day}: ${d.minutes} min, ${d.sessions} sessions, ${d.correct}/${d.balls} correct</title></rect>`;
			if (d.awayMin) svg += `<rect x="${x}" y="${y(d.minutes + d.awayMin)}" width="${w}" height="${y(d.minutes) - y(d.minutes + d.awayMin)}" class="ch-away"/>`;
			const dt = new Date(`${d.day}T00:00:00Z`);
			if (i % (W < 520 ? 7 : 3) === 0 || i === days.length - 1) svg += `<text x="${x + w / 2}" y="${H - 6}" font-size="11" text-anchor="middle" class="ch-txt">${dt.getUTCDate()}/${dt.getUTCMonth() + 1}</text>`;
		});
		svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(goal)}" y2="${y(goal)}" class="ch-goal" stroke-dasharray="5 4"/>`;
		box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutes practised per day">${svg}</svg>`;
	};
	new ResizeObserver(draw).observe(box);
}
