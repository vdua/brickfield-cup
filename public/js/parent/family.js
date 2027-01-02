import { api, esc, toast, fmtWhen } from '/js/common.js';
import { main, ctx, renderTabs, begin } from './state.js';
import { weeksText, priceHint } from './reward-weeks.js';
import { rewardListHtml } from './reward-list.js';
import { accountHtml, wireAccount } from './devices.js';

// ---------------- messages & rewards ----------------
export async function family() {
	const live = begin('family');
	const [msgs, rewards, rate] = await live(Promise.all([api('/parent/messages'), api('/parent/rewards'), api('/parent/rewards/rate').catch(() => null)]));
	ctx.pending = rewards.filter((r) => r.status === 'requested').length;
	renderTabs('family');
	main.innerHTML = `<div class="grid2">
  <section class="card"><h2>Send your kid a message</h2><p class="sub">Coach Stumpy shows it on their home screen. You'll see when they read it and how they react.</p>
    <form id="mf" class="field"><textarea name="body" maxlength="280" placeholder="Great work on fractions this week! Proud of you." required></textarea><div><button class="btn green" type="submit">Send</button></div></form>
    <div style="margin-top:10px">${msgs.map((m) => `<div class="msg">${esc(m.body)}<br><small>${fmtWhen(m.created_at)} · ${m.seen_at ? `read ${fmtWhen(m.seen_at)}` : 'not read yet'}${m.reaction ? ` · reacted “${esc(m.reaction)}”` : ''}</small></div>`).join('')}</div>
  </section>
  <section class="card"><h2>Reward shop</h2><p class="sub">Your kid spends runs on these. Approving keeps the runs spent and puts a fresh copy back in the shop; declining refunds them.</p>
    ${rewards.filter((r) => r.status === 'requested').map((r) => `<div class="focus ask" style="margin-bottom:10px"><b>${esc(r.title)}</b> · ${r.cost} runs · asked ${fmtWhen(r.requested_at)}${weeksText(r.cost, rate) ? `<br><small>${weeksText(r.cost, rate)}</small>` : ''}
      <div class="row-actions" style="margin-top:8px"><button class="btn sm green" type="button" data-st="approved" data-id="${r.id}">Approve</button><button class="btn sm light" type="button" data-st="available" data-id="${r.id}">Decline (refund)</button></div></div>`).join('')}
    ${rewardListHtml(rewards, rate)}
    <form id="rf" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px" class="filters"><input name="title" placeholder="New reward, e.g. Movie night" required style="flex:1 1 200px"><input name="cost" type="number" min="1" placeholder="Runs" required style="width:110px"><button class="btn" type="submit">Add</button></form>
    <p class="sub" id="rf-weeks" style="margin:6px 0 0" aria-live="polite"></p>
    <p class="sub" style="margin-top:8px">${priceHint(rate)}</p>
  </section></div>`;
	main.querySelector('#mf').addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/parent/messages', { body: { body: e.target.body.value } }); toast('Sent', 'ok'); family(); } catch (err) { toast(err.message, 'error'); } });
	main.querySelector('#rf').cost.addEventListener('input', (e) => { // say what a price means while it is typed
		const n = Number(e.target.value);
		main.querySelector('#rf-weeks').textContent = n > 0 && weeksText(n, rate) ? `${n} runs is ${weeksText(n, rate)}.` : '';
	});
	main.querySelector('#rf').addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/parent/rewards', { body: { title: e.target.title.value, cost: e.target.cost.value } }); toast('Added', 'ok'); family(); } catch (err) { toast(err.message, 'error'); } });
	main.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', async () => { await api(`/parent/rewards/${b.dataset.id}`, { body: { status: b.dataset.st } }); toast('Done', 'ok'); family(); }));
}

// ---------------- settings ----------------
export async function settings() {
	const live = begin('settings');
	// s.week = the plan week right now; me.kid and devices feed the Devices, PIN and password cards (devices.js)
	const [s, holidays, me, devices] = await live(Promise.all([api('/parent/settings'), api('/parent/holidays'), api('/me'), api('/parent/devices')]));
	main.innerHTML = `<section class="card" style="max-width:640px"><h2>Settings</h2><p class="sub">The week moves on automatically every Monday from the start date. Set an override to hold or skip a week (0 = automatic).</p>
  <form id="sf" style="display:grid;gap:12px">
    <label class="field">Kid's name (shown in the app)<input name="player_name" value="${esc(s.player_name)}"></label>
    <label class="field">Team name<input name="team_name" value="${esc(s.team_name)}"></label>
    <label class="field">Plan start date (a Monday)<input name="start_date" type="date" value="${esc(s.start_date)}"></label>
    <label class="field">Week override (currently week ${s.week})<input name="week_override" type="number" min="0" max="19" value="${esc(s.week_override)}"></label>
    <label class="field">Daily goal, minutes<input name="daily_goal_min" type="number" min="5" max="180" value="${esc(s.daily_goal_min)}"></label>
    <label class="field">Weekly rest day (no play, streak safe)<select name="rest_days">${[['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday'], ['', 'None']].map(([v, n]) => `<option value="${v}" ${String(s.rest_days ?? '5') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="field">Show your kid the answers and working (the "How" after a question, the answer to one they missed in Replay, and the worksheet review)<select name="show_solutions">${[['0', 'Hidden: I go through the method with them'], ['1', 'Shown']].map(([v, n]) => `<option value="${v}" ${String(s.show_solutions ?? '0') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div><button class="btn green" type="submit">Save</button></div>
  </form></section>
  <section class="card" style="max-width:640px;margin-top:16px"><h2>Holidays</h2><p class="sub">Your kid cannot play on a holiday, and it never breaks their partnership streak. Add a day before it happens, or the day after to protect a missed day.</p>
    <form id="hf" class="filters" style="display:flex;gap:8px;flex-wrap:wrap"><input name="day" type="date" required><input name="note" placeholder="Reason (optional)" maxlength="60" style="flex:1 1 160px"><button class="btn" type="submit">Add</button></form>
    <table style="margin-top:10px"><tbody>${holidays.map((h) => `<tr><td>${esc(h.day)}</td><td>${esc(h.note || '')}</td><td><button class="btn sm light" type="button" data-hd="${esc(h.day)}">Remove</button></td></tr>`).join('') || '<tr><td class="sub">No holidays set.</td></tr>'}</tbody></table>
  </section>${accountHtml(me.kid, devices)}`;
	wireAccount(main, me.kid, settings);
	main.querySelector('#hf').addEventListener('submit', async (e) => { e.preventDefault(); try { await api('/parent/holidays', { body: { day: e.target.day.value, note: e.target.note.value } }); toast('Holiday added', 'ok'); settings(); } catch (err) { toast(err.message, 'error'); } });
	main.querySelectorAll('[data-hd]').forEach((b) => b.addEventListener('click', async () => { await api(`/parent/holidays/${b.dataset.hd}`, { method: 'DELETE' }); toast('Removed', 'ok'); settings(); }));
	main.querySelector('#sf').addEventListener('submit', async (e) => {
		e.preventDefault();
		try { await api('/parent/settings', { body: Object.fromEntries(new FormData(e.target)) }); ctx.OV = null; toast('Saved', 'ok'); settings(); } catch (err) { toast(err.message, 'error'); }
	});
}
