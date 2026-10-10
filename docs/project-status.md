# Project status

Last updated: 2026-10-10 (America/New_York).

**Phase:** 0.5.0: the whole Qur'an linked to the course; sync live. **Status:** published at https://quran-class-mastery.vercel.app from `main`, and running at http://localhost:3036.

**Waiting on the owner:** 0.6.0 on the branch `load-from-server` removes the offline shell so that every opening loads from the server, and makes an open copy update itself (see the decision log, 2026-10-10). It is tested and **not merged**: merging publishes it. With it the app does not open without a connection.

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

- The Qur'an-wide links and their 32 rules are unreviewed (see [ayah-links.md](ayah-links.md)).
- Physical iPhone test (needs the device; the https address now exists).
- Owner: turn sync on on the Mac, paste the code on the phone.
- Forge Portal: wired and working on this Mac; its two commits are not pushed to GitHub (the portal's branch has another session's unpushed work).
- Owner review of 1 held-back word, 36 spelling notes, 108 ayah links.

## Blockers

None for local use.

## Next action

Owner: on the Mac, Settings → Sync → Turn on sync on this device. Then open https://quran-class-mastery.vercel.app in Safari on the iPhone, add it to the Home Screen, paste the code in Settings → Sync, and follow the checklist in [approval-queue.md](approval-queue.md) item 3.

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private). `main` is the working app; merging into it publishes the hosted site. Branch off `main` for new work.
