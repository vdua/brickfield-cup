// Offline play on the phone: what is kept in localStorage, and syncing it with the server.
// - bc_pack: the pack from GET /api/offline/pack (missions for the next days, one Replay round, day rules)
// - bc_state: the last /api/state, so the scoreboard still shows offline
// - bc_open: innings started offline and not finished yet (retired), by mission key
// - bc_outbox: finished offline innings waiting to be sent to POST /api/offline/sync
// - bc_done: missions played offline and already synced, until a fresh pack knows about them
import { api } from '/js/common.js';

const read = (k, d) => {
	try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; }
};
const write = (k, v) => {
	try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked: offline play just won't be offered */ }
};

export const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export const istDayOf = (iso) => new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 10);
export const keyOf = (week, slot) => (slot ? `${week}/${slot}` : 'replay');
export const newId = () => {
	const b = new Uint8Array(12);
	crypto.getRandomValues(b);
	return `off_${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
};

export const store = {
	get pack() { return read('bc_pack', null); },
	set pack(v) { write('bc_pack', v); },
	get state() { return read('bc_state', null); },
	set state(v) { write('bc_state', v); },
	get open() { return read('bc_open', {}); },
	set open(v) { write('bc_open', v); },
	get outbox() { return read('bc_outbox', []); },
	set outbox(v) { write('bc_outbox', v); },
	get done() { return read('bc_done', []); },
	set done(v) { write('bc_done', v); },
};

// Innings played offline that the server hasn't got yet (finished ones; retired ones go too when online).
export const pendingCount = () => store.outbox.length + Object.keys(store.open).length;

// Every innings played offline since the pack was made: synced, waiting, or retired half-way.
export const localInnings = () => [...store.done, ...store.outbox, ...Object.values(store.open)];

let syncing = null;
// Sends everything played offline. Retired innings go too (keepOpen names the one being played right now, if any):
// the server keeps them open, so starting that mission online carries on with the same balls.
// Returns { sent, saved, practice } or null when there was nothing to send.
export function syncNow({ keepOpen = null } = {}) {
	if (syncing) return syncing;
	syncing = (async () => {
		const open = Object.entries(store.open).filter(([k]) => k !== keepOpen).map(([, v]) => v);
		const items = [...store.outbox, ...open];
		if (!items.length) return null;
		const { results } = await api('/offline/sync', { body: { innings: items.slice(0, 30) } });
		const settled = new Map(results.filter((r) => r.status !== 'error').map((r) => [r.client_id, r]));
		const sent = items.filter((x) => settled.has(x.client_id));
		store.outbox = store.outbox.filter((x) => !settled.has(x.client_id));
		store.open = Object.fromEntries(Object.entries(store.open).filter(([, v]) => !settled.has(v.client_id)));
		store.done = [...store.done, ...sent.map((x) => ({ ...x, synced: true }))].slice(-60);
		return {
			sent: sent.length,
			saved: results.filter((r) => r.status === 'saved' || r.status === 'already').length,
			practice: results.filter((r) => r.status === 'practice').length,
		};
	})().finally(() => { syncing = null; });
	return syncing;
}

// Downloads a fresh pack. Played-and-synced innings older than the pack are now part of it, so they are forgotten.
export async function refreshPack() {
	const pack = await api('/offline/pack');
	store.pack = pack;
	store.done = store.done.filter((x) => (x.ended_at || x.started_at) > pack.generated_at);
	return pack;
}
