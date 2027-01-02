# The Brickfield Cup — SASMO prep platform

A personal maths-olympiad practice game for a Grade 5 student, with a parent dashboard to track progress.
It runs entirely on Cloudflare's free tier:

- **Cloudflare Pages** serves the app (`public/`)
- **Pages Functions** (Cloudflare Workers) run the API (`functions/api/[[path]].js` → `lib/api.js`)
- **D1** (Cloudflare's SQLite database) stores questions, sessions, every answer, events, badges, rewards and messages

## What's inside

**For him (`/kid`)**: every question is a ball he faces. Correct answers score 2, 4 or 6 runs depending on difficulty; a wrong answer is a wicket.
- His runs build a stadium in 7 stages (pitch → pavilion → stands → floodlights → scoreboard → trophy room).
- Each week is a "match" with 5 tasks: **Toss** (before-check), **Nets** ×4 (practice), **Spin puzzle**, **Replay** (questions he got wrong before) and **Final over** (after-check). In Week 1 the toss is the 20-question diagnostic.
- **Careless-mistake guard:** a very quick answer to a medium or hard question gets one "Re-read the question?" prompt first.
- **Honest review:** after every wrong answer he tags why (silly slip / didn't know how / misread / guessed). This feeds your dashboard.
- 13 badges, a daily-goal ring, a partnership streak, a 19-week "road to SASMO", messages from Dad with reactions, and a reward shop where he spends runs (you approve).
- Sounds and brick confetti. All art can be replaced with Firefly images (see **ASSETS.md**).

**For you (`/parent`)**
- **Overview:** a summary line, KPIs, the 19-week tracker (before → after gain, practice %, mock score, careless slips, minutes), topic mastery ranked weakest first with a "focus next" note, a daily-minutes chart (including time the app was in the background), and a breakdown of why answers were wrong.
- **Activity:** a timeline of everything he did: logins, app opens, sessions started and finished, retiring early, switching away mid-question.
- **Sessions:** every question in every session, with his answer, the right answer, time taken and his reason for any miss.
- **Error notebook:** all wrong answers, filterable by reason, topic and fixed/not fixed. Printable for weekend review.
- **Question bank:** add, edit or remove questions, or bulk-import JSON.
- **Messages & rewards:** send messages, add rewards, approve requests.
- **Settings:** his name, team name, plan start date, week override, daily goal.

The question bank starts with 106 questions: the Week 1 diagnostic, Weeks 1–5 practice, before/after checks for Weeks 2–5, and 10 puzzles. Add later weeks as you go (see "Adding questions").

## Deploy (about 15 minutes)

You need a free Cloudflare account and Node.js 18+.

```bash
cd brickfield-cup
npm install                          # installs wrangler
npx wrangler login                   # opens the browser to sign in to Cloudflare

# 1. Create the database, then paste the printed database_id into wrangler.toml
npx wrangler d1 create brickfield-db

# 2. Create tables and load the question bank
npm run db:init:remote

# 3. Create the Pages project and deploy
npx wrangler pages project create brickfield-cup --production-branch main
npm run deploy

# 4. Set the secrets (each command asks you for the value)
npx wrangler pages secret put SESSION_SECRET --project-name brickfield-cup   # any long random string
npx wrangler pages secret put PARENT_PIN     --project-name brickfield-cup   # only for the first setup (below)
npx wrangler pages secret put KID_PIN        --project-name brickfield-cup   # optional: the kid's first PIN, 4-6 digits

# 5. Deploy once more so the secrets take effect
npm run deploy
```

Open the `https://brickfield-cup.pages.dev` URL that it prints and go to **Parent? Sign in here**. The first time, the page asks for the parent PIN and then your email and a new password; that creates your login (and the kid's PIN from `KID_PIN`). After that, delete `PARENT_PIN` and `KID_PIN` from the Pages settings: nothing reads them any more. Then go to **Settings** to set the kid's name and team name, and set up the kid's phone (see *Logins* below).

> If the D1 binding doesn't show up: Cloudflare dashboard → Workers & Pages → brickfield-cup → Settings → Bindings → add a D1 binding named `DB` pointing to `brickfield-db`, then redeploy.

### Automatic deploys from GitHub

`.github/workflows/deploy.yml` deploys every push to `main` (and manual runs from the Actions tab): it installs, runs `npm test`, then runs the same `wrangler pages deploy public` as `npm run deploy`. If a test fails, nothing is deployed.

It needs two repository secrets under **Settings > Secrets and variables > Actions**:
- `CLOUDFLARE_API_TOKEN`: a custom API token with **Account > Cloudflare Pages > Edit**
- `CLOUDFLARE_ACCOUNT_ID`: from the Workers & Pages overview page

The workflow never touches the database. A PR that needs a file from `migrations/` now goes live the moment it merges, so back up D1 and run the migration **before** merging it.

#### PR previews

Every pull request from a branch of this repo also gets a **preview** at its own address (`<branch>.brickfield-cup.pages.dev`), and the workflow posts the link as a comment on the PR. The live site doesn't change until the PR is merged.

Previews use their own database, `brickfield-db-preview` (the `[[env.preview.d1_databases]]` binding in `wrangler.toml`), which started as a copy of the live data on 31 Dec 2026. Playing in a preview never adds innings to the real record. The worksheet PDF wasn't copied, so the mock paper shows no PDF in previews. Before each preview deploy, `scripts/check-preview-db.mjs` stops the deploy if previews would use the live database.

Previews need their own `SESSION_SECRET`, set once: Cloudflare dashboard → Workers & Pages → brickfield-cup → **Settings → Variables and Secrets**, switch to **Preview**, and add it (it can match the live one). Without it a preview loads but every login fails. Previews sign in with the logins in `brickfield-db-preview`: run the one-time setup there too (it needs `PARENT_PIN` in the preview secrets until then), then delete `PARENT_PIN` and `KID_PIN` from the preview secrets as well.

A PR that needs a file from `migrations/` should have it run on `brickfield-db-preview` too, or its preview will miss the new tables.

### Custom domain (optional)
Cloudflare dashboard → your Pages project → Custom domains. For example, `cup.yourdomain.in`.

## Logins

Each parent signs in with their **email and password**. The kid signs in with their own **PIN**, but only on a phone or tablet that a parent has set up: a PIN alone never opens the app on an unknown device. Details: [docs/families.md](docs/families.md#logins).

- **Set up the kid's phone or tablet:** on that device, open the site, tap *Parent? Sign in here*, sign in, go to **Settings → Devices** and tap **Set up this device for (name)**, then **Sign out and open the player login**. The kid's PIN works there from then on (for 400 days, or until you revoke the device in the same card).
- **Settings** also changes the kid's PIN and your password.
- Wrong passwords and PINs are limited to 8 tries per 15 minutes, for each account and each device separately.

### Switching over from the shared PINs (once, the day this ships)

The shared `KID_PIN` / `PARENT_PIN` stop working for sign-in when this version goes live, so the parent and the kid each sign in once with the new login. Everything played so far stays.

1. *Optional, before the deploy:* open the kid app online on the kid's phone, so any innings played offline sync first.
2. Run `migrations/2027-01-logins.sql` (preview first, then live after a backup), then merge. The app's old sign-in keeps working until the merge.
3. After the deploy, open **Parent? Sign in here**. It shows **Set up your account**: enter today's parent PIN, your email, a new password (twice) and, if you like, your name. You're signed in, and the kid's PIN is now today's kid PIN.
4. On the kid's phone: open the site, tap *Parent? Sign in here*, sign in with your new email and password, go to **Settings → Devices**, tap **Set up this device for (name)**, then **Sign out and open the player login**.
5. The kid signs in there with the same PIN as before.
6. Delete `PARENT_PIN` and `KID_PIN` from the Pages settings (Production and Preview). Nothing reads them any more, and the setup can't run again once you have a password.

## Android app

Open the live site in Chrome on an Android phone and tap **Install the app on this phone** (or Chrome menu → Install app). It installs as a normal app with its own icon. Details: [docs/android-app.md](docs/android-app.md). It also plays offline and syncs when the connection is back: [docs/offline-play.md](docs/offline-play.md).

## Run it locally

```bash
cp .dev.vars.example .dev.vars
npx wrangler d1 execute brickfield-db --local --file=schema.sql
npx wrangler d1 execute brickfield-db --local --file=seed.sql
npm run dev            # http://localhost:8788
```
A fresh local database has no logins: uncomment `PARENT_PIN` (and `KID_PIN`) in `.dev.vars` for the one-time setup on the parent sign-in page, then comment them out again.

There's also a zero-install test server that uses Node's built-in SQLite: `node test/dev-server.mjs`, with a demo login already in place (parent `parent@example.com` / `brickfield-demo`; kid PIN `1234` once you set up the browser as the kid's device). `node test/demo-data.mjs` fills it with 2 weeks of fake play so you can see the dashboards populated. `npm test` runs the API end-to-end tests.

## Adding questions

- **One at a time:** Parent → Question bank → form.
- **From the shell:** `BRICKFIELD_EMAIL=you@example.com BRICKFIELD_PASSWORD=... node scripts/upload-questions.mjs https://your-site data/questions.json --week 7` sends that week's questions from `data/questions.json` through the same import. Questions already in the bank (same kind, week and prompt) are skipped, by this script and by Bulk import, so importing twice adds nothing twice.
- **A whole week at once:** Parent → Question bank → Bulk import. Paste JSON like this:

```json
[
  {"week": 7, "kind": "before", "topic": "Percentage", "difficulty": 1, "prompt": "What is 15% of 80?", "answer": "12", "method": "10% is 8, 5% is 4."},
  {"week": 7, "kind": "practice", "topic": "Percentage", "difficulty": 2, "prompt": "Which is bigger?", "options": ["30% of 50", "50% of 30", "They are equal"], "answer": "2", "method": "Both are 15."}
]
```

Kinds: `before` and `after` (6 each per week: the Saturday and Sunday checks), `practice` (4 are picked at random per session, three sessions Mon–Wed, preferring ones he hasn't got right), `puzzle` (6 per Thursday session; week-specific first, then week 0 "any week"), `mock` (all mock questions for that week are used; with none, 20 random past questions are used), `diagnostic` (the original 20-question baseline, no longer a weekly mission). See `docs/sessions-and-missions.md`.
For multiple choice, `answer` is the option number counting from 0. Typed answers are checked as numbers, so `3/8`, `0.375`, `4 1/6`, `₹120` and `3.5 hours` all work.

To change the starter bank, edit `data/questions.json`, run `npm run seed:build`, then load `seed.sql`. It is safe to re-run: it only inserts questions whose kind, week and prompt aren't already in the bank (an edited prompt counts as new, so it would be re-added).

## Backups

```bash
npx wrangler d1 export brickfield-db --remote --output=backup-$(date +%F).sql
```

## Security notes
- Parents sign in with email and password (PBKDF2-SHA256, 100,000 rounds, random salt); the kid's PIN only works on a device a parent set up. Wrong passwords and PINs are rate-limited per account and per device (8 tries per 15 minutes). Sessions use HMAC-signed, HttpOnly cookies, re-checked against the family (or the device) on every request.
- For stronger protection, put the site behind **Cloudflare Access** (free for up to 50 users): Zero Trust → Access → Applications, and allow only your family's email addresses.
- The parent password unlocks the dashboard and the question bank: use one you don't use anywhere else. Revoke a lost device under **Settings → Devices**.

## Project layout
```
public/            static site (index = player login, parent-login.html, kid.html, parent.html, css/, js/, assets/)
functions/api/     Pages Function entry (catch-all /api/*)
lib/api.js         API: auth, sessions, scoring, badges, parent endpoints
lib/content.js     19-week roadmap, weekly mission, badges, stadium stages; edit freely
schema.sql         D1 tables + default settings and rewards
data/questions.json → seed.sql (via scripts/build-seed.mjs)
test/              local dev server, demo data, API tests
ASSETS.md          Firefly prompts and file names for all artwork
```
