---
name: weekly-content
description: Create next week's SASMO prep content for the Brickfield Cup app (30 questions plus 3-5 concept cards plus a parent guide) from a book chapter name, scanned book pages and/or sample questions. Use when the user says "create week N content", "next week's questions", "generate concept cards", or hands over book pages/images for a week.
---

# Weekly content generator

Builds one week of content for the kid (questions) and the parent (concept cards, teaching notes). Worksheets (the 25-question Sunday paper) are NOT part of this skill.

Read first: `docs/sasmo-plan.md` (the plan), `docs/sessions-and-missions.md` (kinds), `lib/content.js` (`ROADMAP` gives the week's default topic).

## Inputs (ask for anything missing, once, in one message)
- **Week number.** Topic defaults to `ROADMAP[week-1].topic`; the user may override it (the plan adapts to Sunday's results).
- **Source**, any mix of: a chapter name; scanned page images (Read each image file); sample questions typed or pasted.
- Optional: links the user already vetted (YouTube, handouts) and the book title + chapter.

Puzzle questions use `w` = the week; the app serves this week's first and falls back to any-week (`w` 0) puzzles.

If the topic is "open" (week 1 style, no specific topic), mix the 12 diagnostic topics instead of 3-5 related concepts.

## What to produce (30 questions per week)
| Kind | Count | Used on | Notes |
| --- | --- | --- | --- |
| `before` | 6 | Saturday | Cover each concept; no teaching has happened yet. 3 multiple choice + 3 free-text |
| `practice` | 12 | Mon, Tue, Wed (4 each) | **All free-text.** Difficulty ramps: about 3 easy, 6 medium, 3 hard. The app picks 4 at random per session, so the ramp is not enforced per day |
| `puzzle` | 6 | Thursday, scored | Logic or word puzzles on the week's concepts; cricket, Lego and shopping themes. 3 multiple choice + 3 free-text |
| `after` | 6 | Sunday | Parallel to `before`: same concept, difficulty and answer format per slot, different numbers and context. 3 multiple choice + 3 free-text |

Every question has `w` = the week (never 0) and a concept id `c`. Cover every concept at least twice across practice, and once in each of before/after.

## Twins for Replay (one per `practice` and `puzzle` question)
Replay serves a twin in place of a question he got wrong, so he has to use the method again instead of recalling the answer he was shown (`docs/sessions-and-missions.md`, Twins). For each of the 12 `practice` and 6 `puzzle` questions, write one twin:
- Same concept, method, number of steps, difficulty and answer format (multiple choice stays multiple choice with 4 options). New numbers and a new context, and a different answer from the original.
- Keys: `w` (same week as the original), `k: "twin"`, `t`, `d`, `q`, `a`, `o` (when multiple choice), `m`, `c`, and `of` = the original's exact prompt. If that prompt is also used by another kind in the same week (diagnostic copies), add `ofk` = the original's kind.
- Verify twins exactly like the other questions (solve from scratch in Node, one valid answer, no second valid option), and check each twin's answer differs from its original's.
- They go in the same drafts file and, once approved, into `data/questions.json` after the week's questions; `npm run seed:build` links them by prompt and fails if an `of` matches nothing or is ambiguous. For a live site without a seed run, post them to `POST /api/parent/questions/twins` (only after the parent says yes to that upload).
- Count them separately in the summary (18 twins on top of the 30 questions).

## Concepts (3-5 small related ideas)
Each concept card is short and parent-readable:
- `id` (kebab-case), `name`
- `summary`: one or two sentences, what the idea is
- `cue`: when to reach for it, phrased as the question the parent asks ("Which strategy did you use?")
- `trap`: the typical mistake
- `example`: one worked question with 2-4 steps and the answer

## Writing rules
- **Originals only.** Use book pages and samples to learn the concept, level and style. Do not copy book questions, wording or numbers. Write new ones.
- Grade 5, SASMO style: non-routine, multi-step, needs a strategy before calculation, but solvable on paper in about 3.6 minutes. Currency is ₹.
- One unambiguous answer. Same format for every week: `practice` is free-text only (a number or short text, no `o`); `before`, `after` and `puzzle` are a half-and-half mix (3 multiple choice, 3 free-text each). Multiple choice has `o` = 4 options and `a` = the index as a string, 0-based. Distractors must come from realistic mistakes (off-by-one, a forgotten step, the naive answer), never obviously silly, and must never be a second valid answer. Pair each `before` question with an `after` question of the same format.
- `m` is a one-line worked solution under about 140 characters, like the existing bank.
- `t` topic uses the existing names in `data/questions.json` where one fits; `d` is 1-3.
- Never invent links. Include only URLs the user supplied or that you fetched and confirmed load. Leave `free_help` empty otherwise.

## Verify before showing anything
1. Solve every question independently from scratch (use a Node snippet for arithmetic, counting and divisibility) and compare with your key. Fix or drop any mismatch.
2. Check each has exactly one correct answer, and that multiple-choice options contain no second valid answer.
3. Compare prompts against `data/questions.json` and drop near-duplicates.
4. Confirm the counts and the concept coverage above.
5. List any question you were unsure about instead of silently keeping it.

## Output (drafts only, never straight into the bank)
- `data/drafts/week-NN-questions.json`: array using the short keys `w,k,t,d,q,a,o,m` plus `c` (concept id). The `c` field is ignored by the app until a concept column exists.
- The parent guide is **not** a draft. Write it straight into the app as `public/guides/week-NN.md` and add its entry to `public/guides/index.json` (format in `docs/guides.md`), so the parent dashboard shows it under "Guides to teach" and the parent can edit the markdown by hand. Use this shape, with these exact headings:
  ```markdown
  ---
  week: 2
  created: 2026-11-30
  book: Title (only if the user gave it)
  chapter: Chapter (only if the user gave it)
  ---
  # Week 2: <topic>
  ## This week
  ## Concepts
  ### <concept name>
  - **Idea:** ...      (summary)
  - **Ask:** ...       (cue: the question the parent asks)
  - **Trap:** ...      (the typical mistake)
  - **Example:** ...   (one worked question, 2-4 steps, answer in bold)
  ## Saturday script
  ### Worked examples (2–3, with him)
  ### Guided practice (he does these, you check)   <- 8-10 prompts, answer in brackets, verified in Node
  ## Watch for
  ## Book and links      <- only URLs the user supplied or you confirmed load
  ```
- The `index.json` entry is `{ "week": N, "topic": "...", "due": "YYYY-MM-DD", "file": "week-NN.md" }`. **`due` = the creation date + 7 days** unless the user gives a date (when batch-creating several weeks, ask for the dates so they don't all fall due together). Keep entries sorted by week. Never reuse a week's entry; update it in place.
Then print a short summary: counts per kind, concepts, the guide's due date, flagged doubts, and what the parent must check.

## After the parent approves
1. Append the approved questions to `data/questions.json`, run `npm run seed:build` and `npm test`, and delete the question drafts. The guide is already in `public/guides/`; commit it with the PR. Do not edit `seed.sql` by hand. Per `AGENTS.md`, work on a branch and raise a PR; never commit to `main`. `data/questions.json` stays the full copy of the bank.
2. **Upload the week to the app**, so the kid sees it without a seed run. Check the count first, then upload:
   `node scripts/upload-questions.mjs BASE_URL data/questions.json --week N --dry-run`
   `BRICKFIELD_EMAIL=<parent email> BRICKFIELD_PASSWORD=<password> node scripts/upload-questions.mjs BASE_URL data/questions.json --week N`
   It signs in as the parent (email and password from those two environment variables) and posts to `POST /api/parent/questions/import` in small batches. The server skips any question already in the bank (same kind, week and prompt), so a second run adds nothing; the script prints how many were imported and skipped. Try it on local dev first (`npm run dev:node`, demo login `parent@example.com` / `brickfield-demo`, `http://localhost:8788`). **The live site is production: upload there only after the parent says yes to that upload**, and have the parent run the command with their own password (or set the variables themselves) rather than reading it from a file. Never print, save or ask for the password in chat.
