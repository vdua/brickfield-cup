// Coach Stumpy's bubble on the kid home. Dad's newest message takes the bubble, with reaction buttons, until he has
// reacted to it (or read it more than a day ago). After that the bubble goes back to Coach Stumpy's tip and the message
// folds into one line under it, with his reaction, that he can open to read again.
import { esc, fmtWhen } from '/js/common.js';

export const REACTIONS = ['Thanks!', 'High five', "Let's go!"];
const DAY = 864e5;

// true while the message should still fill the bubble
export const messageIsNew = (msg, now = Date.now()) => !!msg && !msg.reaction && (!msg.seen_at || now - Date.parse(msg.seen_at) < DAY);

export function coachBubbleHtml(msg, tip, now = Date.now()) {
	if (messageIsNew(msg, now)) {
		return `<div class="from">Message from your parent · ${fmtWhen(msg.created_at)}</div><div>${esc(msg.body)}</div>
          <div class="reacts">${REACTIONS.map((r) => `<button type="button" data-react="${esc(r)}">${esc(r)}</button>`).join('')}</div>`;
	}
	const tipHtml = `<div class="from">Coach Stumpy's tip</div><div>${esc(tip)}</div>`;
	if (!msg) return tipHtml;
	const said = msg.reaction ? ` · you said “${esc(msg.reaction)}”` : '';
	return `${tipHtml}<details class="dad-msg"><summary>Your parent's message, ${fmtWhen(msg.created_at)}${said}</summary><div>${esc(msg.body)}</div></details>`;
}
