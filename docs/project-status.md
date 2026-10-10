# Project status

Last updated: 2026-10-10 (America/New_York).

**Phase:** 0.2.1: hosted and continuing development. **Status:** running at http://localhost:3036 (with the course) and published at https://quran-class-mastery.vercel.app (without the course). Cloud schema applied; sync not built.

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

- Physical iPhone test (needs the device; the https address now exists).
- Getting the course onto the phone: import the pack once, or restore a backup that includes it. A private course download after sign-in would remove this step.
- Cloud sync: database side applied and locked; sign-in, outbox, merge and a two-device test are not built.
- Vercel is not connected to GitHub; deploys are run from this Mac with `npm run deploy`.
- Forge Portal wiring (snippets ready; portal repository busy on another branch).
- Owner review of 1 held-back word, 36 spelling notes, 108 ayah links.
- Merge of `build/local-platform` into `main`.
- Whether the course text goes into GitHub (approval queue item 7).

## Blockers

None for local use.

## Next action

Owner: open https://quran-class-mastery.vercel.app in Safari on the iPhone and follow the checklist in [approval-queue.md](approval-queue.md) item 3. Then choose the sign-in method for sync.

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private), branch `build/local-platform`.
