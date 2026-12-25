# Scoring, regularity bonus and rest days

## Runs per answer
A correct answer earns runs by difficulty: easy 2, medium 4, hard 6 (`RUNS_FOR` in `lib/content.js`). A worksheet can carry its own difficulty-to-runs table (`worksheets.runs_table`, e.g. `{"1":1,"3":3}`), which replaces these numbers for that worksheet's hand-in and its week potential; a missing key falls back to the global value. See [worksheets.md](worksheets.md). A wrong or skipped answer earns 0 and is a **wicket**. A session's runs are the sum of its answers. Total runs grow the stadium; total minus pending/approved reward costs is the wallet. Badges give recognition, not runs. A worksheet is handed in once and its runs are paid at hand-in, never per answer.

## What the kid sees
- **Header:** `Score runs/wickets` and `Byes`. Score is total runs minus the regularity bonus (`totals.runs - totals.bonus`), so all out penalties are in it and it can go negative, wickets are the ones fallen in the current partnership (`regularity.wickets`, 0 to 9; the 10th is an all out and the counter starts again, see below). Byes are the regularity bonus (`totals.bonus`). Replay and late sessions pay 0 runs and add no wickets (a Replay session stores 0 wickets however many it gets wrong), so they are not in either number. The streak and today's bye sit as a sub line under Score.
- **Stadium** progress still uses total runs (score plus byes).
- **Reward shop** shows Runs to spend (`totals.wallet`) and Spent so far (`totals.spent`, pending plus approved).
- **Slot tiles** (`plan`/`missions` from `/api/state`, and the Worksheets list) show `runs/wickets` of the finished session (`runs`, `wickets`), e.g. `20/25` on a 50-question Match: runs follow the worksheet's runs table, wickets are wrong plus skipped and are not capped at 10.

## Regularity bonus (`lib/api/streak.js`)
- A **working day** is a day that is not a rest day, not a holiday, and has a playable mission scheduled on it (a published slot whose questions or worksheet exist). Days with nothing published, or only slots with no questions yet, are not working days.
- **Replay never counts**: it is revision (a re-try of questions he already missed), so it pays **0 runs** and does not extend the streak, pay the bonus or add wickets, and it can be played any day he has mistakes.
- Paid once per working day, on the first finished mission session of the day: day 1 of a streak 1 run, day 2 2 runs ... capped at **6** runs a day.
- Stored in `daily_bonus` (one row per day), so changing the rules later never rewrites past totals. Totals add it to session runs (`totals.bonus`).
- A missed **working** day resets the streak to 0. Rest days, holidays and days with nothing playable scheduled are skipped: they never break it. A catch-up played on a day that is not a working day does not count for the streak either.
- The streak is replayed from finished sessions, so adding a holiday for a past day, or publishing a week later, changes it from then on. A bonus already paid is not clawed back or topped up.
- The streak badges (3, 7, 14 days) use this streak.

## All out (10 wickets)
- Wickets (wrong or skipped answers, paper worksheets included) accumulate across counted sessions. Every 10 is an **all out** and costs **10 runs** (`ALL_OUT_PENALTY` in `lib/api/streak.js`). The counter keeps the remainder: 25 wickets is two all outs and 5 left. Wickets are never capped per session. The streak is **not** affected.
- Stored in `all_outs` (one row per session: `outs`, `runs`), written when the session finishes: the outs after it minus the outs before it, so changing holidays later never rewrites it, and sessions finished before this table existed are never charged. `totals.runs` subtracts the penalty (so stadium progress and the wallet both drop, and either can go negative); `totals` also carries `outs` and `penalty`. Spending on rewards lowers the wallet but not `totals.runs`.
- Replay and late hand-ins add no wickets, so they never cause an all out. The finish and hand-in responses carry `allOut: { outs, runs }`, shown on the innings-over and review screens.
- Not in the week maximum: that stays "every answer right".

## Rest days and holidays
- Weekly rest day: setting `rest_days` (comma list of weekdays, 0 = Sunday ... 5 = Friday; default `5`; empty = none), edited in Parent > Settings.
- Holidays: table `holidays`, managed in Parent > Settings (`GET/POST /api/parent/holidays`, `DELETE /api/parent/holidays/:day`).
- Cancelling a rest day: on a weekly rest day (not a holiday), Parent > Overview > Due today offers **Cancel rest day**; once cancelled it offers **Bring back the rest day**. The option only exists on that day: `GET /api/parent/rest-today` returns `{ day, restDay, cancelled }`, `POST /api/parent/rest-today/cancel` cancels today and `DELETE` restores it (both 409 when today is not a weekly rest day). Cancelled days are kept in `rest_cancels` (`lib/api/rest.js`), and `restReason` treats them as normal days everywhere: today's missions open, the kid can start sessions, and the day counts as a working day for the streak if a playable mission is scheduled on it (with nothing scheduled, it is still skipped). `dueToday.rest` in `GET /api/parent/overview/today` carries the same view.
- On a rest day or holiday the kid cannot start a session or submit a paper worksheet (HTTP 403 with the reason). `/api/state` returns `regularity: { nextBonus, wicketsLeft, rest }`; the home screen shows a rest-day panel.

## This week's maximum (`lib/api/potential.js`)
`weekMax` (in `GET /api/parent/overview`, or alone at `GET /api/parent/overview/week-max`) is for the current week: per part (Toss, Nets, Spin puzzle, Super over, and the Match worksheet if uploaded) the most runs it can give if every answer is right, shown as 0 to that maximum. Practice and puzzle questions are drawn at random, so the maximum assumes the hardest ones are drawn. Slots on a rest day or holiday are left out; missed missions stay in, because a catch-up session earns runs like any other (it only counts as a failed mission and cost him the streak day). `earned` is the runs from finished sessions this week.
The regularity bonus is `{ banked, max }`: what the days already played paid, up to what he can still bank by playing every remaining working day, continuing the streak he is on now (1, 2, ... capped at 6). Replay is not counted. A week with no questions loaded shows a message instead of a total.

## Existing databases
Run `migrations/2026-12-rest-cancels.sql` the same way (creates `rest_cancels`; additive, safe to repeat). Code deployed before it runs keeps working; only the Cancel rest day button reports that the update is missing. Run `migrations/2026-12-all-outs.sql` the same way (creates `all_outs`; additive, safe to repeat) before deploying the all out penalty. Run `migrations/2026-11-weekly-format.sql` against the live D1 **before** deploying this code (it is additive and safe to repeat; the new code reads `holidays`). It creates `holidays` and `daily_bonus`, adds the `rest_days` setting, and applies the week 1 question changes without duplicating anything:

```
npx wrangler d1 execute brickfield-db --remote --file=migrations/2026-11-weekly-format.sql
```
`seed.sql` is idempotent (it skips questions already in the bank), so re-running it is safe.
