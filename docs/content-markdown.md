# Content as markdown

Part of issue #101 (move questions and answers out of the public repo). D1 is the runtime source of truth for
questions. This page covers the two pieces that let content be read, reviewed and edited as markdown outside the
repo:

- `GET /api/parent/content/week/:n.md` renders one week from D1 as markdown.
- `scripts/content-md-to-json.mjs` turns that markdown back into the JSON the import APIs take.

Where the markdown is kept (a private repo, R2 or nowhere) and what happens to `data/questions.json`, `seed.sql` and
git history are still open in #101. Until then the skills and tests keep using `data/questions.json`.

## Endpoint

`GET /api/parent/content/week/9.md` (parent login; a kid gets 403, no login 401). It answers `text/markdown; charset=utf-8`.
`week/0.md` gives the "any week" questions. It will move to `/api/admin/content/...` when the admin role (#96) exists.

What it includes for week *n*:

- active bank questions of that week (every kind except `twin` and `worksheet`), one `## <kind>` section per kind in
  the order diagnostic, before, practice, puzzle, after, mock;
- each question's active twins, right under it;
- twins filed under the week whose original is gone (unlinked or inactive), in a `## twin` section;
- each active worksheet of the week, in set-date order, with its settings and questions (and their twins).

Inactive (deleted) questions and worksheets are left out. The PDF of a worksheet is not included.

## Format

```markdown
# Week 8: Ratio (before–after)

## practice

### Q1 · Ratio · difficulty 2
<!-- id: 180 -->
A jar holds green and yellow marbles in the ratio 3 : 5. There are 15 green marbles. How many marbles are there in all?
- Answer: 40
- Method: 3 parts are 15, so 1 part is 5.
8 parts are 40.

#### Twin · Ratio · difficulty 2
<!-- id: 184 -->
A box holds pens and pencils in the ratio 2 : 7. There are 10 pens. How many items are in the box?
- Answer: 45
- Method: 2 parts are 10, so 1 part is 5; 9 parts are 45.

### Q2 · Ratio · difficulty 3
<!-- id: 181 -->
Which ratio is the same as 6 : 9?
- Options:
  - A) 3 : 2
  - B) 2 : 3
  - C) 9 : 6
  - D) 1 : 3
- Answer: B) 2 : 3
- Method: Divide both by 3.

## Worksheet: Ratio Match
<!-- id: 1 -->
- Set date: 2027-01-16
- Mode: paper
- Time limit: 30 min
- Extra: no
- Runs table: 1=2, 2=4, 3=8

### Q1 · Ratio · difficulty 2
<!-- id: 186 -->
Share 35 sweets between Ann and Ben in the ratio 2 : 5. How many does Ben get?
- Answer: 25
```

Rules:

- `# Week <n>: <title>`: the title comes from the ROADMAP in `lib/content.js`; only the number is read back.
- `### Q<k> · <topic> · difficulty <1-3>`: the number is only for reading; order is by database id.
- `<!-- id: N -->` on the line right after a heading is the database id of that question or worksheet. Leave it out
  for a new question. A later import can use it to tell edits from new questions.
- The prompt is every line up to `- Options:` or `- Answer:`; it can span lines. The method starts at `- Method:` and
  runs to the next heading. A method is optional.
- Multiple choice: one `  - A) text` line per option (A, B, C... in order) and `- Answer: B) text`, where the text
  must match that option. The database keeps the option index (0 for A).
- A prompt or method line that starts with `#`, `\`, `<!--` or `- Options:`/`- Answer:`/`- Method:` is written with a
  leading `\`, which the script drops.
- Worksheet settings: `Time limit` is `none` or `<minutes> min`; `Extra` is `yes` or `no`; `Runs table` (difficulty=runs)
  appears only when the worksheet has its own.

## Script

```bash
node scripts/content-md-to-json.mjs week-08.md > week-08.json
```

It prints `{ week, questions, twins, worksheets }` and stops with the line number on a format error.

| Key | Send to |
| --- | --- |
| `questions` | `POST /api/parent/questions/import` as `{ "questions": [...] }` (existing questions with the same kind, week and prompt are skipped) |
| `twins` | `POST /api/parent/questions/twins` as `{ "twins": [...] }`, after the questions; `of` is the original's prompt, `ofk` its kind, `of_id` its old id (for reference) |
| `worksheets` | `POST /api/parent/worksheets`, one body each |

A worksheet's own `twins` list cannot go to the twins API as is, because that API finds bank questions by prompt only:
send each one after the worksheet is created, with `of` set to the new id of worksheet question `of_number`.

Known limits: a twin's own week is not kept (it takes its original's week), and the PDF of a worksheet is not part of
the markdown. Nothing here updates an existing question yet; the import skips or adds.
