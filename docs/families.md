# Families, parents and kids

Brickfield Cup is moving from one kid to several families (tracking issue #102). This page describes the data model
from #93; later phases add logins, a kid switcher and invites.

## Tables
- `families(id, name)`: one row per family.
- `parents(id, display_name)`: login fields come with the login phase (#95).
- `family_parents(family_id, parent_id, role)`: `owner` or `parent`. A family can have several parents, and every
  parent of a family sees every kid in it.
- `kids(id, family_id, display_name, team_name, start_date, week_override, daily_goal_min, rest_days,
  show_solutions, archived)`: a kid belongs to one family.

Personal data is limited to kids' and parents' names (and, with logins, parents' email addresses). There is no birth
date, photo or other personal detail.

## Per-kid rows
`kid_id` is on every per-kid table: `sessions`, `events` (NULL for site events such as logins), `badges`, `rewards`,
`messages`, `holidays`, `rest_cancels`, `daily_bonus`, `week_slots`, `guide_status` and `offline_innings`.
`badges`, `holidays`, `rest_cancels`, `daily_bonus`, `week_slots` and `guide_status` have `kid_id` in their primary
key, so the same badge, day or week can exist once per kid. Holidays are per kid: parents set them, and they can
differ between their own kids.

`attempts`, `worksheet_drafts` and `all_outs` hang off a session, so they follow its kid. Shared content
(`questions`, `worksheets`, `worksheet_files`) has no `kid_id`.

## Today (after #94, before #95)
- Every request has a kid: `ctx.kidId`, set in `lib/api/index.js`. Until logins exist (#95) it is always `DEFAULT_KID`
  (kid 1), so there is still one kid in practice.
- Every read and write of a per-kid table is scoped by `ctx.kidId`: lists and totals count only that kid's rows, new
  rows get that `kid_id`, and `attempts`, `worksheet_drafts` and `all_outs` are reached through the kid's `sessions`.
  A session, answer, draft, reward, message or offline innings of another kid is 404 (or `rejected` in an offline sync).
- Per-kid settings come from `kids`: `getSettings(db, kidId)` returns the same object as before (`player_name`,
  `team_name`, `start_date`, `week_override`, `daily_goal_min`, `rest_days`, `show_solutions`, as strings) plus the
  site-wide rows of `settings`. A settings save writes the kid's row; for kid 1 it also writes `settings`, only so that
  a rollback to code from before #94 still sees the current values.
- Left shared on purpose: questions, twins and worksheets (content), the login-failure throttle (logins have no kid
  yet), and the "already started / handed in" guards on editing a worksheet (any kid's sitting locks shared content).
  The parent activity list shows the kid's events plus site events (logins), which have no kid until #95.
- `kid_id` has `DEFAULT 1` only so that code deployed before the migration kept working while it was rolled out. New
  code always sets it from `ctx.kidId`; don't rely on the default.
- Tests make requests as another kid with `handleAsKid(request, env, kidId)` from `lib/api/index.js`; nothing in
  `functions/` calls it. `test/scope-by-kid.test.mjs` adds kid 2 (`test/helpers/second-kid.mjs`) and checks that kid 1's
  answers don't change, that kid 2 sees only its own data, and that another kid's ids are 404.
- `kid_id` has `DEFAULT 1` only so that code deployed before the migration keeps working between running the
  migration and merging the PR. Don't rely on it in new code.

## Rolling out the migration
`migrations/2027-01-multi-family.sql` creates the tables, inserts family 1, parent 1 and kid 1 (kid 1's settings copied
from `settings`), and tags every existing row as kid 1. It signs nobody out.
1. Run it on `brickfield-db-preview`.
2. Back up the live database (export plus a D1 Time Travel bookmark).
3. Run it on the live database: `npx wrangler d1 execute brickfield-db --remote --file=migrations/2027-01-multi-family.sql`
4. Merge the PR straight after. Until the merge, the old code can't publish a week, add a holiday or mark a guide
   taught (their conflict keys changed); playing works throughout.

Undo: `migrations/2027-01-multi-family-revert.sql`, after the code is back to the version before #93.

`test/multi-family.test.mjs` migrates an old-schema database with play in it and checks every row, the fresh schema
against the migrated one, the revert, and that API writes set `kid_id`.
