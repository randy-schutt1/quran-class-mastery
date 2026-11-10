# Project status

Last updated: 2026-11-09 (America/New_York).

**Published:** 0.14.0 is on `main` and live at https://quran-class-mastery.vercel.app since 2026-11-09, on the owner's "merge and deploy" ([pull request 17](https://github.com/randy-schutt1/quran-class-mastery/pull/17)), together with 0.13.0 ([pull request 15](https://github.com/randy-schutt1/quran-class-mastery/pull/15)). It brings the three Yaqeen Books lists: Parts IV and V of the Path, the verb-forms drill, the repeated ayahs in Translate, and the lists' data on workbook words (CHANGELOG 0.13.0 and 0.14.0).
- Checks on the live site:
  - `npm run scan:hosted` is clean: the course, the links and `repeated-ayahs.json` are identical to the repository's, and the translation is not on the host.
  - The three new browser tests pass against the live site in desktop Chromium and phone WebKit.
  - The whole `e2e:hosted` suite has not been run.
- Private storage, on the owner's "yes put in private storage":
  - The three PDFs and the refreshed translation-link proposals are uploaded.
  - The file list was recorded on the owner's "Use the keychain token". This network refuses Postgres connections, so the statement went to the Supabase Management API over HTTPS, with the CLI's own token read from the keychain and never printed.
  - `npm run files:check` passes: 14 of 14 objects are whole, and none is readable without a registered code.
  - The reference-PDF test passes against the live site: a device gets the five PDFs under 60 MB by itself. The mushaf and the Top 500 Words list come only on request.
- The copy on port 3036 serves 0.14.0 since 2026-11-10, on the owner's "Yes, update it". It was built from `main` at `3b174b7` in a scratch folder (build `mwavazam`), with `./out` replaced by `rsync -a --delete`. Its `health.json` reports 0.14.0, and its course is 2026.11.09-1.
- Review lists from the extraction, on this Mac only, are in `work/yaqeen/`: 45 words, 8 phrases and 9 letter clashes for a person to decide.

**Published:** 0.12.1 is on `main` since 2026-10-18, on the owner's "Merge and deploy" ([pull request 14](https://github.com/randy-schutt1/quran-class-mastery/pull/14)): a held Path step now always shows buttons, including "Meet N new words anyway" (CHANGELOG 0.12.1). The host reports the deployment complete; the live checks (`scan:hosted`, `e2e:hosted`) and a WebKit run are still to be done on the Mac. The copy on port 3036 is still at 0.12.0.

**On a branch:** 0.13.0 is built on `games-and-fixes` and is not merged or published: practice sizes of 25 to all, "also right" only for the same whole meaning, no explanations under "Correct", two games with one point total shown as levels, translating counted on Progress and in the weekly report, checks ended early keeping their answers, and sync no longer held back by a session left open (CHANGELOG 0.13.0). No database change, no upload. Merging, publishing and the copy on port 3036 wait for the owner.

**Published:** 0.12.0 is on `main` and published at https://quran-class-mastery.vercel.app since 2026-10-12, on the owner's "Merge and publish, and update the copy on port 3036" ([pull request 13](https://github.com/randy-schutt1/quran-class-mastery/pull/13)): translating whole ayahs, as a seventh stage of every step and as a section of its own (CHANGELOG 0.12.0). No database change, no upload. **Status:** the live site answers as 0.12.0; its files and the browser tests against it were checked (log.md, 2026-10-12). The copy on http://localhost:3036 was brought up to 0.12.0 the same day (build `mv5vtgi5`). Not seen: these cards on a physical phone or with the owner's own history.

**Before it:** 0.11.1 is on `main` and published at https://quran-class-mastery.vercel.app since 2026-10-12, on the owner's "Merge and publish" ([pull request 12](https://github.com/randy-schutt1/quran-class-mastery/pull/12)): the study cards cleaned up, a word shown in an ayah with its verse once its meaning is chosen, and the stage "In the Qur'an" made of ayah cards only (CHANGELOG 0.11.1). No database change, no upload. **Status:** the live site answers as 0.11.1; its files and the browser tests against it were checked (log.md, 2026-10-12). The copy on http://localhost:3036 was brought up to 0.11.1 the same morning, on the owner's "Yes, update the copy on port 3036" (build `mv5abx43`). Not seen: these cards on a physical phone or with the owner's own history.

**Before it:** 0.11.0 is on `main` and published at https://quran-class-mastery.vercel.app since 2026-10-12, on the owner's "Merge and publish" ([pull request 11](https://github.com/randy-schutt1/quran-class-mastery/pull/11)). It carries the fixes from the audit of 2026-10-11: a card saves what it is about to show before it shows it; reports tell met from recalled, first tries from repeats, and checked answers from marked and corrected ones; database calls have a time limit. The record of that run, with every check, is [learning-upgrades-run/completion-report.md](learning-upgrades-run/completion-report.md). No database change, no upload. **Status:** the live site answers as 0.11.0; its files and the browser tests against it were checked (log.md, 2026-10-12). Not seen: a physical iPhone, the live database with a request that is never answered, any result from real days of study (known issues V11 to V13). The copy on http://localhost:3036 was brought up to 0.11.0 the same morning, on the owner's "Yes, update the copy on port 3036" (build `mv530095`).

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
| M12 First-response protection and honest reports (0.11.0) | Published 2026-10-12 | [learning-upgrades-run/](learning-upgrades-run/completion-report.md), CHANGELOG 0.11.0, checks in `log.md` |
| M13 The study cards cleaned up; the ayah stage asks about ayahs only (0.11.1) | Published 2026-10-12 | CHANGELOG 0.11.1, checks in `log.md` |
| M14 Translating whole ayahs: a seventh stage and a section (0.12.0) | Published 2026-10-12 | CHANGELOG 0.12.0, checks in `log.md` |
| M15 A held step always has a way on (0.12.1) | Published 2026-10-18 | CHANGELOG 0.12.1, checks in `log.md` |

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
- From the audit of 2026-10-11, now that 0.11.0 is published: the gates in [learning-upgrades-run/gates.md](learning-upgrades-run/gates.md) (a qualified reader, rights, the iPhone, the four-week evaluation).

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

Read `log.md` (latest entry), this file and `git status`. The Path is read from the answer log (`src/domain/path.ts`); its numbers are in `src/domain/path-config.ts`. Never build a branch into `./out`: the owner's copy on port 3036 serves it. Build and test in a scratch copy (CLAUDE.md says how). The app's own data is in the browser, not the repository; do not reset or reseed a real profile. Re-run `npm run check` and `npx playwright test` before changing behaviour. After a deploy run `npm run scan:hosted` and `npm run e2e:hosted`. The owner's translation and PDFs are never in Git or a published build: they go to private storage with `npm run files:upload` (the owner's yes each time) and are checked with `npm run files:check`. Browser tests that need them read with the files-only code in `.env.local`, never the sync code. The schema tests in `tests/unit/cloud-schema.test.ts` must pass before any migration is applied; how to apply one is in `supabase/README.md`.

GitHub: https://github.com/randy-schutt1/quran-class-mastery (private). `main` is the working app; merging into it publishes the hosted site. Branch off `main` for new work.
