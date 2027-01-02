// The reward shop's list. On a computer a table (reward, cost, status, remove); on a phone (CSS decides, 760px and
// below) a card per reward: the name in bold with its status on the right, then "150 runs · about 3 weeks" in small
// grey text with a small Remove button at the right edge, so nothing is squeezed into a narrow column.
import { esc, fmtWhen } from '/js/common.js';
import { weeksText } from './reward-weeks.js';

const statusPill = (r) => (r.status === 'approved' ? `<span class="pill good">Given ${fmtWhen(r.approved_at)}</span>` : '<span class="pill">In shop</span>');
const removeBtn = (r, extra = '') => (r.status === 'available' ? `<button class="btn sm light${extra}" type="button" data-st="archived" data-id="${r.id}" aria-label="Remove ${esc(r.title)}">Remove</button>` : '');

// "about 3 weeks (1 perfect week)" without "at their usual pace", which the card has no room for
export const weeksShort = (cost, rate) => weeksText(cost, rate).replace(' at their usual pace', '');

export function rewardListHtml(rewards, rate) {
	const shelf = rewards.filter((r) => r.status !== 'requested');
	if (!shelf.length) return '<p class="sub">No rewards yet. Add one below.</p>';
	const table = `<table class="reward-table"><thead><tr><th>Reward</th><th class="num">Cost</th><th>Status</th><th></th></tr></thead><tbody>
    ${shelf.map((r) => `<tr><td>${esc(r.title)}${r.status === 'available' && weeksText(r.cost, rate) ? `<br><small class="sub">${weeksText(r.cost, rate)}</small>` : ''}</td><td class="num">${r.cost}</td><td>${statusPill(r)}</td>
      <td>${removeBtn(r)}</td></tr>`).join('')}</tbody></table>`;
	const cards = `<ul class="reward-cards">${shelf.map((r) => {
		const weeks = r.status === 'available' ? weeksShort(r.cost, rate) : '';
		return `<li class="rw"><div class="rw-top"><b>${esc(r.title)}</b>${statusPill(r)}</div>
      <div class="rw-sub"><span>${r.cost} runs${weeks ? ` · ${weeks}` : ''}</span>${removeBtn(r, ' rw-rm')}</div></li>`;
	}).join('')}</ul>`;
	return table + cards;
}
