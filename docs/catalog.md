# Documentation catalog

| Doc | What it covers |
| --- | --- |
| [README.md](../README.md) | Product overview, deploy steps (incl. automatic deploys from GitHub), local run, adding questions |
| [ASSETS.md](../ASSETS.md) | Optional art and sound slots (Firefly prompts, file names, sizes) |
| [AGENTS.md](../AGENTS.md) | Rules for coding agents: layout, commands, generated files, Workers limits |
| [docs/families.md](families.md) | Families, parents and kids: tables, kid_id on per-kid rows, the multi-family migration (#93); logins for each parent and kid, kid devices, sessions, throttling and the switch-over from the shared PINs (#95) |
| [docs/worksheets.md](worksheets.md) | Saturday worksheet (Match) upload, PDF + OMR submission, skips, daily stats API; extra practice worksheets |
| [docs/guides.md](guides.md) | Weekly parent teaching guides: markdown format, `index.json`, due dates, the taught flag, API |
| [docs/sasmo-plan.md](sasmo-plan.md) | The 19-week SASMO prep plan: weekly rhythm, roadmap, books, assessment and tracker |
| [docs/sessions-and-missions.md](sessions-and-missions.md) | Question kinds, weekly mission slots (publish, unlock days, catch-up, one a day), how the app maps to the plan, content coverage |
| [docs/scoring-and-regularity.md](scoring-and-regularity.md) | Runs per answer, regularity bonus, all out penalty, rest days and holidays, next-week maximum |
| [docs/android-app.md](android-app.md) | Installing the app on Android (manifest, service worker, icons), how to test it, optional Play Store route |
| [docs/offline-play.md](offline-play.md) | Playing with no internet: the offline pack, marking on the phone, sync back and how the server re-checks it |
| [docs/content-markdown.md](content-markdown.md) | A week of questions, twins and worksheets as markdown: the parent endpoint that renders it from D1, the format, and the script that turns it back into import JSON (#101) |
| [migrations/](../migrations/) | One-off SQL to bring an existing D1 up to date; run before deploying the matching code |
| [.claude/skills/weekly-content/SKILL.md](../.claude/skills/weekly-content/SKILL.md) | Skill that drafts a week of questions, concept cards and parent guide from book material |
| [.claude/skills/worksheet-from-markdown/SKILL.md](../.claude/skills/worksheet-from-markdown/SKILL.md) | Skill that turns a markdown mock paper + PDF into the worksheet upload JSON, checks it, and can upload it |

Add new docs under `docs/` and list them here.
