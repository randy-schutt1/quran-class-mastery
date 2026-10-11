# Project status

Last updated: 2026-10-11 (America/New_York).

**Phase:** 0.9.0 is built on the branch `profile` and **not published**: a profile the owner opens with a passphrase, carrying settings, notes and favourites as well as answers. It needs one database change first (`supabase/migrations/20261011150000_profile.sql`), which waits for the owner's yes, as does the merge (approval queue item 14). 0.8.1 is what is on `main` and live at https://quran-class-mastery.vercel.app since 2026-10-11. **Status:** the branch passes its checks against the in-process database and the stand-in (log.md, 2026-10-11); nothing of it has run against the real database. The copy on http://localhost:3036 is still the 0.5.0 build in `./out` and was not touched.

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
| M9 The owner's files on every device (0.8.0) | Published 2026-10-11 | CHANGELOG 0.8.0, `supabase/README.md`, checks in `log.md` |
| M10 The owner's profile, opened with a passphrase (0.9.0) | Built on `profile`; waits for the owner's yes | CHANGELOG 0.9.0, `supabase/README.md`, checks in `log.md` |

## Completed

All P0 (FR01–FR14) and P1 (FR15–FR21) requirements, traced in [requirements-trace.md](requirements-trace.md). Typecheck, lint, 100 unit tests, production build, 53 browser tests, clean-clone build, private-content scans (0.1.0 to 0.6.1). For 0.7.0: FR22 to FR29, 222 unit tests and 77 browser tests in three configurations; numbers in `log.md`.

## Open

- **Owner:** the profile (0.9.0) waits for a yes: approval queue item 14. Until it is published a device shares progress only if it holds the sync code (Settings → Sync).
- Confirming translation links (approval queue item 11): possible on any device that has the code. 0 confirmed. Two-language exercises and the "notice the wording" card appear for a word once it has confirmed links.
- What Safari on the iPhone does with a stored PDF in the Library is not known (known issue L58). Needs the phone.
- 0.7.x and 0.8.0 have not run on a physical phone or across real days (known issues V7, V8).
- The ten choices the plan left open, taken as recommended (approval queue item 9).
- The Qur'an-wide links and their 32 rules are unreviewed (see [ayah-links.md](ayah-links.md)).
- Forge Portal: wired and working on this Mac; its two commits are not pushed to GitHub (the portal's branch has another session's unpushed work).
- Owner review of 1 held-back word, 36 spelling notes, 108 ayah links.

## Blockers

None for local use.

## Next action

Owner:

1. Say yes or no to approval queue item 14: the database change for the profile, and the merge that publishes 0.9.0.
2. Once it is published: on a device that already has your sync code, Settings → Your profile → "Choose a passphrase" (at least four words). On every other copy (the Home Screen app, Safari on the phone, a browser on the Mac), Settings → Your profile → type it → "Open my profile".
3. On the iPhone, open the Home Screen copy. If it still shows the old exercises, swipe it closed and open it again; it then loads itself as the current version, once, with its progress kept.
4. Owner tools → Translation: confirm links, lesson by lesson (approval queue item 11). Two per word are enough.
5. Say whether the copy on this Mac (http://localhost:3036, still 0.5.0) should be brought up to the published version.

After 0.9.0 what stays on each device is: answers as typed, a session in progress, corrections made in Owner tools, and PDFs you add to the Library yourself.

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. The Path is read from the answer log (`src/domain/path.ts`); its numbers are in `src/domain/path-config.ts`. Never build a branch into `./out`: the owner's copy on port 3036 serves it. Build and test in a scratch copy (CLAUDE.md says how). The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The owner's translation and PDFs are never in Git or a published build: they go to private storage with `npm run files:upload` (the owner's yes each time) and are checked with `npm run files:check`. Browser tests that need them read with the files-only code in `.env.local`, never the sync code. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private). `main` is the working app; merging into it publishes the hosted site. Branch off `main` for new work.
