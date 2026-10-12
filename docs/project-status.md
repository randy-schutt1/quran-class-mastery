# Project status

Last updated: 2026-10-11 (America/New_York).

**In hand, not merged:** the branch `learning-upgrades` (local only, cut from `main` at `a3448b6`) carries the fixes from the audit of 2026-10-11: a card saves what it is about to show before it shows it; reports tell met from recalled, first tries from repeats, and checked answers from marked and corrected ones; database calls have a time limit. Its record, with every check and what remains for the owner, is [learning-upgrades-run/completion-report.md](learning-upgrades-run/completion-report.md). Nothing was merged, published, uploaded or migrated, and the copy on port 3036 was not touched.

**Phase:** 0.10.0 is on `main` and published at https://quran-class-mastery.vercel.app since 2026-10-11: a lesson introduced before lessons were worked in steps can be worked in steps, by "Work this lesson in steps" on the lesson's page. No database change. **Status:** the live site answers as 0.10.0; its files and the browser tests against it were checked (log.md, 2026-10-11). The owner's own lesson laid out in steps has not been seen (known issue V10). The copy on http://localhost:3036 is still 0.9.0; bringing it up needs the owner's yes.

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
| M10 The owner's profile, opened with a passphrase (0.9.0) | Published 2026-10-11 | CHANGELOG 0.9.0, `supabase/README.md`, checks in `log.md` |
| M11 A lesson introduced earlier, worked in steps (0.10.0) | Published 2026-10-11 | CHANGELOG 0.10.0, checks in `log.md` |
| M12 First-response protection and honest reports | On the branch `learning-upgrades`, not merged | [learning-upgrades-run/](learning-upgrades-run/completion-report.md), CHANGELOG "Unreleased" |

## Completed

All P0 (FR01–FR14) and P1 (FR15–FR21) requirements, traced in [requirements-trace.md](requirements-trace.md). Typecheck, lint, 100 unit tests, production build, 53 browser tests, clean-clone build, private-content scans (0.1.0 to 0.6.1). For 0.7.0: FR22 to FR29, 222 unit tests and 77 browser tests in three configurations; numbers in `log.md`.

## Open

- **Owner:** choose a passphrase (Settings → Your profile, on a device that has the sync code), then open the profile on each other copy. Until then a copy shares progress only if it holds the sync code.
- Not seen on the real service: the sync code or a passphrase opening the new tables (known issue V9). First seen when the owner's device syncs under 0.9.0.
- Confirming translation links (approval queue item 11): possible on any device that has the code. 0 confirmed. Two-language exercises and the "notice the wording" card appear for a word once it has confirmed links.
- What Safari on the iPhone does with a stored PDF in the Library is not known (known issue L58). Needs the phone.
- 0.7.x and 0.8.0 have not run on a physical phone or across real days (known issues V7, V8).
- The ten choices the plan left open, taken as recommended (approval queue item 9).
- The Qur'an-wide links and their 32 rules are unreviewed (see [ayah-links.md](ayah-links.md)).
- Forge Portal: wired and working on this Mac; its two commits are not pushed to GitHub (the portal's branch has another session's unpushed work).
- Owner review of 1 held-back word, 36 spelling notes, 119 held ayah links (the queue, in risk order: [learning-upgrades-run/content-review-packet.md](learning-upgrades-run/content-review-packet.md)).
- The branch `learning-upgrades`: the owner's yes for a merge (which publishes), and the gates in [learning-upgrades-run/gates.md](learning-upgrades-run/gates.md).

## Blockers

None for local use.

## Next action

Owner:

1. On a device that already has your sync code (the one you have been studying on): Settings → Your profile → "Choose a passphrase". At least four words.
2. On every other copy (the Home Screen app, Safari on the phone, a browser on the Mac, http://localhost:3036): Settings → Your profile → type the passphrase → "Open my profile". What each copy had is added together.
3. If the Home Screen copy still shows the old exercises, swipe it closed and open it again; it then loads itself as the current version, once, with its progress kept.
4. Owner tools → Translation: confirm links, lesson by lesson (approval queue item 11). Two per word are enough.

What stays on each device: answers as typed, a session in progress, corrections made in Owner tools, and PDFs you add to the Library yourself.

## Resume notes for an agent

Read `log.md` (latest entry), this file and `git status`. If the branch `learning-upgrades` exists and is not merged, read `docs/learning-upgrades-run/checkpoint.md` first. The Path is read from the answer log (`src/domain/path.ts`); its numbers are in `src/domain/path-config.ts`. Never build a branch into `./out`: the owner's copy on port 3036 serves it. Build and test in a scratch copy (CLAUDE.md says how). The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The owner's translation and PDFs are never in Git or a published build: they go to private storage with `npm run files:upload` (the owner's yes each time) and are checked with `npm run files:check`. Browser tests that need them read with the files-only code in `.env.local`, never the sync code. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private). `main` is the working app; merging into it publishes the hosted site. Branch off `main` for new work.
