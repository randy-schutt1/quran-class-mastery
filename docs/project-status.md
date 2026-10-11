# Project status

Last updated: 2026-10-11 (America/New_York).

**Phase:** 0.8.0 (the owner's translation and course PDFs on every device, from private storage) is built on branch `files/private-reach` and checked on this Mac. It is **not published and nothing in the cloud is changed**: the migration is not applied and nothing is uploaded. 0.7.1 is what is on `main` and live at https://quran-class-mastery.vercel.app. **Status:** waiting for the owner's yes to the database change and the upload, and then to the merge (approval queue item 13). The copy on http://localhost:3036 is still the 0.5.0 build in `./out` and was not touched.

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
| M8 The rest of the plan (0.7.1) | Published 2026-10-11 | CHANGELOG 0.7.1, checks in `log.md` |
| M9 The owner's files on every device (0.8.0) | Built on a branch; not applied, not uploaded, not published | CHANGELOG 0.8.0, `supabase/README.md`, checks in `log.md` |

## Completed

All P0 (FR01–FR14) and P1 (FR15–FR21) requirements, traced in [requirements-trace.md](requirements-trace.md). Typecheck, lint, 100 unit tests, production build, 53 browser tests, clean-clone build, private-content scans (0.1.0 to 0.6.1). For 0.7.0: FR22 to FR29, 222 unit tests and 77 browser tests in three configurations; numbers in `log.md`.

## Open

- **0.8.0 waits for the owner**, in this order: the migration and the files-only test code (one database change); the upload (9 objects, 186.6 MB, into a new private bucket); the merge, which publishes. After the upload `npm run files:check` must pass; after the merge, `npm run scan:hosted` and `npm run e2e:hosted` with the translation and reference-PDF tests running, not skipped.
- Then, on each device: Settings → Sync. The Mac's copy of the live site and the phone each need the sync code once; one code is already registered.
- Confirming translation links (approval queue item 11): possible on any device once 0.8.0 is live. 0 confirmed.
- What Safari on the iPhone does with a stored PDF in the Library is not known (known issue L58). Needs the phone.
- 0.7.x and 0.8.0 have not run on a physical phone or across real days (known issues V7, V8).
- The ten choices the plan left open, taken as recommended (approval queue item 9).
- The Qur'an-wide links and their 32 rules are unreviewed (see [ayah-links.md](ayah-links.md)).
- Forge Portal: wired and working on this Mac; its two commits are not pushed to GitHub (the portal's branch has another session's unpushed work).
- Owner review of 1 held-back word, 36 spelling notes, 108 ayah links.

## Blockers

None for local use.

## Next action

Owner: say yes or no to approval queue item 13 (the database change and the upload), and then whether to merge. `supabase/README.md`, "Putting the private files in place", has each step and what it changes.

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. The Path is read from the answer log (`src/domain/path.ts`); its numbers are in `src/domain/path-config.ts`. Never build a branch into `./out`: the owner's copy on port 3036 serves it. Build and test in a scratch copy (CLAUDE.md says how). The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The owner's translation and PDFs are never in Git or a published build: they go to private storage with `npm run files:upload` (the owner's yes each time) and are checked with `npm run files:check`. Browser tests that need them read with the files-only code in `.env.local`, never the sync code. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private). `main` is the working app; merging into it publishes the hosted site. Branch off `main` for new work.
