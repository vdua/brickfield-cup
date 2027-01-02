# Session kinds, weekly missions and how they map to the plan

The plan itself is in [sasmo-plan.md](sasmo-plan.md). Vocabulary: one question = a **ball**, one session = an **innings**, one week of the plan = a **match**.

## Question kinds
`questions.kind` (see `schema.sql`, `lib/api/pick.js`). Questions carry `week` (0 = any week), `topic`, `difficulty` (1 easy, 2 medium, 3 hard), `answer`, optional `options` (multiple choice, answer = 0-based index) and `method` (one-line worked solution, shown to the kid only when the parent's solutions switch is on).

Weekly format (30 questions a week, from `weekly-content`): 6 `before` + 12 `practice` + 6 `puzzle` + 6 `after`. `practice` is free-text only; `before`, `after` and `puzzle` mix multiple choice and free-text about half and half.

| Kind | Role in the plan | What the app serves |
| --- | --- | --- |
| `before` | Toss: Saturday check before the topic is taught | All `before` questions for the week (6) |
| `practice` | Nets: Mon, Tue, Wed practice (4 questions per session) | 4 random from the week, preferring ones he hasn't got right; a short week tops up from earlier weeks and week 0, weakest topics first (lowest accuracy over 3+ answers, as in "Focus next") |
| `puzzle` | Thursday scored puzzle day (6 questions) | 6: this week's first, then week-0 puzzles; preferring ones he hasn't got right |
| `after` | Sunday check after teaching; gain vs `before` earns an improvement badge | All `after` questions for the week (6) |
| `revision` | "Replay": re-serves up to 5 questions he got wrong and hasn't since got right, plus up to 2 he got right at least 7 days ago (spaced review). Not a stored kind | Wrong-then-unfixed attempts, up to 5, then questions whose latest answer was right and is 7+ days old, fewest right answers first, up to 2 |
| `diagnostic` | The original 20-question baseline. Still startable through the API but no longer a mission | All `diagnostic` questions, in id order |
| `mock` | Full mock (weeks 6, 12, 16, 19; past papers 17-18) | All `mock` questions for the week; with none, 20 random from the other kinds |
| `worksheet` | Saturday Match (paper or on-screen worksheet) | Questions attached to a worksheet, see [worksheets.md](worksheets.md) |
| `twin` | A twin of one question (`twin_of` = its id): same method and level, new numbers and context | Never served on its own. Replay serves it in place of the question he got wrong (see Twins below) |

## Weekly missions (slots)
Code: `lib/api/slots.js` (plan, statuses, rules), `lib/api/kid-state.js` (what the kid sees). The parent publishes a week once (dashboard, **Week plan** tab, or `POST /api/parent/plan/:week/publish` with optional `{ days: { slot: "YYYY-MM-DD" } }`), which creates the standard 7 missions below. Until a week is published the kid can play none of it. Weeks start on Monday; default days:

| Slot | Kind | Default day |
| --- | --- | --- |
| Nets 1 / 2 / 3 | `practice` | Mon / Tue / Wed |
| Spin puzzle | `puzzle` | Thursday |
| Toss | `before` | Saturday |
| Match | `worksheet` (the week's worksheet, on screen or by paper submit) | Saturday |
| Super over | `after` | Sunday |

A mission belongs to a plan week (its questions come from that week) but its date is the parent's to set, so it can be moved into a later week for a holiday, sickness or exams. It keeps its week's questions and is not `late`, because lateness is measured against its current date.
- **Nets and Spin puzzle** are repeatable: `POST /api/parent/plan/:week/add { kind: "nets"|"puzzle", day }` adds one (`nets4`, `puzzle2`, ...). The kid sees them labelled by date.
- **Toss, Match and Super over** are one per week, labelled by week ("Toss · Week 2"), because each week has its own questions or worksheet. Two Tosses in one calendar week means two plan weeks' Tosses. The Toss may not be dated after the same week's Super over.
- Any unfinished mission can be dropped with `DELETE /api/parent/plan/:week/:slot` (finished ones stay in his record: 409). Re-publishing a published week only changes the dates it is sent.
- `GET /api/parent/plan/0` returns the current week's plan (0 = current, reads only); every plan response also carries `weeks: [{week, topic}]` for the week picker, so the tab needs no other request.
- The Week plan tab also lists "Other weeks' missions" (`others` in `GET /api/parent/plan/:week`, from `otherWeekSlots()`): missions of other plan weeks dated inside this week's 7 days (e.g. last week's Match moved here) plus everything unfinished and dated before today, so the parent can reschedule or remove them. A finished mission is final: starting it again returns 409. **Retire does not finish a mission**: the kid app just leaves the innings (no `finish` call), so the mission stays open. Starting it again **resumes the same innings** (`lib/api/resume.js`): the balls already answered are marked and final (re-answering returns 409), only the unanswered balls are served, and the finished innings covers every ball. Runs are banked only at `POST /api/session/:id/finish`, which is what marks a mission done. `started_at` stays the real start (a second device sees the same one). Each resume logs a `session_resume` event whose detail is the seconds already played (the answered balls' `time_ms`), and `finish` sets `duration_s` to those seconds plus the time since the last resume (`playedSeconds` in `lib/api/finish.js`), so time away between retiring and resuming is not playing time. The parent's activity list counts minutes the same way and notes "carried on after retiring".
- **Calendar tab** (`GET /api/parent/calendar?from=YYYY-MM-DD&days=28`, `lib/api/calendar.js`, `public/js/parent/calendar.js`): a Monday-to-Sunday grid of every mission of every plan week by date, with off days (rest day, holiday, no mission) greyed and labelled, and what is owed above it. Read-only; each mission links to its Week plan.
- Slot names: `nets<n>`, `puzzle` / `puzzle<n>`, `toss`, `match`, `over` (`slotInfo` in `slots.js` derives the kind from the name).

Replay (`revision`) is an optional extra, not a slot, and can be played any day, but only while he has unfixed mistakes or a right answer due for review. With none, `POST /api/session/start` returns 404 and the home button is disabled (`replay.due` in `/api/state`).

Replay is capped at **2 rounds a day** (IST), in `lib/api/replay-cap.js`. A round counts once he has answered at least one ball in it, finished or not; a round opened and left with no answer does not count. Starting Replay again the same day resumes today's unfinished round (only its unanswered balls come back) instead of opening a new one. Past the cap, `POST /api/session/start` returns 403 with a friendly message, `/api/state` has `replay.left = 0`, the home button is disabled, and the finish response's `replayLeft: 0` hides "Bat again".

**Solutions switch** (`settings.show_solutions`, parent Settings tab): `0` or no row (the default) means the kid never sees a worked method or the answer to a question he missed, anywhere: after an answer in any innings, in Replay, and in the worksheet and extra-practice reviews. A right answer still echoes the answer. `1` shows the method after every answer, the "Show answer and working" button after a miss in Replay, and answers and methods in the worksheet review. The parent dashboard always shows both.

Rules, all enforced in `POST /api/session/start` (the client only sends `slot` and `week`; the server decides the kind and today from its own clock, so changing the device date does nothing):
- Slot statuses: `locked` (day is ahead, never playable), `open` (today), `missed` (past and not done, still playable), `lapsed` (a missed Toss or Super over whose time has passed, not playable), `done`, `skip` (the day is a rest day or holiday, not a failure), `na` (no questions or worksheet yet), `unpublished`.
- A missed slot can be caught up on a later day. The mission then counts as **failed** (`late: true`). The missed day also broke the streak (the regularity bonus), as before. Nothing else is lost. **Toss and Super over lapse** (`lib/api/lapse.js`): a missed Toss lapses on the day of its week's Super over (or the day after its own date when there is none), and a missed Super over can be caught up for 3 days after its date. A lapsed check can't be played, isn't shown to the kid and isn't owed; it still spoils Full Match. Moving it to a later date reopens it.
- Daily allowance: he can start as many missions today as the parent scheduled on today's date (at least 1; the Saturday Match worksheet is exempt). A catch-up uses up one of today's allowance. Put two missions on one date and he can play both that day; a restart of an unfinished try doesn't count twice.
- Badge **Full Match**: every slot of a week that could be played was finished on its own day (skipped and no-content slots do not count against him).
- The kid's home shows every mission of any plan week dated in the next 7 days (locked until its day) plus every earlier one he hasn't finished (`missions` in `/api/state`, built by `upcoming()`). Nothing disappears when the calendar week rolls over. The home screen (`public/js/kid/home.js`, grouped by `public/js/kid/mission-groups.js` using `today` from `/api/state`) shows today's missions first in a large **Today** tile, then missed ones folded under **Catch up (N)**, then the rest under **Coming up**.

## Content coverage (data/questions.json, 126 questions)
- **Week 1 (no fixed topic, so Sunday's result picks week 2's topic):** 6 `before` + 6 `after` (copies of diagnostic questions, paired by topic, half multiple choice), 12 free-text `practice` (8 more diagnostic copies plus 4 number-sense), and the 10 any-week puzzles (5 multiple choice) cover 6 puzzles per session. The 20 original `diagnostic` rows are kept.
- 4 spare number-sense `practice` questions are week 0 (any week); they fill in when a week's pool runs short.
- Weeks 2-5 still have the older format: `practice` 6-7 per week and 5 `before` / 5 `after`. Weeks 6-19 have nothing yet; the `weekly-content` skill generates them.
- Multiple-choice questions today: 2 diagnostic, 3 before, 3 after, 5 puzzles.

## Twins (Replay)
Code: `lib/api/twins.js`. A question and its twins form a family. Replay serves one question per family that has an unfixed mistake: a version other than the one he last got wrong, preferring one he has never seen, then one whose answer he was never shown (never answered right, never seen in Replay), then the one he saw longest ago. The family's mistake is fixed only by a right answer on a version other than the one he last got wrong, so recalling the answer that Replay showed him no longer counts. A question with no twin works as before: Replay serves it again and getting it right fixes it. Adding a twin to a question he once missed and then got right on the same question brings that family back into Replay once.

Adding twins: in `data/questions.json` as `{"w": 2, "k": "twin", "q": ..., "a": ..., "m": ..., "of": "<the original's exact prompt>"}` (same week; add `"ofk": "practice"` when the prompt is also used by a diagnostic copy), then `npm run seed:build`; or live through `POST /api/parent/questions/twins { twins: [{ of: <id or prompt>, q, a, o?, m, d?, t?, w?, ofk? }] }`, which fills week, topic and difficulty from the original, skips repeats and links a twin row that the plain import left unlinked. Existing D1: run `migrations/2026-12-twin-questions.sql` first. 11 starter twins cover the questions he has missed so far (weeks 0-2).
