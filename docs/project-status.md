# Project status

Last updated: 2026-10-10 (America/New_York).

**Phase:** local release 0.2.0 complete (flip cards, growing ayah section, course built in). **Status:** running at http://localhost:3036; waiting on owner decisions for anything outside this Mac.

## Milestones

| Milestone | State | Evidence |
|---|---|---|
| M0 Baseline and content audit | Done | [content-audit.md](content-audit.md); `npm run audit:content` |
| M1 Durable foundation | Done | Schema v1→v2 upgrade test, backup/restore tests |
| M2 Learning core | Done | Scheduler, answer-command and exam tests |
| M3 Course and personal plan | Done | Path, plan, streak, milestone tests |
| M4 Find, understand, manage | Done | Words, report, library, owner-tools tests |
| M5 Production and offline verification | Done on this Mac | 53 browser tests, 3 configurations |
| M6 Handoff and activation packet | Done | [morning-report.md](morning-report.md), [approval-queue.md](approval-queue.md) |

## Completed

All P0 (FR01–FR14) and P1 (FR15–FR21) requirements, traced in [requirements-trace.md](requirements-trace.md). Typecheck, lint, 100 unit tests, production build, 53 browser tests, clean-clone build, private-content scans.

## Open

- Physical iPhone test (needs the device and an https address).
- Hosting choice.
- Forge Portal wiring (snippets ready; portal repository busy on another branch).
- Owner review of 1 held-back word, 36 spelling notes, 108 ayah links.
- Merge of `build/local-platform` into `main`.
- Whether a hosted copy carries the course, and whether the course text goes into GitHub (approval queue items 2 and 7).
- Cloud sync: not built; schema drafted and unexecuted.

## Blockers

None for local use.

## Next action

Owner: open http://localhost:3036 (the course is already in it), study one session, make a backup, then work through [approval-queue.md](approval-queue.md).

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private), branch `build/local-platform`.
