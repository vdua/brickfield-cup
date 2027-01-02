// Reward prices in time (issue #63): how long a reward takes at his usual rate, and a price range to aim for.
// rate = GET /api/parent/rewards/rate: { typicalWeek, maxWeek, weeks } (maxWeek is null when this week has no questions).

const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// "about 3 weeks" at the usual rate, "about 7 months" for long ones, with the perfect-week figure beside it
export function weeksText(cost, rate) {
	if (!rate?.typicalWeek) return '';
	const w = cost / rate.typicalWeek;
	let usual;
	if (w < 1) usual = 'under a week';
	else if (w > 10) usual = `about ${plural(Math.round(w / 4.35), 'month')}`;
	else usual = `about ${plural(Math.round(w), 'week')}`;
	const best = rate.maxWeek ? Math.max(1, Math.round(cost / rate.maxWeek)) : null;
	return best ? `${usual} at their usual pace (${plural(best, 'perfect week')})` : `${usual} at their usual pace`;
}

// the line under the reward shop, in place of the old fixed "15–25 runs a session" guide
export function priceHint(rate) {
	if (!rate?.typicalWeek) return 'Once your kid has played for a week or two, this shows what a usual week earns, to help you set prices.';
	const t = rate.typicalWeek;
	const best = rate.maxWeek ? ` A perfect week this week is up to ${rate.maxWeek} runs.` : '';
	return `Over the last ${rate.weeks} weeks they earned about ${t} runs a week.${best} A small treat for one good week: about ${round5(t)} runs. A bigger prize for a month of steady play: about ${round5(t * 4)} runs.`;
}
