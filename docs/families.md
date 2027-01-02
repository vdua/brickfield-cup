# Families, parents and kids

Brickfield Cup is moving from one kid to several families (tracking issue #102). This page describes the data model
from #93, the per-kid scoping from #94 and the logins from #95; later phases add a kid switcher and invites.

## Tables
- `families(id, name)`: one row per family.
- `parents(id, display_name, email, password_hash)`: email is stored lower-cased and is unique (see Logins).
- `family_parents(family_id, parent_id, role)`: `owner` or `parent`. A family can have several parents, and every
  parent of a family sees every kid in it.
- `kids(id, family_id, display_name, team_name, start_date, week_override, daily_goal_min, rest_days,
  show_solutions, archived, pin_hash)`: a kid belongs to one family.
- `devices(id, kid_id, token_hash, label, created_by, created_at, last_seen_at, revoked_at)` and
  `login_failures(key, created_at)`: see Logins.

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

## Scoping by kid (#94)
- Every request has a kid: `ctx.kidId`, set in `lib/api/index.js` from the signed-in session (see Logins). No request
  picks its kid.
- Every read and write of a per-kid table is scoped by `ctx.kidId`: lists and totals count only that kid's rows, new
  rows get that `kid_id`, and `attempts`, `worksheet_drafts` and `all_outs` are reached through the kid's `sessions`.
  A session, answer, draft, reward, message or offline innings of another kid is 404 (or `rejected` in an offline sync).
- Per-kid settings come from `kids`: `getSettings(db, kidId)` returns the same object as before (`player_name`,
  `team_name`, `start_date`, `week_override`, `daily_goal_min`, `rest_days`, `show_solutions`, as strings) plus the
  site-wide rows of `settings`. A settings save writes the kid's row; for kid 1 it also writes `settings`, only so that
  a rollback to code from before #94 still sees the current values.
- Left shared on purpose: questions, twins and worksheets (content), and the "already started / handed in" guards on
  editing a worksheet (any kid's sitting locks shared content). The parent activity list shows only the kid's events;
  since #95 logins carry the kid they opened on (a parent's login: the kid the dashboard opened on).
- `kid_id` has `DEFAULT 1` only so that code deployed before the migration kept working while it was rolled out. New
  code always sets it from `ctx.kidId`; don't rely on the default.
- Tests sign in through `test/helpers/login.mjs`. `handleAsKid(request, env, kidId)` from `lib/api/index.js` scopes a
  signed-in test request to another kid of the family (there is no kid switcher until #97); nothing in `functions/`
  calls it. `test/scope-by-kid.test.mjs` adds kid 2 (`test/helpers/second-kid.mjs`) and checks that kid 1's answers
  don't change, that kid 2 sees only its own data, and that another kid's ids are 404.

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

## Logins (#95)
The shared `KID_PIN` / `PARENT_PIN` secrets no longer sign anyone in. Personal data stays limited to names and parents'
email addresses.

**Accounts.** A parent signs in with email and password (`POST /api/login { role: 'parent', email, password }`); the
email is compared lower-cased. Passwords and kid PINs are hashed with PBKDF2-SHA256 through `crypto.subtle`
(`lib/api/passwords.js`): a random 16-byte salt and 100,000 rounds (the Workers maximum), stored as
`pbkdf2$<rounds>$<salt>$<hash>`. `env.PBKDF2_ITERATIONS` lowers the rounds for tests and local dev. One check at
100,000 rounds costs about 13 ms of CPU (measured in Node), over the Workers free plan's 10 ms per request; if sign-ins
fail with a resource-limit error (1102), set `PBKDF2_ITERATIONS` (e.g. 50000) in the Pages settings: new hashes use it,
and every stored hash keeps verifying with its own count. Passwords are at
least 10 characters; a kid PIN is 4 to 6 digits (the switch-over keeps today's PIN as it is, up to 8 digits).

**Kid devices.** A kid signs in with their own PIN only on a device a parent has set up. The parent signs in on the
kid's phone or tablet and taps *Set up this device for (name)* (`POST /api/parent/devices { kid_id, label? }`, kid in the
parent's family): the server makes a random 32-byte token, stores only its SHA-256 in `devices`, and sets
`bc_dev=<device id>.<token>` (HttpOnly, SameSite=Lax, 400 days) in that browser. A device this browser had in the family
is revoked (replaced). `POST /api/login { role: 'kid', pin }` needs a valid, unrevoked `bc_dev` and checks the PIN against
that device's kid only; without one it is 403 *This device is not set up yet...*. `GET /api/device` (public) answers
`{ set_up, kid: { display_name } | null }` for the login page. `GET /api/parent/devices` lists the family's devices and
`DELETE /api/parent/devices/:id` revokes one. Also `POST /api/parent/kids/:id/pin { pin }` and
`POST /api/parent/password { current, new }` (a wrong current password is 403, so the app doesn't sign the parent out).

**Session.** `bc_sess` is `v2.<role>.<parentId>.<kidId>.<deviceId>.<exp>.<HMAC>` signed with `SESSION_SECRET`
(`lib/api/auth.js`): a parent session (14 days) carries the parent and the active kid (the family's first kid for now,
#97 adds switching); a kid session (60 days) carries the kid and the device it signed in on. On every request
`lib/api/session.js` checks that the parent is still in the active kid's family and the kid isn't archived, or, for a
kid, that the kid isn't archived and the request carries that same device cookie, not revoked. Anything else is 401
*Please log in*, which the app turns into a trip to the login page; so are old shared-PIN cookies (`role.exp.sig`).
`GET /api/me` returns `{ role, parent: { id, display_name, email } | null, kid: { id, display_name }, kids }` (`kids`, the
family's kids, for a parent only).

**Throttling.** Each wrong password or PIN adds a row to `login_failures` (`lib/api/throttle.js`); 8 in 15 minutes for
one key and that key gets 429. Keys: `parent:<id>`, `device:<id>`, `setup`, and for an email with no account
`email:<first 16 hex of SHA-256 of the email>` (the email itself is never stored). One account's or device's failures
never block another. Rows older than a day are cleared as new ones come in. A wrong kid PIN also writes a `login_fail`
event for that kid, so it shows in the parent's activity list; no event ever holds an email.

**Offline play.** The offline pack carries `kid_id`; the phone stores it on every innings it plays from that pack, and
`POST /api/offline/sync` rejects (`reason: 'another kid'`) an innings whose `kid_id` isn't the session's kid. An innings
stored before packs had a kid (no `kid_id`) counts as the session's kid.

**Switch-over for the current family.** The migration leaves parent 1 and kid 1 with no email, password or PIN.
`POST /api/setup { parent_pin, email, password, display_name? }` (`lib/api/setup.js`) works only while parent 1 has no
password, `env.PARENT_PIN` is set and `parent_pin` matches it (constant-time); failures are throttled under `setup`.
It sets parent 1's email and password, sets kid 1's PIN from `env.KID_PIN` when set, and signs the parent in. After that
it is 410 and `GET /api/setup` answers `{ needed: false }`. The parent sign-in page shows the setup form while it is
needed. Then the parent sets up the kid's device once and the kid signs in with the same PIN as before. The steps for
the owner are in the README (*Switching over from the shared PINs*).

**Rolling out.** `migrations/2027-01-logins.sql` is additive (new columns, tables and indexes) plus tagging the old
no-kid login events as kid 1's; the code deployed before it keeps working after it runs. Run it on
`brickfield-db-preview`, back up the live database, run it there, then merge:
`npx wrangler d1 execute brickfield-db --remote --file=migrations/2027-01-logins.sql`. Undo:
`migrations/2027-01-logins-revert.sql`, after the code is back to the version before #95 (put the PIN secrets back first).

Tests: `test/logins.test.mjs` (two families: each sees only its own kids; device and PIN rules; per-account and
per-device throttling; revoking a device or removing a parent signs them out; old cookies; offline sync; no hashes in
any response), `test/logins-setup.test.mjs` (the switch-over) and `test/logins-migration.test.mjs` (the migration, the
old code after it, the revert). `test/multi-family.test.mjs` checks that a fresh `schema.sql` equals the old schema plus
both migrations.
