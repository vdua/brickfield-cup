// The home screen when the phone has no connection: the missions in the downloaded pack that can be played today,
// catch-ups, what's coming, and Replay. Everything played here is saved on the phone and synced when back online.
import { esc, toast, sfx } from '/js/common.js';
import { app, ctx, TASK_COLORS } from './state.js';
import { store, istToday, pendingCount } from './offline-store.js';
import { offlineMissions, replayOffline, whyNot } from './offline-play.js';

const dayName = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const WHEN = {
	open: (m) => (m.resumable ? 'Carry on' : 'Play today'),
	missed: (m) => (m.resumable ? 'Carry on' : 'Missed. Play it now'),
	locked: (m) => `Opens ${dayName(m.day)}`,
	saved: () => 'Saved on this phone',
};
const CLS = { open: '', missed: 'late', locked: 'locked', saved: 'done' };

function tile(m, extra = '') {
	const off = m.status === 'locked' || m.status === 'saved';
	return `<button class="task ${CLS[m.status]} ${extra}" type="button" data-kind="${m.kind}" data-slot="${m.slot}" data-week="${m.week}" ${off ? "aria-disabled='true'" : ''} style="--c:${TASK_COLORS[m.kind]}">
    ${m.status === 'saved' ? `<span class="tick" aria-label="saved">✓</span>` : ''}
    <b>${esc(m.label)} <small>${m.base === 'nets' || m.base === 'puzzle' ? dayName(m.day) : `Week ${m.week}`}</small></b><small>${esc(m.hint)}</small>
    <span class="when">${esc(WHEN[m.status](m))}</span></button>`;
}

function replayTile(today) {
	const r = replayOffline(today);
	let when = r.resumable ? 'Carry on' : `${r.left} left today`;
	if (!r.resumable && !r.questions.length) when = 'No mistakes to fix';
	else if (!r.resumable && !r.left) when = 'Done for today';
	const off = !!whyNot('revision', '', 0, today);
	return `<button class="task extra" type="button" data-kind="revision" ${off ? "aria-disabled='true'" : ''} style="--c:${TASK_COLORS.revision}">
    <b>Replay</b><small>Fix old mistakes · optional</small><span class="when">${esc(when)}</span></button>`;
}

export function offlineHome({ renderBar }) {
	ctx.I = null;
	ctx.offline = true;
	if (store.state) {
		ctx.S = store.state;
		renderBar();
	}
	const today = istToday();
	const { pack } = store;
	const rest = pack.days.find((d) => d.day === today)?.rest;
	const list = offlineMissions(today);
	const now = list.filter((m) => m.day === today);
	const late = list.filter((m) => m.day < today && m.status !== 'saved');
	const coming = list.filter((m) => m.day > today);
	const waiting = pendingCount();
	app.innerHTML = `<main class="home">
    <section class="panel span2 offline-note">
      <h2>You're offline</h2>
      <p class="sub" style="margin:0">${rest ? `No innings today (${esc(rest)}). Back on the next working day!` : 'You can still play the missions below. They are saved on this phone and count as soon as you are back online.'}
      ${waiting ? `<br><b>${waiting} innings waiting to sync.</b>` : ''}</p>
    </section>
    <section class="panel span2 today"><h2>Today</h2>
      ${now.length ? `<div class="mission today-row">${now.map((m) => tile(m, 'big')).join('')}</div>` : `<p class="sub">No mission today.</p>`}
      ${late.length ? `<h3>Catch up (${late.length})</h3><p class="sub">Missions from earlier days. You can still play them, but they count as late.</p>
        <div class="mission quiet">${late.map((m) => tile(m)).join('')}</div>` : ''}
    </section>
    <section class="panel span2"><h2>Coming up</h2>
      <div class="mission">${coming.map((m) => tile(m)).join('')}${replayTile(today)}</div>
      <p class="sub" style="margin:14px 0 0">The Saturday Match, worksheets, badges and the reward shop need the internet.</p>
    </section>
  </main>`;
	app.querySelectorAll('.task').forEach((b) => b.addEventListener('click', () => {
		const why = b.dataset.kind === 'revision' ? whyNot('revision', '', 0, today) : whyNot(b.dataset.kind, b.dataset.slot, b.dataset.week, today);
		if (why) {
			toast(why, 'error');
			return;
		}
		sfx('click');
		window.location.hash = b.dataset.kind === 'revision' ? 'play/revision' : `play/${b.dataset.kind}/${b.dataset.slot}/${b.dataset.week}`;
	}));
}
