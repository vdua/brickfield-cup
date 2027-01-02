# Offline play with sync

The kid app keeps working with no internet. While online it downloads a pack of the coming missions; offline it plays them on the phone and marks each ball there; back online it sends the innings to the server, which checks them again and adds them to the score. Issue #74.

## What works offline
- **Nets, Spin puzzle, Toss and Super over:** today's missions, catch-ups from earlier days, and missions of the next 7 days (locked until their day, as online).
- **Replay:** one round from the mistakes known when the pack was downloaded, up to 2 rounds a day.
- **Not offline:** the Saturday Match and other worksheets, badges, byes, the reward shop, Dad's messages, and the parent dashboard. Badges, byes and the regularity bonus are worked out by the server when the innings syncs.

## How it works
| Piece | What it does |
| --- | --- |
| `GET /api/offline/pack` (`lib/api/offline-pack.js`) | The kid it is for (`kid_id`; each innings played from it carries it, and sync rejects an innings from another kid's pack). Missions for today, catch-ups and the next 7 days, each with its questions already picked; one Replay round; for each day whether it's a rest day and how many missions it allows; when a missed Toss or Super over lapses; how many missions were already started today online. Questions carry the answer and runs (the parent agreed to answers being kept on the phone); the worked method only when the parent's "show solutions" switch is on. |
| `public/js/kid/offline-store.js` | localStorage: `bc_pack`, `bc_state` (last scoreboard), `bc_open` (retired innings), `bc_outbox` (finished innings waiting), `bc_done` (synced, until a fresh pack). `syncNow()` and `refreshPack()`. |
| `public/js/kid/offline-play.js` | The same rules as the server for today's date (rest days, the day's mission limit, catch-ups, lapses, Replay rounds), and local start / answer / mistake tag / finish with the same response shapes as the API. `play.js` goes through `startInnings`, `sendAnswer`, `tagMistake`, `finishInnings`: online they call the API as before; if starting fails for lack of a connection and the mission is in the pack, it plays offline. |
| `public/js/kid/offline-check.js` | Answer marking, a copy of `lib/api/answers.js` `isCorrect`. `test/offline.test.mjs` checks both agree on every question in the bank. |
| `public/js/kid/offline-home.js` | Home screen when offline: "You're offline", today's missions, catch-ups, coming up, Replay, and how many innings wait to sync. |
| `POST /api/offline/sync` (`lib/api/offline-sync.js`) | Takes up to 30 innings `{ client_id, kind, week, slot, question_ids, started_at, ended_at, away_s, away_count, answers: [{ question_id, given, time_ms, at, mistake }] }`, oldest first. |

## The server has the final say
- Every answer is marked again on the server, and runs come from the server's table.
- Mission rules are checked for the IST day the innings **was played** (`lib/api/offline-rules.js`), and it is settled with its real times, so runs, wickets, streak, byes and badges land on that day and a mission played on its day is on time, not late.
- Each innings has a client id stored in `offline_innings`; sending it again (a retry, a lost reply) returns `already` and never counts twice.
- An innings that no longer fits (the mission was already played online or on another device, a rest day, over that day's limit, a lapsed check, times from the future or more than 30 days old) is kept as practice: `extra = 1`, no runs, no wickets, no bonus or badges. His answers are never lost, and misses still go to Replay.
- A retired offline innings syncs as an open session, so starting that mission online carries on with the balls not yet played.
- Sessions played offline have `source = 'offline'`; the parent's activity list shows "offline" on them.

Results per innings: `saved` (counted as a mission or Replay), `practice` (kept, counts for nothing, with `reason`), `already` (sent before), `rejected` (not an innings: bad id or kind).

## Rollout
1. Run `migrations/2026-12-offline-sync.sql` on the live database. Until it runs, sync answers 503 with a message naming the file, and the phone keeps its innings to try again.
2. Deploy. The first online visit to the kid home downloads the pack; from then on the app works offline.

## Limits
- If the connection drops in the middle of an innings started online, that innings still needs the connection (its balls are marked by the server). Retire and start it again later, or finish it when back online.
- Answers are in the phone's storage, readable by anyone who looks there.
- The phone's date decides rest days and the day's limit offline; the server re-checks on sync.
