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

## Today (after #93, before #94)
- There is one kid. Every write sets `kid_id` from `DEFAULT_KID` in `lib/api/family.js`.
- Reads are not yet filtered by kid, and per-kid settings are still read from `settings`. A settings save writes both
  `settings` and the kid's row, so `kids` stays in step. #94 moves reads to `kids` and filters every query by kid.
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
