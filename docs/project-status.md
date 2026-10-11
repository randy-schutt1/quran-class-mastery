# Project status

Last updated: 2026-10-11 (America/New_York).

**Phase:** 0.7.0 is on `main` and published at https://quran-class-mastery.vercel.app since 2026-10-11, at the owner's request ("merge and publish"): the Path is worked in steps of six stages with a check between batches of new words, built from [path-audit-and-spec.md](path-audit-and-spec.md). **Status:** the live site answers as 0.7.0 with the course built in and no verse translation; its files and the browser tests against it were checked (log.md, 2026-10-11). The copy on http://localhost:3036 is still the 0.5.0 build in `./out` and was not touched. The last four details of the plan are built as 0.7.1 on the branch `path/plan-remainder`, checked, and not published (approval queue item 12).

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
| M7 The Path in steps (0.7.0) | Published 2026-10-11 | [path-audit-and-spec.md](path-audit-and-spec.md), CHANGELOG 0.7.0, checks in `log.md` |
| M8 The rest of the plan (0.7.1) | Built on `path/plan-remainder`; waiting for the owner | CHANGELOG 0.7.1, checks in `log.md` |

## Completed

All P0 (FR01–FR14) and P1 (FR15–FR21) requirements, traced in [requirements-trace.md](requirements-trace.md). Typecheck, lint, 100 unit tests, production build, 53 browser tests, clean-clone build, private-content scans (0.1.0 to 0.6.1). For 0.7.0: FR22 to FR29, 222 unit tests and 77 browser tests in three configurations; numbers in `log.md`.

## Open

- **0.7.0 is published.** Still for the owner: the ten choices the plan left open, taken as recommended (approval queue item 9); permission for the verse translation (item 10); confirming translation links (item 11).
- 0.7.0 has not run on a physical phone, across real days, or against the owner's own history (known issues V7, V8). The hosted site has been checked by its file scan and by the browser tests.

- The Qur'an-wide links and their 32 rules are unreviewed (see [ayah-links.md](ayah-links.md)).
- Physical iPhone test (needs the device; the https address now exists).
- Owner: turn sync on on the Mac, paste the code on the phone.
- Forge Portal: wired and working on this Mac; its two commits are not pushed to GitHub (the portal's branch has another session's unpushed work).
- Owner review of 1 held-back word, 36 spelling notes, 108 ayah links.

## Blockers

None for local use.

## Next action

Owner, in this order:

1. Before studying in 0.7.0, in each copy you study in: Settings → Your data → download a backup.
2. On the phone, or at https://quran-class-mastery.vercel.app: 0.7.0 is what opens now. Every lesson you had reached should still be open, with its words listed as "Introduced earlier".
3. Read [release-notes.md](release-notes.md) for 0.7.0 and the approval queue items 8 to 11.

Still open from before: Settings → Sync → Turn on sync on the Mac, then paste the code on the iPhone; the iPhone checklist in [approval-queue.md](approval-queue.md) item 3.

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. The Path is read from the answer log (`src/domain/path.ts`); its numbers are in `src/domain/path-config.ts`. Never build a branch into `./out`: the owner's copy on port 3036 serves it. Build and test in a scratch copy (CLAUDE.md says how). The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private). `main` is the working app; merging into it publishes the hosted site. Branch off `main` for new work.
