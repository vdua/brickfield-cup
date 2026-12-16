// Splits the kid's missions (missions in /api/state) into the three groups the home screen shows.
// Pure (no DOM, no imports) so the test suite can check it in Node.
//   today:   missions dated today that are not catch-ups (open, done, no questions yet, rest day)
//   catchUp: earlier missions he hasn't finished and can still play (status missed)
//   coming:  missions dated after today (locked until their day)
//   next:    the first coming mission he will be able to play, for "nothing today" text
export function groupMissions(missions, today) {
	const list = missions || [];
	const todays = list.filter((m) => m.day === today && m.status !== 'missed');
	const catchUp = list.filter((m) => m.status === 'missed');
	const coming = list.filter((m) => m.day > today);
	const next = coming.find((m) => m.status === 'locked') || null;
	return {
		today: todays, catchUp, coming, next,
	};
}
