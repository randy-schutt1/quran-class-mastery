# Project status

Last updated: 2026-10-10 (America/New_York).

**Phase:** 0.7.0 on the branch `path/units-and-stages`: the Path is worked in steps of six stages with a check between batches of new words, built from [path-audit-and-spec.md](path-audit-and-spec.md) under the owner's goal of 2026-10-10. **Not merged, not published.** **Status:** the published site and the copy on http://localhost:3036 are still 0.6.1 and 0.5.0; neither was touched. 0.7.0 was built and tested in a scratch copy.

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
| M7 The Path in steps (0.7.0) | Built on a branch; waiting for the owner | [path-audit-and-spec.md](path-audit-and-spec.md), CHANGELOG 0.7.0, checks in `log.md` |

## Completed

All P0 (FR01–FR14) and P1 (FR15–FR21) requirements, traced in [requirements-trace.md](requirements-trace.md). Typecheck, lint, 100 unit tests, production build, 53 browser tests, clean-clone build, private-content scans (0.1.0 to 0.6.1). For 0.7.0: FR22 to FR29, 194 unit tests and 67 browser tests in three configurations; numbers in `log.md`.

## Open

- **0.7.0 waits for the owner:** merge and publish; the ten choices the plan left open, taken as recommended (approval queue item 9); permission for the verse translation (item 10); confirming translation links (item 11).
- 0.7.0 has not run on a phone, on the hosted site, across real days, or against the owner's own history (known issues V7, V8).
- The Arabic comparison used for written answers (`src/lib/arabic-match.ts`) and the one in `scripts/link-ayahs.mjs` are still two pieces of code; the plan asked for one.

- The Qur'an-wide links and their 32 rules are unreviewed (see [ayah-links.md](ayah-links.md)).
- Physical iPhone test (needs the device; the https address now exists).
- Owner: turn sync on on the Mac, paste the code on the phone.
- Forge Portal: wired and working on this Mac; its two commits are not pushed to GitHub (the portal's branch has another session's unpushed work).
- Owner review of 1 held-back word, 36 spelling notes, 108 ayah links.

## Blockers

None for local use.

## Next action

Owner, in this order:

1. On the Mac, in the copy you study in: Settings → Your data → download a backup.
2. Try 0.7.0 without touching that copy: `git switch path/units-and-stages`, then build and serve it somewhere else (the log entry for 0.7.0 gives the two commands), or say "merge and publish".
3. Read [release-notes.md](release-notes.md) for 0.7.0 and the approval queue items 8 to 11.

Still open from before: Settings → Sync → Turn on sync on the Mac, then paste the code on the iPhone; the iPhone checklist in [approval-queue.md](approval-queue.md) item 3.

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. The Path is read from the answer log (`src/domain/path.ts`); its numbers are in `src/domain/path-config.ts`. Never build a branch into `./out`: the owner's copy on port 3036 serves it. Build and test in a scratch copy (CLAUDE.md says how). The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private). `main` is the working app; merging into it publishes the hosted site. Branch off `main` for new work.
