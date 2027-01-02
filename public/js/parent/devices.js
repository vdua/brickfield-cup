// Settings: devices, the kid's PIN and the parent's password (issue #95).
// A kid signs in with their PIN only on a phone or tablet a parent set up: the parent opens this page on that device
// and taps "Set up this device for <name>" (POST /api/parent/devices), which leaves a device cookie in that browser.
import { api, esc, toast, fmtWhen } from '/js/common.js';

export function accountHtml(kid, devices) {
	const name = esc(kid.display_name);
	const rows = devices.map((d) => `<div class="msg"><b>${esc(d.label || `Device ${d.id}`)}</b>${d.this_device ? ' · this device' : ''} · ${esc(d.kid_name)}
    <br><small>Set up ${fmtWhen(d.created_at)} · ${d.revoked ? 'revoked' : `last used ${fmtWhen(d.last_seen_at)}`}</small>
    ${d.revoked ? '' : `<div class="row-actions" style="margin-top:6px"><button class="btn sm light" type="button" data-revoke="${d.id}">Revoke</button></div>`}</div>`).join('');
	return `<section class="card" style="max-width:640px;margin-top:16px" id="devices"><h2>Devices</h2>
    <p class="sub">${name} signs in with their PIN only on a phone or tablet you set up. Open this page on that device, sign in, and tap the button. Revoke a device you no longer use: ${name} is signed out there at once.</p>
    <form id="devf" class="filters" style="display:flex;gap:8px;flex-wrap:wrap"><input name="label" maxlength="40" placeholder="Name this device (optional), e.g. Tablet" style="flex:1 1 200px"><button class="btn green" type="submit">Set up this device for ${name}</button></form>
    <div id="dev-done" class="focus" style="margin-top:10px" hidden><b>This device now opens ${name}'s player login.</b><br><small>Sign out here so ${name} can sign in with their PIN.</small>
      <div class="row-actions" style="margin-top:8px"><button class="btn sm green" type="button" id="dev-player">Sign out and open the player login</button></div></div>
    <div style="margin-top:10px">${rows || '<p class="sub">No devices set up yet.</p>'}</div>
  </section>
  <section class="card" style="max-width:640px;margin-top:16px"><h2>Change ${name}'s PIN</h2><p class="sub">4 to 6 digits. ${name} uses it on every device you set up.</p>
    <form id="pinf" class="filters" style="display:flex;gap:8px;flex-wrap:wrap"><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" minlength="4" maxlength="6" autocomplete="off" placeholder="New PIN" required style="flex:1 1 140px"><button class="btn" type="submit">Save PIN</button></form>
  </section>
  <section class="card" style="max-width:640px;margin-top:16px"><h2>Change your password</h2>
    <form id="pwf" style="display:grid;gap:12px">
      <label class="field">Current password<input name="current" type="password" autocomplete="current-password" required></label>
      <label class="field">New password (at least 10 characters)<input name="new" type="password" autocomplete="new-password" minlength="10" required></label>
      <label class="field">New password again<input name="again" type="password" autocomplete="new-password" minlength="10" required></label>
      <div><button class="btn" type="submit">Change password</button></div>
    </form>
  </section>`;
}

// wires the cards rendered by accountHtml; reload() redraws the settings page
export function wireAccount(root, kid, reload) {
	const safely = (fn) => async (e) => {
		e.preventDefault?.();
		try { await fn(e); } catch (err) { toast(err.message, 'error'); }
	};
	root.querySelector('#devf').addEventListener('submit', safely(async (e) => {
		await api('/parent/devices', { body: { kid_id: kid.id, label: e.target.label.value } });
		toast('Device set up', 'ok');
		root.querySelector('#dev-done').hidden = false;
		e.target.hidden = true;
	}));
	root.querySelector('#dev-player').addEventListener('click', safely(async () => {
		await api('/logout', { body: {} }).catch(() => {});
		window.location.href = '/';
	}));
	root.querySelectorAll('[data-revoke]').forEach((b) => b.addEventListener('click', safely(async () => {
		await api(`/parent/devices/${b.dataset.revoke}`, { method: 'DELETE' });
		toast('Revoked', 'ok');
		reload();
	})));
	root.querySelector('#pinf').addEventListener('submit', safely(async (e) => {
		await api(`/parent/kids/${kid.id}/pin`, { body: { pin: e.target.pin.value } });
		e.target.reset();
		toast('PIN saved', 'ok');
	}));
	root.querySelector('#pwf').addEventListener('submit', safely(async (e) => {
		const f = e.target;
		if (f.new.value !== f.again.value) throw new Error('The two new passwords are not the same.');
		await api('/parent/password', { body: { current: f.current.value, new: f.new.value } });
		f.reset();
		toast('Password changed', 'ok');
	}));
}
