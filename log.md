# Work log

## 2026-10-09 — Preparation

Owner requested a new folder, duplicates of all Quran materials, build instructions for Claude, local-first unattended implementation, GitHub storage, and final-stage cloud approvals. Existing app and materials were inspected read-only. New root: /Users/randyschutt/projects/apps/quran-class-mastery.

Copied three course PDFs, one existing Quran reference PDF, the original content JSON, and a filtered private reference implementation. Source/copy hashes are recorded in private-materials/source-manifest.json. Content inventory: 35 lessons, 467 words, 232 examples; all inherit verified=true, not independently established here. Claude Code version observed: 2.1.294; official /goal documentation reviewed. GitHub authenticated account: randy-schutt1. Provisional app port: 3036, absent from observed launcher map; must recheck availability.

Status: preparation only. No Claude build has been launched by this preparation task. Append repo-creation and verification results after they run.

## Required build log format

Timestamp/timezone; milestone; files/features changed; command/check outcome; content counts; remaining blockers; next concrete action; commit. Keep entries factual and append-only. Save after each meaningful milestone, not only at the end.

## Preparation verification

Five original source files (four PDFs and one JSON pack) were copied and SHA-256 matched. Private reference copy contains 93 files and excludes browser profiles, real environment files, Git history and dependency/build output. All authored Markdown relative links resolve. The absent roadmap slot is part-1-l08. Goal text is 2,332 characters, within the documented 4,000-character limit.

## GitHub storage connected

Created private repository https://github.com/randy-schutt1/quran-class-mastery and pushed the safe 37-file planning baseline to main. Private materials/content/reference files are ignored and not tracked. No app build or Claude goal was launched.

## 2026-10-09 22:55 America/New_York — M0 content audit and M1 durable core

Branch `build/local-platform`. Stack decided: Next.js 16.4 static export (App Router, client shell), Dexie 4.4.6 over IndexedDB, ts-fsrs 5.4.2 (FSRS-6, MIT, fuzz off), zod 4, Tailwind 4, Vitest 5 with fake-indexeddb. Node v26.9.0.

Content audit (`npm run audit:content`, details in docs/content-audit.md): 5/5 source hashes match. Pack: 35 lessons, 467 words, 232 examples, no structural errors. Words: 408 pass the automated gloss + letter check, 59 compared by eye on rendered pages (58 agree, 1 discrepancy held back), 36 spelling notes, 0 owner-verified. Examples: 232/232 exact against api.quran.com Uthmani text; 372 of 480 highlighted-word links usable; 212 examples usable for context practice covering 291 words. Missing slot part-1-l08 is an explanatory addendum (PDF pp. 63-70), carried as a reference item.

Built: domain (types, pack parsing/diff, grading, FSRS wrapper with evidence counters, mastery stages, streaks, XP, planner, reports, active timer), storage (schema v1 -> v2 migration), services (atomic answer command, exam flow, sessions/ownership, plans, content import/edit/verify, backup/inspect/restore/merge/snapshot/reset, library, logs).

Checks: `npx vitest run` -> 5 files, 100 tests passed. `npx tsc --noEmit` clean. No UI yet. No private file tracked (checked `git ls-files`).

Next: app shell and screens (M1 UI, M2-M4), then PWA/offline and browser tests (M5).

## 2026-10-09 23:35 America/New_York — M1–M4 screens built, first full build

Added the app shell (bottom tabs, desktop rail, More sheet, global search, offline and update notices), onboarding with staged course import, Today, session runner (teach, flashcard, typed, multiple choice, context, production, exam with delayed results, summary), Path, Lesson, Practice, Words, Word, Progress, weekly report with CSV export, Study plan, Library with page viewer, Settings with backup/restore/snapshots/reset, Owner tools (course summary, review queue, edits, history, diagnostics, logs) and a health page. Local launcher `scripts/serve.mjs`, `start.sh`, generated service worker, artifact scanner, icons.

Checks: `npx tsc --noEmit` clean; `npx eslint` clean (0 errors, 0 warnings); `npx vitest run` 100/100; `npm run build` exported 16 routes, service worker precaches 128 files (2.22 MB); build scan and Git scan clean against 688 fingerprints from the private pack. First-run flow walked in a 390px browser against the real pack (import, Today, first session).

Next: Playwright flows (core, phone widths, WebKit, offline, restore), fix what they find.

## 2026-10-10 00:55 America/New_York — M5 verification and M6 handoff

Browser tests written and run; nine defects they exposed were fixed (session ownership lost on reload, exam corrections lagging, "Update now" inert on first install, route probes failing offline, 23px selects in WebKit, PDFs refused by WebKit as Blobs, file inputs exposed twice, mislabelled settings section, review dialog losing its confirmation). Real-course walkthrough added (skips without the private pack).

Final checks, all on this Mac (Apple M4, macOS 26.3.1, Node 26.9.0, Playwright 1.64.0, Chromium 1248, WebKit 27.2): `npx tsc --noEmit` clean; `npx eslint` 0 problems; `npx vitest run` 100/100; `npm run build` 16 routes, shell 128 files 2.23 MB, build scan clean; `npx playwright test` 53 passed, 1 skipped (keyboard test in WebKit), 0 failed, 6.5 min; clean clone `npm ci` + typecheck + tests + build passed with no env file and no private folders; `./start.sh` launched from /tmp; `npm audit --omit=dev` 0 vulnerabilities; Git scan clean (688 fingerprints).

Content counts unchanged from the audit: 467 words (466 usable, 1 held back, 36 spelling notes), 232 examples (all exact; 212 usable in context; 108 links held back), 35 lessons + 1 reference slot.

Observed limits: inline PDF frame blank in Playwright WebKit (renders at the linked page in full Chromium); 158 MB PDF stored in Chromium, refused in the WebKit session; Docker daemon not running so the Supabase SQL is unexecuted; Forge Portal repository on branch codex/forge-resource-os with uncommitted work, so not edited.

Prepared, not applied: vercel.json, .vercelignore, supabase/ migration and README, docs/forge snippets. Nothing deployed, no live database touched, no global setting changed, no install script approved.

Running: http://localhost:3036 via ./start.sh (node scripts/serve.mjs, 127.0.0.1). Restart with ./start.sh.

Remaining blockers for local use: none. Open external items: docs/approval-queue.md. Next action: owner review.

## 2026-10-10 08:20 America/New_York — 0.2.0: owner feedback

Owner asked for three changes. Done: (1) flashcards are two-sided cards that turn over and back (tap, Space or Enter); the answer is absent from the page until the first turn; (2) new "Words in ayahs" screen: an ayah opens when the first of its course words is introduced and lights up more words as they are learned; (3) the audited course is copied into `public/course/` at build time (gitignored) and installed automatically on first launch, and on this Mac the three reference PDFs under 60 MB are added to the Library in the background.

Not done, on purpose: the course text was not committed to GitHub (existing owner rule; hard to undo; listed as approval item 7). The 80% and 85% word-list PDFs were not transcribed into study content (no readable Arabic text layer).

Found and fixed while testing: the flip card's front was blank in WebKit (reverse-face hiding is unreliable inside a button there); now each face is hidden outright at the half-turn, and a test checks which face is painted.

Checks: `npx tsc --noEmit` clean; `npx eslint` 0 problems; `npx vitest run` 104/104 (6 files); `npm run build` 19 routes (16 screens plus the not-found page, health.json and the manifest), shell 136 files 3.11 MB including the course, build scan clean outside the built-in course; `npx playwright test` 57 passed, 1 skipped, 0 failed (6.7 min); Git scan clean. Real-course walkthrough: course present on first launch with no import (467 words, 35 lessons, 232 examples), 5 of 212 ayahs open after the first session, 3 PDFs in the Library without a manual step, offline session, full backup restore.

Running: http://localhost:3036 (same process; it serves the new build). A browser that already had the app open shows "An app update is ready".

Correction to the two entries above this one: they say the 0.1.0 build exported 16 routes. The build listed 18: 15 screens plus the not-found page, `health.json` and the manifest. The reports have been corrected.

## 2026-10-10 10:15 America/New_York — 0.2.1: published to Vercel, cloud schema applied

Owner asked: "let's deploy to vercel and add the supabase schema." Both done. Nothing in the app's behaviour changed.

Supabase. Before applying, read the current row level security and custom-schema guidance; it says never to keep a function that runs with its owner's rights in a schema the API exposes, so `is_owner()` now runs with the caller's rights (the allowlist policy already lets a user see their own row). Added `tests/unit/cloud-schema.test.ts`: the migration runs on an in-process Postgres 17 (PGlite 0.5.8) with Supabase's roles stubbed; 16 tests; five deliberately weakened copies of the schema each failed the suite. Applied to project "Personal Projects" (`brriajiqqbzyqjkxtotq`) in one transaction with `supabase db query --linked`, because that project's migration history belongs to several apps and `db push` will not run from here; recorded with `migration repair`. Then ran 13 access checks on the live database inside a statement that rolls itself back: all as intended, 0 rows left in all four tables, security advisor silent for the schema. Left locked: empty allowlist, schema not exposed through the API. No auth or API setting and no other schema was touched.

Vercel. New project `quran-class-mastery`, production https://quran-class-mastery.vercel.app, deployed from this Mac with the CLI. `vercel.json` now sets `"framework": null` and `npm run build:public`: a static build that cannot include the course, served from `out/` with the service worker. The CLI created `.env.local` with a short-lived token while linking; deleted, the app needs no env file. Checked on the live address: all 135 served files return 200, unknown paths 404, security headers and `noindex` present, `/course/*` absent, all 135 served files downloaded and scanned clean against 688 private-pack fingerprints, `health.json` reports 0.2.1.

Browser tests against the live address (`npm run e2e:hosted`; core, offline and layout in desktop Chromium, phone Chromium, phone WebKit): 35 passed, 4 skipped (the shell-update test in each configuration, which needs to rewrite the served file, and the WebKit keyboard test). Two things surfaced only on a real network, both in the tests rather than the app: the wait for the offline shell passed an async function to `page.waitForFunction`, which does not wait for its answer, so it never really waited (the live site installs all 134 files in about 4 s); and WebKit reports route prefetches cut off by a reload as page errors (shown not to occur when the page is left alone). Both fixed in the tests.

Checks on this Mac: `npx tsc --noEmit` clean; `npx eslint` 0 problems; `npx vitest run` 120/120 (7 files); `npx playwright test` 57 passed, 1 skipped, 0 failed (6.9 min); Git scan clean; local build rebuilt with the course, still served at http://localhost:3036.

Not done: Vercel is not connected to GitHub (deploy with `npm run deploy`); `main` not merged; no sign-in or sync code; nothing tested on a physical iPhone; the schema has not been used through the REST API by a real signed-in user. The phone copy has no course until the pack is imported or a backup that includes it is restored.

## 2026-10-10 11:20 America/New_York — 0.3.0: the course is fixed into the app

Owner, after hearing that the hosted copy needed a pack import: "I don't like that fact that I have to install a course pack." Of the two options offered by the owner (fix the "How to understand" booklet in, or build a new course pack from the folder plus a Quran text the owner would add), the owner recommended the first. Done.

Changed: the audited pack is now tracked as `course/pack.json` (SHA-256 `5d83d355…`, unchanged content) with `course/README.md`. `scripts/bundle-course.mjs` builds from it; `start.sh` watches it; `vercel.json` runs the normal build. The scanners now allow course text only in the course files and fail if it appears anywhere else. `npm run scan:hosted` checks that the course served by the host is byte-for-byte the tracked file. `CLAUDE.md`, README, approval queue (items 2 and 7 closed), known issues, security, QA checklist and decision log updated. No app code changed.

What is now where: the word lists and ayah examples are in the private GitHub repository and are served at https://quran-class-mastery.vercel.app to anyone who has the address (unlisted, `noindex`). The PDFs, the legacy pack and the reference code are not in the repository and not served (the private paths and the PDF name return 404 on the host).

Checks: `npx tsc --noEmit` clean; `npx eslint` 0 problems; `npx vitest run` 120/120; `npm run build` shell 136 files 3.11 MB, scan clean; `npx playwright test` 57 passed, 1 skipped, 0 failed (7.2 min); Git scan clean with the course only in `course/pack.json`. Live site after `npm run deploy`: 137 files downloaded, course identical to the tracked file, scan clean, `health.json` 0.3.0. `npm run e2e:hosted` (core, offline, layout in three configurations plus the real-course walkthrough in desktop Chromium): 36 passed, 5 skipped. One-off WebKit iPhone-profile check on the live site: 467 words on first launch with nothing to import, then an offline reload and a session start, 0 page errors.

Not done: sync (planned as a one-time sync code per device, since the owner wants no email or password; nothing built yet); physical iPhone test; merge to `main`; Vercel is not connected to GitHub.

## 2026-10-10 13:40 America/New_York — 0.4.0: sync with a one-time code, built and switched on

Owner, asked which sign-in sync should use: "It's only for me so we don't need the entire set up of email and password." Later: "go ahead and switch sync on."

Built: `src/services/cloud.ts` (the one outside connection), `src/services/sync.ts` (send what this device has, fetch what it lacks, rebuild schedules and day totals from the merged events), `SyncPanel` in Settings, background sync at launch, on reconnect and a few seconds after new answers. Local database schema 3 adds the list of events the database has confirmed. Reset unlinks a device; a restore makes the next sync read the whole cloud copy again. Plans that tie on start date are now chosen the same way everywhere. In-app privacy text updated to say what sync sends.

Database: `supabase/migrations/20261010130000_sync_code.sql` replaces the unused account-based tables with one hashed sync code in a single slot, append-only events and plans, and functions that run with the caller's rights. Applied to "Personal Projects" in one transaction after confirming the old tables were empty; recorded in the migration history.

Found while exposing the schema: this project keeps its real exposed-schema list on the `authenticator` role (eight entries, covering other apps), while the project setting listed only three. `quran_mastery` was appended to both; nothing was removed. Checked afterwards that every schema previously exposed still answers through the API. The project setting was changed through the management API using the Supabase CLI's saved sign-in from the keychain; the token was not printed or stored. Written up in `supabase/README.md`.

Builds: `.env.local` (ignored by Git) and two Vercel production variables hold the project address and the publishable key, both public values. Deployed as 0.4.0; `health.json` reports `sync-available`; the page may connect only to its own origin and that database address.

Checks:
- `npx tsc --noEmit` clean; `npx eslint` 0 problems; `npx vitest run` 133/133 (8 files), including 14 schema tests and 15 two-device sync tests on an in-process Postgres.
- `npx playwright test`: 63 passed, 1 skipped, 0 failed (8.1 min), including 3 two-device sync tests in desktop Chromium and phone-sized WebKit against a stand-in for the API. Two earlier full runs each had one failure, both test expectations that the change made out of date (the database version number; `health.json` reporting sync as available); corrected.
- Real database, rolled back: 15 access checks as the API's anonymous role, all as intended, 0 rows left.
- Real API with the public key: no code gets `owner: false` and zero counts; an unregistered code reads nothing and its upload is refused with 42501.
- Hosted app, real database, throwaway code: desktop Chromium studied 16 answers and turned sync on; a WebKit phone profile pasted the code and received 16 with identical schedules; it studied 8 more, which the first browser then fetched, again with identical schedules; a third browser with a different code was refused; 0 page errors. No typed answers were stored. The throwaway code and its 24 events and 2 plans were then deleted; the tables are empty and the slot is free.
- Live site after deploy: 135 files, course identical to `course/pack.json`, scan clean. `npm run e2e:hosted`: 36 passed, 5 skipped.

Not done: the owner has not turned sync on yet (Mac first, then paste the code on the phone); nothing tested on a physical iPhone; notes, favourites, settings and session summaries do not sync; `main` not merged; Vercel not connected to GitHub.

## 2026-10-10 12:20 America/New_York — merged into main

Owner: "merge it into main". Opened [pull request 1](https://github.com/randy-schutt1/quran-class-mastery/pull/1) from `build/local-platform` (14 commits, 158 files) and merged it with a merge commit (`b9cbbcb`). `main` had no commits of its own, so nothing conflicted. The feature branch is still on GitHub.

Correction to earlier entries: Vercel is connected to GitHub. Linking the project with the CLI connected it, and each push since has built a preview. The merge started a production build from `main`, ready in 21 s. Checked afterwards: 135 live files, course identical to `course/pack.json`, scan clean, `health.json` reports 0.4.0 and `sync-available`. A branch preview address answers with a redirect to Vercel's sign-in, so previews, which also contain the course, are not open to the public. Previews are built without the sync settings.

The time on the previous entry (13:40) was wrong; it was written at about 12:05.

Local checkout is now on `main`. The app at http://localhost:3036 is unchanged.

## 2026-10-10 12:45 America/New_York — Qur'an text and grammar file added (branch feature/quran-ayah-links)

Owner: "Let's add a quran to the folder" so that ayahs from the whole Qur'an can be linked to course words, then "download the standard text and root file."

Downloaded, as data only, into `quran/`: Tanzil's Uthmani text v1.1 (1,396,684 bytes, 6,236 ayahs, CC BY 3.0, verbatim only) and the word-by-word grammar file from github.com/mustafa0x/quran-morphology at commit 8f38b39 (6,322,866 bytes; a fork of the Quranic Arabic Corpus v0.4; the fork states no licence, the corpus is GPL). Checksums and sources are in `quran/sources.json`; `tests/unit/quran-sources.test.ts` fails if either file changes.

Checked on arrival: Tanzil's text and quran.com's `text_uthmani` are identical in 6,124 ayahs and differ in the other 112 only by where the opening basmala sits; the grammar file covers all 6,236 ayahs with 77,429 words; word counts agree with the text except at the 112 basmala openings and four ayahs that differ by one word. A first rough count, ignoring vowel marks: 337 of 467 course entries are spelled like a dictionary form in the grammar file, 52 like a word in the text, 78 neither. That overstates what can be linked safely.

Not done: nothing is linked, nothing in the app uses these files, and they are not in the build or on the hosted site. The scanner now accepts ayah text under `quran/`. Not merged, so nothing was published.

## 2026-10-10 14:15 America/New_York — 0.5.0: the whole Qur'an linked to the course (branch feature/quran-ayah-links)

Owner: "go through the entire Quran and wire the ayahs in."

Built `scripts/link-ayahs.mjs`. It reads the course, Tanzil's text and the grammar file, checks that the two describe the same words, and links each word to a course entry by phrase, written form or dictionary form, with verbs matched by root and pattern. Strict on vowels and doubled letters; conventions of writing evened out first. Thirty-two hand-written rules in `course/link-rules.json` cover words with several uses, each with its reason. Output `course/ayah-links.json` (703 KB), reproducible; a test fails if it is stale.

Result: 50,608 of 77,433 words are forms of a course entry (65.4%); 57,799 (74.7%) counting particles written onto words; 6,081 ayahs have at least one, 5,286 at least half, 218 every word. 465 of 467 entries linked; the two missing are verbs the grammar file does not record in that pattern. Four ayahs and two single words were left out because the text and the grammar file disagree on them.

How it was checked: every linked verb entry (181) read through against the verb it matched; every non-verb entry linked through a differently spelled dictionary form read through; entries drawing on more than one dictionary form read through, which led to seven of the rules (for example "except" also matching "if not", and the prophet Salih matching the ordinary word "righteous"). No link was checked ayah by ayah, and meaning in context was not checked at all.

Found on the way: the comparison with the pack's own 480 example links showed 15 that mark a different word (root differs), nine of them in use in practice. Eleven were held back with a note (four already were). Course version 2026.10.10-1; nothing deleted, no wording changed. All 232 example ayahs have the same wording as the Tanzil text.

App: Tanzil's text ships unchanged beside the links file (offline shell now 5.14 MB). New `src/domain/quran.ts` and `src/services/quran.ts`; Words in ayahs rebuilt over the whole text; a word's page lists its ayahs; words-in-ayahs practice draws on the ten shortest ayahs per word as well as the course's examples; Tanzil and the Quranic Arabic Corpus are credited where ayahs are shown.

Checks: `npx tsc --noEmit` clean; `npx eslint` 0 problems; `npx vitest run` 150/150 (10 files); `npm run build` scan clean. Browser results are in the next entry.

Not done: not merged, so not published. No link has been reviewed by a person.

## 2026-10-10 14:30 America/New_York — 0.5.0 browser checks

`npx playwright test`: 63 passed, 1 skipped, 0 failed (6.5 min), on the build with the Qur'an data. The real-course walkthrough now checks that after a first session Words in ayahs lists more than 50 ayahs of 6,236, that every ayah on screen is character for character an ayah of the Tanzil file, that a highlighted word leads only to an entry the learner has started, that Tanzil is credited, that more than 400 words can be asked in an ayah (it was 291), and that 119 example links are listed as held back.

One-off check in the WebKit phone profile with the real course at http://localhost:3036: after one session the screen showed 1,228 ayahs with at least one known word, 2 with half or more, 0 with every word; ready 134 ms after navigation; no horizontal overflow; no page errors. Screenshots in `evidence/screens/real/`.

Not run: the hosted tests, since this branch is not published.

## 2026-10-10 14:50 America/New_York — 0.5.0 merged and published

Owner: "merge it into main". [Pull request 2](https://github.com/randy-schutt1/quran-class-mastery/pull/2) merged with a merge commit (`a1dc40c`); its preview build had passed. Vercel built production from `main` in 28 s.

Checked on the live site: `health.json` reports 0.5.0; 136 files; the course (version 2026.10.10-1), the links file and the Qur'an text are each byte-for-byte the tracked files; no course text anywhere else, no PDF, no credential. `npm run e2e:hosted`: 36 passed, 5 skipped, including the real-course walkthrough of the new ayah screen against the live address.

A device that already has the app shows "An app update is ready". After updating, the next launch replaces the built-in course with version 2026.10.10-1; progress is not touched.

Still open: the owner has not turned sync on; nothing tested on a physical iPhone; the Qur'an-wide links and their rules are unreviewed.

## 2026-10-10 15:25 America/New_York — wired into the Forge Portal

Owner: "wire it into the Forge Portal."

State found: the portal's folder is on branch `codex/forge-resource-os`, four commits ahead of GitHub, with eleven uncommitted files from another session edited earlier today. None of that was changed, staged or pushed.

Done, as two commits on that branch in the portal's folder (`837832d`, `3517971`):
- `launcher.js`: `'quran-class-mastery'` → `apps/quran-class-mastery`, port 3036.
- `src/data/forges.js`: a card in the Ilm forge.
- `src/data/resources.js`: an entry in the Resource OS seed list, which is what the portal page now reads. That file had the other session's pending edit in it; only the new entry was committed and their edit is still uncommitted, unchanged.

The launcher job (`com.forge.portal.launcher`) was restarted so it reads the new entry; it now lists 41 projects.

Checked: with the app stopped, opened http://localhost:3010 in a fresh browser, found "Quran Class Mastery" under Personal Projects, pressed Launch, and the app answered on port 3036 a second later (version 0.5.0). The portal's own 46 tests passed on the change before it was applied. The app at http://localhost:3036 is now the copy the launcher started.

Not done: nothing was pushed to the portal's GitHub repository, so its hosted copy does not list the app. The hosted address of this app was left off the portal entries, since it is unlisted.

## 2026-10-10 16:00 America/New_York — 0.6.0: no offline shell; every opening loads from the server (branch load-from-server)

Owner, after an audit of every app they might keep on the phone: "For 99 names, quran class mastery, hifdh, and quran 85 mastery, make them "Every load from the server". Also ensure that they are always fresh." The audit had found this app could go stale: it looked for a new shell only on a full page load, and a found one waited for a tap on "Update now" or a full close. The agent had recommended keeping the offline shell and making it update itself; the owner chose to remove it.

Worked in a separate clone, because another session was committing in the project folder the same afternoon. Branch `load-from-server`, from `main` at `8fb5030`.

Changed:
- `scripts/build-sw.mjs` and `scripts/sw-template.js` are gone. `scripts/build-app.mjs` names each build, passes the name to `next build` and writes `out/version.json`, `out/build-info.json` (now with the list of exported files) and `out/sw.js`.
- `scripts/sw-retire.js` (copied to `out/sw.js`) has no fetch listener. It removes the `qcm-shell-*` caches and unregisters itself, taking over as an update did before: on "Update now" in the old copy, or once the app has been closed.
- `src/lib/keep-current.ts` and `AppShell`: on coming to the front the app asks for `/version.json` and loads itself again once when a newer build is published. It waits while the session screen is showing, a sync is running, a dialog is open, or text typed into a field is still on screen. The "An app update is ready / Update now" notice is removed.
- `AppShell` prefetches `/session/` once the app is up.
- Settings and Owner tools say what is true now; the offline notice reads "Offline. Keep the app open: study still works and saves on this device."
- `scripts/scan-hosted.mjs` takes the file list from `build-info.json` and fails if the host still serves a worker that stores or serves files. `vercel.json` serves `version.json` and `build-info.json` `no-store`, and turns off Vercel's preview build for this branch so that pushing it deploys nothing.
- `tests/e2e/offline.spec.ts` is replaced by `tests/e2e/updates.spec.ts`; `real-pack.spec.ts` now drops the connection with the app open instead of opening it offline. New `scripts/check-updates.mjs`.
- No change to the IndexedDB schema or to anything saved.

Found by testing, not by reading:
- With no shell and the network off, "Start today" did nothing in WebKit and fell to the browser's error page in Chromium, because the session screen had never been fetched. The five tabs worked, since links are fetched ahead of time. Hence the prefetch. With it, the tabs and a whole session work with the network off in both engines. Screens that were never opened (a word's page, Settings, the Library) can still fail to load until the connection is back.
- React keeps a field's default value in step with its value, so "has something been typed" cannot be read off the page; the app now remembers the last field typed into.
- Escape in a search field clears the field and leaves the dialog open. That was a fault in the new test, not in the app.

Checks, all in the clone:
- `npm run check`: typecheck, lint, 150 unit tests, build with a clean artifact scan.
- `npm run e2e` on ports 3056/3057: 63 passed, 1 skipped (the keyboard test that WebKit already skipped), in desktop Chromium, phone Chromium and phone WebKit. The first run had six failures: three were the Escape mistake above; one was the clone lacking the private PDFs, fixed by pointing it at the project's `private-materials` (read only, not committed); two WebKit tests and one more timed out while the Mac sat idle, one 60-second test taking 11.5 minutes. Run again with the Mac kept awake, all passed.
- `scripts/check-updates.mjs`, 29 of 29 in WebKit and in Chromium, with real builds: 0.5.0 built from `8fb5030` and this version built twice. A browser holding the 0.5.0 shell, the real course and an answer moved to this version by "Update now" from Today, by "Update now" from an open session (the same card was on screen afterwards), and by being closed and opened again. Each time the shell and its worker were gone, the 467 words and every event, schedule and session were as before, no page was blank, and the next build then arrived by itself on coming to the front. No request went to any other address.
- `scripts/scan-hosted.mjs` against the new build served locally: 139 of 139 files, clean.

Not checked: anything on an iPhone; a real coming-to-the-front (the page was sent the same event); the hosted site, because nothing is published.

Not done: not merged. Merging into `main` publishes the hosted site, and that waits for the owner's word for this app.

Next: the owner decides. To keep the offline shell instead, close the pull request; the decision log says what to restore.

## 2026-10-10 16:25 America/New_York — 0.6.0 merged and published; a fault found on the live site

Owner: "merge and publish all three, leave hifdh, add step 3". [Pull request 3](https://github.com/randy-schutt1/quran-class-mastery/pull/3) merged with a merge commit (`2930621`). Vercel built production from `main`; the new build answered at the live address about 30 seconds later.

Checked on the live site: the page is served `max-age=0, must-revalidate`; `/version.json` and `/build-info.json` `no-store`; `/sw.js` `no-cache`, and it is the short worker that only retires the old shell. `npm run scan:hosted`: 139 of 139 files, the course, links file and Qur'an text byte-for-byte the tracked files, clean.

`npm run e2e:hosted`: 33 passed, 5 skipped, **3 failed** — the same test in all three configurations: with the network off, the Path tab did not open. A probe of the live site showed that no tab and no session opened once the network was off, although all of them had on a local build. So 0.6.0's notice "Keep the app open: study still works" was true only for a session already on screen.

Cause, found by comparing what the two builds fetch: Vercel sets `NEXT_DEPLOYMENT_ID` during its build. With it, the files the router fetches ahead of time carry no build id, the router gets no vouching header from a static host, and it fetches only each route's outline, never the screen. Reproduced locally by building with the variable set: same files, same failure in WebKit and Chromium.

## 2026-10-10 16:40 America/New_York — 0.6.1: the hosted build fetches screens ahead again (branch fix/prefetch-on-vercel)

`scripts/build-app.mjs` removes `NEXT_DEPLOYMENT_ID` from the environment it gives `next build`, and stops the build if `out/__next._tree.txt` has no build id. `vercel.json` loses the entry that kept the earlier branch from being built.

Checked before merging: built locally with `NEXT_DEPLOYMENT_ID` set, as on Vercel — the export has its build id, no address carries `?dpl=`, and with the network off the Path, Words and Today tabs and "Start today" all open in WebKit and in Chromium. `npm run check` passes.

## 2026-10-10 17:05 America/New_York — 0.6.1 merged and published; live checks pass

[Pull request 4](https://github.com/randy-schutt1/quran-class-mastery/pull/4) merged with a merge commit (`1d8aebb`), under the owner's "merge and publish all three". Vercel's preview build of the branch had passed, which already showed that the export built there carries its build id, since the build now stops without one. Production answered with the new build about 35 seconds after the merge.

Checked on the live site:
- `health.json` reports 0.6.1. `/__next._tree.txt` carries its build id and no address carries `?dpl=`.
- A probe in WebKit and in Chromium at iPhone size: first launch, then the network turned off — the Path, Words and Today tabs and "Start today" all opened. No request went to any other address.
- `npm run scan:hosted`: 139 of 139 files; the course (version 2026.10.10-1), the links file and the Qur'an text byte-for-byte the tracked files; clean.
- `npm run e2e:hosted`: 36 passed, 5 skipped, none failed, in desktop Chromium, phone Chromium and phone WebKit.

A device that already has the app from 0.5.0 or earlier shows "An app update is ready" the next time the app is fully loaded. Tapping "Update now", or closing the app fully and opening it again, moves it to this version; after that an update needs nothing done.

Still open: nothing tested on a physical iPhone, including an update arriving by itself there. The app does not open without a connection (owner's decision). Screens that were never opened and are not one of the five tabs or the session may not load while the connection is down.

This entry is itself a push to `main`, so Vercel publishes once more with no change to the app; a copy left open loads itself again once when it next comes to the front.

## 2026-10-10 17:30 America/New_York — correction to the entry above

The last paragraph above was wrong as far as could be seen: ten minutes after that push, Vercel had made no new deployment. Production is still the build made from the 0.6.1 merge (`1d8aebb`, build `mv2uzret`), which is the code on `main` apart from this log. Why that push was not built is not known; the earlier log-only push the same day was. Nothing needs doing: the next push that Vercel builds publishes `main` as it then is.

## 2026-10-10 19:10 America/New_York — audit of the Path (no code changed)

Owner asked for an audit of the Path's difficulty, variety, repetition and progression, with a plan, and research into a source for the Sahih International translation. Result: `docs/path-audit-and-spec.md`. The running app was walked in a copy served on its own port with an empty browser profile; the owner's copy on 3036 and the cloud copy were not touched. Main finding: a 12-word lesson was marked covered and the next lesson opened after three sessions and about two and a half minutes, with one word missed three times.

## 2026-10-10 19:30 to 21:40 America/New_York — 0.7.0: the Path in steps (branch path/units-and-stages)

Owner's goal: "go until all updates and enhancements finish from the plan". All five phases of the plan were built. Not merged, not published; the published site is still 0.6.1 and `./out` (the copy on 3036) was never rebuilt.

**What was built**, by phase:

- 0, integrity: one schedule-moving answer per card per study day and no "Easy" on day one; one right answer in every choice; one card per spelling; a missed card returns at a distance; honest summary and points; backups and sync keep answers of a kind a copy does not know.
- 1 and 2, steps and exercises: `domain/path.ts` (the Path read from the answers), `domain/stages.ts`, `domain/cards.ts`, `domain/selection.ts`, `domain/formats.ts`, `domain/path-config.ts`; nine new exercise screens in `features/session/tasks2.tsx`; steps on the Path, lesson and Today screens and at the end of a session.
- 3, translation: `scripts/fetch-translation.mjs` (run: 6,236 ayahs, QuranEnc `english_saheeh` version 1.1.2, 1.07 MB, kept out of Git), `domain/alignment.ts`, `domain/bilingual.ts`, Owner tools → Translation, `scripts/translation-links.mjs`, the `QCM_BUNDLE_TRANSLATION=1` build switch.
- 4, across steps: lesson check, larger part checkpoint, weekly mix, reviews by how well a word is held, the "needs another approach" flag, two new measures on Progress.

**Decisions taken without asking**, because the goal said not to stop: the ten the plan left to the owner, each as the plan recommended (approval queue item 9). And: the translation was downloaded to this Mac (the plan named the source and the file) and deliberately left out of Git and of any build not asked to carry it.

**Checks, with their actual results**

- `npm run check` in a clean clone of the branch (no translation, no private folders): typecheck clean, lint clean, 193 unit tests passed and 1 skipped (it measures alignment and needs the translation), build 141 files 5.14 MB, scan clean.
- Unit tests in the project folder: 194 passed in 13 files (was 150 in 10).
- `npm run scan -- --git`: clean.
- Browser suite on the final build, in a scratch copy: 66 passed, 1 skipped (the keyboard-focus test in WebKit, as before), 0 failed, in desktop Chromium, phone Chromium and phone WebKit, 8.1 minutes. That includes the update test in WebKit (a newer build reaches an open copy once and never during a session) and a new test that walks a whole step and checks each exercise for phone fit, 44px targets, accessibility rules and Arabic markup.
- By hand, in a phone-sized browser on an empty profile: a whole step of the real course, including a wrong choice coming back, a missed typed answer returning as a choice and then typed, a missed word in the check, another look, the re-check, "This step is ready", and the next step opening.
- By hand, on a profile whose words were introduced the old way under 0.5.0: "Update now" moved it to the new build, the old shell was removed, 65 answers and 22 schedules were intact, the lesson introduced the old way stayed done, and the next lesson opened in steps.
- By hand, in a build carrying the translation: Owner tools → Translation proposed 60 links for the first lesson (the course meaning appears once in 33, not at all in 27); 33 were confirmed; the next step's ayah stage then showed the ayah whole, the verse with a gap, bracketed words greyed, the footnote mark and the credit. In a build without the translation the same card fell back to a plain typed card.
- Measured for Part I (`tests/unit/alignment.test.ts`): 90 words, 78 with a short ayah, 759 possible links; the course meaning appears once in 422, more than once in 6, not at all in 331; 61 words have at least one single-hit proposal.

**Found on the way and fixed**

- Building into `./out` would have replaced the owner's served copy with work in progress. Builds and browser tests were moved to a scratch copy. Now in CLAUDE.md.
- The project's own scan found course Arabic in the audit document and in a test (escapes in a tool call had landed as real letters). Removed; tests now build strings from code points. Now in CLAUDE.md. The earlier commits on this branch still hold the old lines; the pack itself is in the repository, so nothing new was exposed.
- Four verses of the translation nest one bracket inside another. The verse splitter assumed none; it now keeps a nested bracket inside its outer one, and a test checks that brackets always close.
- A miss could return right beside the second recall the stage had already planned for the word. The planned card is now moved to its distance and serves as the return.
- "Next" after a stage in a lesson opened for class went to the first lesson instead. It now goes on with the same step.
- Typed and self-graded ayah cards did not show the Tanzil credit. They do now.

**Not done, or not as the plan said**

- The Arabic comparison for written answers and the one in `scripts/link-ayahs.mjs` were not merged into one module.
- Candidate links are proposed in the app when the review screen is open, not written to a file by a script. The tracked file holds only confirmed links.
- No separate placement check for words introduced earlier; the lesson exam serves.
- A link whose wording differs from the course meaning can be confirmed by hand and is then used like any other; there is no separate "notice" card for it.
- Nothing ran on a phone, on the hosted site, across real days, or against the owner's own history.

**To try it without touching the copy you study in**

```bash
git switch path/units-and-stages
rsync -a --exclude node_modules --exclude .next --exclude out --exclude .git ./ /tmp/qcm-0.7.0/ && cp -cR node_modules /tmp/qcm-0.7.0/node_modules && (cd /tmp/qcm-0.7.0 && npm run build && node scripts/serve.mjs --port 3140)
```

Then open http://localhost:3140. It is a separate address, so it starts with an empty profile. `vercel.json` on this branch tells the host not to build it; that entry can go after merging.

Next: the owner decides (approval queue items 8 to 11).

## 2026-10-10 22:15 to 2026-10-11 01:10 America/New_York — 0.7.0, second pass: what the first pass left out of the plan

The first report said the plan was built and then listed four things done differently. The goal's own check ("go until all updates and enhancements finish from the plan") refused that, rightly. Those four were built, and then the plan was read again clause by clause against the code, which turned up more. Still on `path/units-and-stages`; not merged, not published; `./out` and the copy on 3036 untouched.

**The four named gaps**

- **Placement check.** Words introduced before steps were treated as ready. Now their readiness is unknown until the lesson's placement check has asked each once (typed, no hints, results at the end). Recalled words are confirmed in one go; only missed ones are shown again, then re-checked; after three sittings a word still missed is carried. It never locks anything, and a lesson check never waits on those words.
- **One Arabic comparison.** `src/lib/arabic-forms.mjs` now holds the linker's spelling code (moved unchanged) and the comparison a written answer is held to, which is built on it. `course/ayah-links.json` is byte for byte the same (sha256 17e74805…).
- **The "notice" card.** A link whose marked words are not the course meaning needs the reviewer to say which it is. "A different wording" is never asked or scored; it is shown as a note at the end of the In the Qur'an stage, saved as a card that was shown.
- **Proposals by script.** `npm run translation:align` writes them for the whole course by loading the app's own code; a translation build carries the file and the review screen uses it.

**Found by reading the plan again, and built**

Step check passes on the pass mark as well as every word typed (setting: Pass mark for checks). A word missed twice in a stage is carried into the next. Gap-fill in a different ayah, naming the word by its meaning; shorter ayahs first, longer once held; joined-on particles named. Choices harder after a first success, four options to six. Same-word cards four apart. Tiles for entries listed in parts. Feedback: what the picked word is, other words with the meaning, look-alikes side by side, mismatched pairs listed. Reviews by how well a word is held, in full: refresh shown, chosen, recalled; strengthening found or filled in turn; milestone recalled in the ayah where a link is confirmed; hints a tap further off. "Easy" not offered on day one. The look after a hard check goes as far as the Arabic. English to Arabic written when writing is on. Steps show Holding and needs-refresh. Progress → "Is the practice working?". A newer translation version keeps links on unchanged verses. `npm run translation:compare`. The translation credited on the sources line.

**Checks, with their actual results**

- Typecheck and lint: clean.
- Unit tests in the project folder: 222 passed in 14 files (was 194 in 13).
- `npm run check` in a clean clone of the branch (no translation, no private folders): typecheck and lint clean, 220 unit tests passed and 2 skipped (they need the translation), build 144 files 5.17 MB, scan clean.
- `node scripts/link-ayahs.mjs --check`: passes, links file unchanged. `npm run scan -- --git`: clean.
- Browser suite, final tree, build without the translation, in a scratch copy: 77 tests in three configurations (was 67): 73 passed, 4 skipped, 0 failed, 11.3 minutes. Skipped: the translation exercise test in each configuration (it needs a translation build) and the keyboard-focus test in WebKit, as before.
- Browser, build made with `QCM_BUNDLE_TRANSLATION=1` and the proposals file: `exercises.spec.ts` 9 of 9 on three runs in a row (desktop Chromium, phone Chromium, phone WebKit): the in-ayah recall and the notice card fit a phone, keep finger-sized controls and pass the accessibility checks; the note is saved as shown and unscored.
- By hand, phone-sized, same build: the review screen used the script's proposals; marking words the course does not list offered "Same meaning, other words" and "A different wording here"; a link marked the second way showed as a note with both wordings, credits and the Tanzil line, and saved as `teach` / `viewed` / unscored. The translation appears on the sources line.
- The shared Arabic comparison against the real course and text: all 400 one-word entries accepted as written and without marks; it merges exactly the 26 pairs of entries already known to share their letters and no others; of 13,486 linked words that the strict comparison says are the entry, the written-answer comparison accepts every one, where the fold used before would have refused 19.
- Proposals for the whole course: 466 entries, 445 with a short ayah, 4,185 proposals; the course meaning appears once in 2,521, more than once in 33, not at all in 1,631; 369 entries have at least one single-hit proposal. Part I matches the figures measured in the app before (759 / 422 / 6 / 331 / 61).
- Beside Tanzil's 2011 copy of Saheeh International, 6,236 ayahs: same wording 3,176; same words with other punctuation or capitals 1,947; at least one different word 1,113 (one or two words in 225). With everything in square brackets set aside: the same in 5,597 (89.8%).

**Faults found on the way and fixed**

- The built-word area of the letter-tile card had a label and no role. It had been in 0.7.0 since its first cut; no browser test reached that card until this pass.
- A footnote mark in a verse was a 29 by 24 pixel tap target. Found only on runs where the ayah picked had a footnote.
- The review screen showed the date of a decision in UTC, a day ahead in the evening.
- The "learned in steps" group in reports would have taken in any word shown again in another look. It now counts only words introduced by a step's first stage.
- A word shown again in another look counted toward the day's new-word limit.

**Decisions taken without asking** (decision log, 2026-10-10, last ten rows): how the pass mark applies to a re-check; that "tiles for multi-word entries" covers 41 of the 67 entries with a space in them; that the gap-fill in a different ayah names the word; that a link nobody has judged counts as a different wording; that the notice is saved as a shown card.

**Still not done, and why**

- A second, independent word-by-word source to support proposals (plan 6.6, step 4). The plan names none whose terms were checked and lists it as unresolved. Nothing was fetched for it.
- Asking QuranEnc and the publisher (plan 6.3). Only the owner can send that. The comparison above is there to bring to it.
- Nothing ran on a phone, on the hosted site, across real days, or against the owner's own history.

Next: the owner decides (approval queue items 8 to 11).

## 2026-10-11 07:55 to 08:20 America/New_York — 0.7.0 merged and published; live checks pass

The owner said "merge and publish" while the last four plan details were still being worked on. It was done at once, with the branch as it stood (every check in the entry above green); those four details go on afterwards on a new branch and are not published.

- The entry in `vercel.json` that kept the host from building the branch was removed and pushed. Vercel built a preview of the branch head (`fe41852`) and reported success, which also shows the export built there carries its build id, since the build stops without one.
- [Pull request 5](https://github.com/randy-schutt1/quran-class-mastery/pull/5) was squash-merged as `eb4df22`. A squash, so that the few course words that sat in two files in early commits of the branch are not in the history of `main`. The tree of `main` is the tree of the branch.
- Production answered as 0.7.0 (build `mv3rqwi8`) about 40 seconds after the merge.

Checked on the live site:

- `health.json` reports 0.7.0. `course/manifest.json`: 467 words, 35 lessons, 232 examples, and no translation. `course/translation-en.json` and `course/translation-candidates.json` answer 404. `version.json` is served `no-store`.
- `npm run scan:hosted`: 145 files; the course, the links file and the Qur'an text byte for byte the tracked files; clean.
- Browser tests against the live site (`core`, `updates`, `layout`, `real-pack`, `exercises`) in desktop Chromium, phone Chromium and phone WebKit: 45 passed, 8 skipped, 0 failed, 8.8 minutes. Skipped: the translation exercise test and the test that swaps builds, in each configuration (neither can run against the host), the reference-PDF test, and the keyboard-focus test in WebKit.

Not checked: a physical phone; a person studying in it; the owner's own history moving to it. Known issue V8 stands: take a backup in each copy before studying in 0.7.0.

Not touched: `./out` and the copy on port 3036 (still the 0.5.0 build); the cloud database (0.7.0 needs no change there).

This entry is itself a push to `main`. Whether Vercel builds it, and whether a copy held open on the live site then moves to the new build by itself, is being watched and is recorded in the next entry.

## 2026-10-11 08:15 America/New_York — a newer build reaching a copy held open on the live site: first observation

The push of the entry above was built by Vercel (build `mv3s6965` replaced `mv3rqwi8`). Two copies of the live site had been opened beforehand at phone size, one in WebKit (iPhone 14) and one in Chromium (Pixel 7), each past first launch with the course installed, and each was brought to the front a few seconds after the new build was announced.

- Before the new build: coming to the front loaded nothing again, in both.
- After it: each loaded itself again once, was not blank, showed Today, and still had its 467 words.
- Brought to the front a second time: Chromium did nothing more. **WebKit loaded itself again a second time.**

So the new build arrives by itself and nothing is lost, but in WebKit the first load after a deployment did not always bring the new build. Whether that is the host still answering with the old page for a few seconds after a deployment, or something in how WebKit loads the page again, is not known yet. This entry is another push to `main`; four copies are being watched through it, two of them brought to the front a minute after the new build is announced, with what the server sent for each load written down. The result goes in the next entry.

## 2026-10-11 08:25 America/New_York — the same, second observation: once, in all four copies

The push of the entry above was built too (build `mv3set8j`). Four copies were held open at phone size: WebKit and Chromium, each brought to the front as soon as the new build was announced and, in another copy, a minute later.

- All four loaded themselves again exactly once, and did nothing more when brought to the front a second time. Each showed Today afterwards.
- The page each of them received was the new one (status 200, the same new ETag, from the same Vercel region).

So the second load seen once in WebKit in the first observation did not happen again in four further copies. Taken together: in five copies watched through two deployments, the new build arrived by itself every time, nothing was lost and no page was blank; four loaded once and one loaded twice. The likeliest reading of the one is that its first load, three seconds after the build was announced, was still answered with the old page; that was not confirmed. The cost in that case is one more load the next time the app comes to the front, never during a session.

A guard for it is being added on the follow-up branch (before loading itself again, the app checks that the page the server now sends is a different build from the one running). It is not published.

This entry is one more push to `main`, with no change to the app.

## 2026-10-11 08:05 to 08:55 America/New_York — 0.7.1: the last four plan details (branch path/plan-remainder)

The goal's check listed four things the plan asked for that the published 0.7.0 does not do, or does differently. They are built here. Not merged and not published: the owner's "merge and publish" covered 0.7.0. `vercel.json` on this branch tells the host not to build it.

- **A second, independent source for proposed links.** QUL's word-by-word English can only be downloaded by a signed-in account and states no licence, so it was not used. The Quranic Arabic Corpus's own word-by-word English is in its author's public repository; it has exactly 77,429 lines, one for each word the project's grammar file counts, so it deals out to the words of each ayah with no guessing. Fetched at a pinned commit by `npm run wbw:fetch`, untracked. That repository states no licence (recorded in `quran/sources.json` and known issue L53).
- **Tiles for every multi-part entry:** all 66 usable entries with more than one word.
- **Stages 1 to 3 reopening** the day after a check under 60%.
- **Context-first recall at the milestone on every reviewed link**, by either route. The plan's row reads "where reviewed", and the owner's rule is that nothing uncertain is scored in a contextual exercise, so a word with no reviewed link is still met in an ayah first, unscored, and then recalled on its own. Approving the course's example links in Owner tools brings more words under it.

**Found on the way**

- The milestone recall "in the ayah" drew no ayah: the card showed the bare word. Its unit test had checked the card's fields; nothing had put it on screen. Fixed, and looked at in the browser: the ayah with the word marked, the verse with the gap, both credits; a wrong answer was followed by bare typed cards.
- The load guard described in the entry above is in this branch. The local update test (which changes only `version.json`, so the page still names the running scripts) passes in all three configurations: the copy waits its three looks and then loads itself again once.

**Checks, with their actual results**

- Typecheck and lint clean. Unit tests in the project folder: 226 passed. `node scripts/link-ayahs.mjs --check` passes with the links file unchanged. `npm run scan -- --git` clean.
- `npm run check` in a clean clone of the branch (no translation, no gloss file): 224 unit tests passed, 2 skipped; build 144 files 5.18 MB; scan clean.
- Browser suite on the final tree, build without the translation: 77 tests, 73 passed, 4 skipped, 0 failed, 11.3 minutes.
- Build with the translation and the glossed proposals: `exercises.spec.ts` 9 of 9 in the three configurations, on the final tree.
- `npm run translation:align` with the gloss: it is on all 4,185 proposals. Where the course meaning was found (2,554), a word of the gloss stands there too in 2,125. Where it was not (1,631), a word of the gloss stands somewhere in the verse in 1,067.
- By hand at phone size, translation build: the review screen shows each word's gloss and the source's credit; for a proposal where the course meaning is absent it marked the gloss's word in the verse and offered "Same meaning, other words", "A different wording here", "Mark other words" and "Reject".

**Not done:** nothing ran on a physical phone or across real days. The live site is 0.7.0; none of this is on it.

Next: the owner decides whether to merge and publish 0.7.1 (approval queue item 12).

## 2026-10-11 09:00 to 09:25 America/New_York — 0.7.1 merged and published; live checks pass

With 0.7.1 built and checked on its branch, the goal's check still held the plan unfinished, because none of it was on `main`. Publishing is the owner's to approve, so the owner was asked, and answered "Merge and publish".

- The entry in `vercel.json` that kept the host from building the branch was removed and pushed. Vercel built a preview of the branch head (`f9e61ce`) and reported success.
- [Pull request 6](https://github.com/randy-schutt1/quran-class-mastery/pull/6) was squash-merged as `8969e76`. The tree of `main` is the tree of the branch.
- Production answered as 0.7.1 (build `mv3u0f1d`) within a few minutes of the merge.

Checked on the live site:

- `health.json` reports 0.7.1. `course/manifest.json`: 467 words, 35 lessons, 232 examples, and no translation. `course/translation-en.json` and `course/translation-candidates.json` answer 404, so neither the translation nor any word-by-word gloss is on the host.
- `npm run scan:hosted`: 145 files; the course, the links file and the Qur'an text byte for byte the tracked files; clean.
- `npm run e2e:hosted` (now including `exercises`), desktop Chromium, phone Chromium and phone WebKit: first run 40 passed, 8 skipped, 5 failed. All five failures were in phone WebKit and were the connection dropping on this Mac partway through ("The Internet connection appears to be offline", "The network connection was lost"); in the one of them where a session was already open, the session itself carried on and only the lost requests were reported. Phone WebKit run again on its own: 14 passed, 3 skipped, 0 failed. So every test that can run against the host passes in all three configurations: 45 passed, 8 skipped.

One more unit test went in before the merge: the check an open copy makes before loading itself again (231 unit tests).

Not checked: a physical phone; a person studying in it; the owner's own history. Not touched: `./out` and the copy on port 3036; the cloud database.

This entry is a push to `main`. Four copies of the live site, now running 0.7.1 with its new guard, are held open through the deployment it causes; what they do is in the next entry.

## 2026-10-11 09:30 America/New_York — the update guard on the live site: once, in all four copies

The push of the entry above was built (build `mv3ulsdu` replaced `mv3u0f1d`). Four copies of the live site running 0.7.1 had been opened beforehand at phone size: WebKit and Chromium, each brought to the front as soon as the new build was announced and, in another copy, a minute later.

- All four loaded themselves again exactly once and did nothing more when brought to the front a second time. Each showed Today afterwards.
- The page each received was the new one (status 200, the same new ETag).

That is the published guard doing what it was added for, as far as four copies through one deployment can show. With the earlier observations: nine copies watched through three deployments, the new build arriving by itself every time, nothing lost, no blank page; the one double load was in 0.7.0, before the guard.

**State at the end of the goal.** Everything in `docs/path-audit-and-spec.md` is built, on `main`, and published as 0.7.1. Left for the owner, none of it build work: permission for the verse translation and for the word-by-word gloss (approval queue item 10, known issue L53); confirming translation links (item 11); the ten choices taken by default (item 9); a backup before studying; a look on the physical phone. This entry is one more push to `main`, with no change to the app.

## 2026-10-11 09:35 to 10:50 America/New_York — 0.8.0: the owner's files on every device (branch files/private-reach)

A new task, after the plan was finished. The owner: "I have personal-use permission for the material, not commercial", covering the verse translation and the course PDFs, and "I want both to stop being local: I want to use them on any device." Built on a branch. **Nothing in the cloud has been changed and nothing is published:** the migration is not applied, nothing is uploaded, and `vercel.json` on this branch tells the host not to build it.

**Asked first, in one go, and answered**

- How the files reach other devices: **private storage in the Supabase project, opened by the sync code**, not built into the hosted app. Put to the owner with what each exposes: the hosted app has no login, so anything built into it can be fetched by anyone who has the address; private storage hands a file only to a device with the code. A split (PDFs private, translation built in) was offered too.
- The word-by-word gloss: **positions only, no gloss text.**
- The 166 MB scanned mushaf, which no lesson or word links to (all 503 source-page links point at the workbook): **uploaded, fetched only when asked for.**

**What was built**

- `supabase/migrations/20261011120000_private_files.sql`: a private bucket `quran-mastery` with one read rule on `storage.objects` that names this bucket and asks `can_read_files()`; `link_decisions` (append-only, like review events); `file_list` (what the bucket holds); `file_reader` (room for one code that can read the files and nothing else). No existing table, function, rule or grant is touched.
- The app asks the database what is there (`files()`), fetches what the device lacks, checks every file against its SHA-256, keeps the translation and its proposals in a new browser table (`privateFiles`, database version 4) and the PDFs in the Library. On a device with no code it asks for nothing.
- Every build names the translation it accepts, by checksum (`translationPinned`); the text is in no published build. `QCM_BUNDLE_TRANSLATION=1` still builds it in for this Mac, is refused on a host, and `npm run scan:hosted` fails if a published copy has it.
- Decisions about translation links travel with sync: newest stands, one taken back is taken back everywhere.
- `scripts/private-files.mjs` (`npm run files:prepare | upload | check | reader`). `prepare` was run: 9 objects, 186.6 MB; 4,185 proposals with the gloss text removed from all of them, 3,192 keeping a place the gloss points at.
- The notice under Owner tools → Translation is replaced by one that says, for each case, what brings the translation. The Library has a "Your course PDFs" section. Settings → Sync says what the code now opens.
- CLAUDE.md, `quran/README.md`, `supabase/README.md`, known issues L26, L39, L40, L53 (and new L54 to L60), approval queue items 10, 11 and 13, the scan rules, the decision log, requirements FR30 to FR32.

**Found on the way**

- **Safari could not show a stored PDF at all.** In the browser tests' WebKit the Library's viewer logged "Refused to load blob:… because it does not appear in the frame-ancestors directive". A blob: address takes on its page's policy, and the app's header said no page may frame anything of it. The header is now `frame-ancestors 'self'`. The existing tests had not caught it because they looked only at the frame's address.
- **That WebKit then dies on any PDF in a frame**, the real workbook on a bare page with no policy included (`page.goto: Target page, context or browser has been closed`). So the tests open the viewer only in Chromium, and what Safari on the phone does with a stored PDF is still not known (known issue L58).
- A status role on a definition in Settings → Sync, which the accessibility check refuses. Found by the phone-size check on the new line there; fixed.
- The live project, read only: one sync code is registered, 30 answers and 1 plan are in the cloud copy, and the project has no storage bucket and 0 bytes of storage in use.
- Supabase's storage service passes the request's headers to row rules the way its REST API does (read in its public source, `pg-connection.ts`), and its endpoint accepts the `x-qcm-key` header from the live site's address (a preflight request to the real project). That the rule then lets the code through on the real service is **not yet seen**; `npm run files:check` shows it after the upload.

**Checks, with their actual results**

- Typecheck and lint clean. Unit tests: 275 passed (231 before). `npm run scan -- --git` clean.
- Twelve deliberately weakened copies of the migration: eleven make the suite fail; the twelfth (taking the check out of `push_decisions`) is not a weakening, since the table's own rule still refuses. Nine deliberately broken copies of the device code (no checksum check, the large file fetched by itself, a removed PDF coming back, asking with no code, another version of the translation accepted, a taken-back decision simply deleted, an older decision replacing a newer one, decisions fetched under an open session, a database without decisions failing the whole sync): all nine fail it.
- Browser suite on the final tree, in a scratch copy, desktop Chromium, phone Chromium and phone WebKit: 93 tests, 92 passed, 1 skipped (the keyboard test in WebKit, as before), 0 failed, 11.3 minutes. That includes the new `files.spec.ts` (invented PDFs through the stand-in storage: sync off, arriving, the large one on request, a source link opening the workbook, a second device, someone without the code) and `own-files.spec.ts` (the real course: the notice with sync off; two devices and the real translation through the stand-in, links confirmed on one and taken back on the other), each with the fit, finger-size and accessibility checks at phone size.
- A copy built with `QCM_BUNDLE_TRANSLATION=1`: `exercises.spec.ts` 9 of 9 in the three configurations. The published-copy scan refuses that build (2 problems, exit 1), and the build refuses the flag on a host (exit 1).
- `npm run check` in a clean clone of the branch (no translation, no gloss, no PDFs, no `.env.local`): 273 unit tests passed, 2 skipped; build 144 files, 5.20 MB, with no translation in it and `translationPinned` naming version 1.1.2; scan clean.
- The stand-in storage runs the real migration and hands a file over only when its rule shows the file to the caller. It is this project's approximation of Supabase's storage, not that service.

**Not done:** the migration, the bucket, the files-only code's registration, the upload, the merge. Nothing ran against the live site or on a physical phone. `./out` and the copy on port 3036 were not touched. The stale test server on port 3140 was stopped.

Next: the owner's yes for the database change and the upload (approval queue item 13), then `npm run files:check`, then the owner's word to merge, then `npm run scan:hosted` and `npm run e2e:hosted` with the translation and reference-PDF tests running, not skipped.

## 2026-10-11 10:50 to 10:56 America/New_York — the private files are in place on the live project

Asked, with what each step changes, the owner answered "Yes, all of it" (the migration, the files-only test code, the upload, the read-back) and "Yes, merge if the check passes".

- **Migration:** applied in one transaction with `supabase db query --linked -f` and recorded in the migration history (`20261011120000`). Read back afterwards: six tables in `quran_mastery`, each with row level security on and forced; twelve functions, none running with more rights than its caller; one rule on `storage.objects`, `quran_mastery_files_read`, for reading, for the anonymous role; one bucket in the project, `quran-mastery`, private. The 30 answers, the plan and the registered sync code are as they were. The exposed-schema list is unchanged.
- **Files-only test code:** registered, by its SHA-256.
- **Upload:** 9 objects, 186.6 MB, in 30 seconds; each recorded in `work/private-files/uploaded.json` as it went up; the database told the list last.
- **Read-back, `npm run files:check`, through the public API:** all 9 objects whole, each with the size and SHA-256 the list gives; nothing about the files from the database with no code or with a code never registered; nothing from the storage with no code (400), with a code never registered (400), from the public address (400); an empty listing with no code. So Supabase's storage service does pass the code in the request header to the rule, which until now had only been read in its source. Seen with the files-only code; the sync code itself opening the files on the real service is first seen when a linked device opens 0.8.0.

**The check failed the first time it was run, and the fault was in the check.** It printed two failures: "that list is the one prepared on this Mac", and the count of objects read back. Every object had in fact come back whole. The first compared the two lists as text, and the database hands a stored object back with its keys in its own order. The second counted the first failure as its own. Both are fixed in `scripts/private-files.mjs` (keys in one fixed order before comparing; the objects counted by themselves) and the check was run again: every line ok, exit 0. Nothing was changed in the cloud between the two runs.

`vercel.json` no longer tells the host not to build this branch. Next: merge pull request 7, then `npm run scan:hosted` and `npm run e2e:hosted` against the live site.

## 2026-10-11 10:56 to 11:10 America/New_York — 0.8.0 merged and published; live checks pass

The read-back having passed, and the owner having said "Yes, merge if the check passes":

- The host built a preview of the branch head (`9e89fb5`) and reported success.
- [Pull request 7](https://github.com/randy-schutt1/quran-class-mastery/pull/7) was squash-merged as `b35d646`. The tree of `main` is the tree of the branch.
- Production answered as 0.8.0 (build `mv3y6a2s`) about a minute and a half after the merge.

Checked on the live site:

- `health.json` reports 0.8.0. `course/manifest.json`: 467 words, 35 lessons, 232 examples, no translation built in, and `translationPinned` naming version 1.1.2 by its SHA-256. `course/translation-en.json` and `course/translation-candidates.json` answer 404. The page's header says `frame-ancestors 'self'`.
- `npm run scan:hosted`: 145 files; the course, the links file and the Qur'an text byte for byte the tracked files; neither the translation nor its proposals on the host; the build accepts the translation recorded in `quran/sources.json`; clean.
- `npm run e2e:hosted` (now including `own-files`), desktop Chromium, phone Chromium and phone WebKit: **52 passed, 8 skipped, 0 failed**, 8.2 minutes, in one run.
  - **The translation test ran and passed in all three** (it was skipped against the live site until now). The test's browser, with the files-only code and sync off, fetched the translation and its proposals from the real private storage; Owner tools → Translation showed the proposals; four were confirmed and one marked as a different wording; the Path then gave the recall in the ayah and the "notice the wording" card, both checked at phone size.
  - **The reference-PDF test ran and passed** (desktop Chromium, where it runs; also skipped against the live site until now): the workbook and the two word lists arrived in the Library from the real storage with nothing added by hand, the workbook with the size and SHA-256 the course records; the scanned mushaf was listed with Download; a word's source link and a lesson's source link each opened the workbook at its page.
  - The notice shown with sync off passed in all three, and that browser asked nothing of any address but the app's own.
  - The 8 skipped: the two-device test in `own-files` three times (it needs the stand-in database, since two real devices would need the real sync code); the newer-build test three times (it publishes builds); offline and backup with the real course once (written for the local build); the keyboard test in WebKit once.
- On the live database, through the public API: with no code, with a code never registered, and with the files-only code, `push_decisions` is refused (42501) and `pull_decisions`, `pull_events` and `summary` show nothing. Afterwards the database holds 0 decisions, 30 answers and 1 plan: nothing was added.

**Not seen, and why**

- **The sync code itself fetching the files, and a decision travelling between two real devices, on the live service.** Both need the owner's sync code, which no test holds on purpose. Both are covered against the real migration on the in-process database and, for two devices, in the browser through the stand-in with the real translation. They are first seen when the owner opens 0.8.0 on a linked device and confirms a link.
- A physical phone; what Safari does with a stored PDF (known issue L58); a person studying in it.

Not touched: `./out` and the copy on port 3036.

**State.** Both parts of the task are built, on `main`, and published as 0.8.0. Left for the owner, none of it build work: opening the app on each device (a new one needs the sync code pasted once); confirming translation links (approval queue item 11); a look at the Library on the iPhone. This entry is a push to `main` with no change to the app.

## 2026-10-11 11:15 to 12:05 America/New_York — 0.8.1: the citation line removed; an old installed copy moves over by itself; published

Owner: "These comments throughout the platform isn't needed. Remove them", quoting a card's line of lesson, source title, PDF page and printed page; and, in the same message, a request for a profile ("whenever I leave and come back then it's saved for me"), which is separate work on the branch `profile`. Asked what had prompted the second: "There's 2 different versions from when I log into the one on the browser and the one I saved on my iphone home screen. I assumed that whatever progressed that I made on my home screen bookmark would updated with all the additional exercises but at first glance it didn't."

**What was found**

- The cloud copy, read only: one sync code, 44 answers. 30 were made on 2026-10-10 between 18:39 and 18:43 in the exercise kinds that existed then; 14 on 2026-10-11 at 11:11 in the kinds 0.7.0 added. So at least one copy that holds the code was on a current build that morning.
- A copy saved to the Home Screen under 0.5.0 or earlier kept the app in the browser. `scripts/sw-retire.js`, published since 0.6.0, replaced that worker only on a tap on "Update now" in the old copy, or once every open copy had been closed. A Home Screen copy is brought back, not loaded, so it looks for the new worker only when iOS happens to load it afresh, and then it waited again. That fits what the owner described: old exercises on the Home Screen, new ones in the browser. It was not seen on the phone itself.
- The two copies also keep separate storage on an iPhone, so they share progress only if both hold the code. That is what the profile work is for.
- `./out` on this Mac is still the 0.5.0 build of 2026-10-10 14:22.

**Changed**

- `sourceLine()` and every use of it are gone: all study cards and the word page. The lesson page's "Source: PDF page …" became one link, "Open this lesson in the workbook". The Path's reading section keeps "Read it in the Library" without page numbers. Owner tools and the Library are unchanged.
- `scripts/sw-retire.js` calls `skipWaiting()` when it is installed. The old copy has always loaded itself again when a new worker takes control (every published version up to 0.5.0 has that handler), so it comes back from the server as the current version, once.
- `scripts/check-updates.mjs` now checks the move with nothing tapped: loaded again on Today, loaded again in a session, loaded again with the earlier worker waiting, and closed and opened again with the earlier worker waiting.

**Checks, with their actual results**

- `scripts/check-updates.mjs` with real builds (0.5.0 from `8fb5030`, this version twice): the first run failed one line in each browser, "coming to the front changes nothing in 0.5.0". The fault was in the check: it published the new build a moment after a page load, and the browser's own look for a newer worker, which follows every load, found it. With a pause before publishing: 37 of 37 in WebKit and 37 of 37 in Chromium. In every case the shell and its worker were gone, 467 words and every answer, schedule and session were as before, no page was blank, the same card was on screen after a move made mid-session, and the next build then arrived by itself.
- Browser suite, scratch copy, three configurations, on the tree with the citation line removed: 91 passed, 1 skipped, 1 failed. The failure was a test that read the removed line to tell which lesson a card came from; it now checks the word. On the final tree: **92 passed, 1 skipped (the keyboard test in WebKit, as before), 0 failed**, 11.4 minutes.
- `npm run check` on the final tree in the scratch copy: typecheck and lint clean, 275 unit tests, build, scan clean.

**Published**

- Asked, the owner answered "As soon as its checks pass" for the citation lines and, asked separately about the worker, "Yes, publish both now". [Pull request 8](https://github.com/randy-schutt1/quran-class-mastery/pull/8) was squash-merged as `53e1463`; the host's preview build had passed.
- Production answered as 0.8.1 (build `mv407toa`) about 40 seconds after the merge. The `sw.js` it serves is the new worker.
- `npm run scan:hosted`: 145 files; the course, the links file and the Qur'an text byte for byte the tracked files; neither the translation nor its proposals on the host; clean.
- `npm run e2e:hosted`, three configurations: **52 passed, 8 skipped, 0 failed**, 8.9 minutes. The 8 skipped are the same as for 0.8.0. The translation test and the reference-PDF test ran and passed; the latter now follows the lesson's link to the workbook and checks that a word's page names no page.

**Not done, not seen**

- A physical phone. Whether the owner's Home Screen copy has moved is for the owner to see: it moves the next time iOS loads it afresh, which closing it and opening it again forces.
- `./out` and the copy on port 3036 were not touched. The agent set out to build `main` into `./out` so that the Mac's copy would match, without having been asked; the command was declined, and `CLAUDE.md`, which 0.8.1 had told to do exactly that after every release, now says to ask first.

This entry is a push to `main` with no change to the app.

## 2026-10-11 11:45 to 12:50 America/New_York — 0.9.0 built on the branch `profile`: a passphrase opens the owner's profile; not applied, not published

Owner: "I need to start my own profile so that way whenever I leave and come back then it's saved for me. Can we do that through supabase. That way any update that happens then it'll remember my data". Asked how to get back into it on a device that does not know them yet, with what each choice exposes: "A passphrase I choose (Recommended)", over an email-and-password sign-in and over keeping the long sync code.

**What was already there, and what was missing**

- Answers, plans and translation-link decisions already went to the owner's database, for a device that held the sync code.
- A device that did not hold it opened on "Set up your study" as if new. The way back in was a 43-character code, to be copied from another device and pasted in Settings.
- Settings, set-up choices, lesson unlocks, notes, favourites and milestones stayed on the device they were made on.
- Today asked every device for a backup, though the owner had said earlier the same day that backups are not needed with the database connected.

**Built**

- `supabase/migrations/20261011150000_profile.sql`: `passphrase_keys` (the SHA-256 of the key a device makes from the passphrase), `profile_docs` (one row per small record, replaced by its newer version, never deleted), `holds_code`, `set_passphrase`, `push_docs`, `pull_docs`, `profile_state`, and `is_owner()` widened to accept the passphrase's key. Nothing removed; no function with more rights than its caller.
- `src/lib/passphrase.ts`: PBKDF2-SHA-256, 600,000 rounds, 32 bytes written like a sync code. Capitals, quote marks and spacing do not count. A new passphrase needs four words or twenty unbroken characters.
- `src/services/sync.ts`: `openProfile`, `startProfile`, `setPassphrase`; the small records fetched then sent in each sync, after answers; a database without the migration is tolerated.
- `src/services/profile-docs.ts`: what the records are, which version stands, and what is known to be in the database.
- Screens: "Already studying on another device?" at the top of the first screen; Settings → Your profile in place of "Sync between your devices"; a notice on Today for a device outside the profile, and none for one inside; "Your data" says what the profile holds. Library, Owner tools → Translation and Health speak of the profile.

**Found while building**

- The stand-in database handed a time back as a Date where the real API sends text, so the first run fetched no record at all and twelve tests failed. The stand-in now answers in JSON, as the API does.
- A milestone reached on two devices before either synced ended with a different time on each: the two versions had the same version time, so neither was sent on. A row put together from two versions now gets a time later than both.
- A new device that opened the profile before the device with the real choices had sent them would have put its untouched defaults in the profile first, and they would then have replaced the real choices. Choices still at their defaults are no longer sent. Found by reading the order of events; a test now fails without the fix.
- A browser test tapped a folded-away form shut again by tapping its heading twice, and another expected a count that the app had already fetched by itself. Both were faults in the tests.
- The full check failed once in the scratch copy: an unrelated unit test timed out at 20 seconds while another test run was using the machine. The build had therefore not been made, and the browser suite had started against the build before it; that run was stopped and thrown away.

**Checks, with their actual results**

- Typecheck and lint clean. Unit tests: 316 passed (275 before). `npm run scan -- --git` clean.
- Fourteen deliberately weakened copies of the migration (the hash readable by anyone, a key added or removed by anyone, the old passphrase left in place, the records readable, addable, replaceable or deletable by anyone, an older version replacing a newer, a clock that runs ahead, a function with its owner's rights, and others): thirteen make the tests fail. The fourteenth, taking the owner check out of `set_passphrase`, is not a weakening: the table's own rule still refuses.
- Browser suite, scratch copy, on the commit before the last fix (`aeee8ad`), desktop Chromium, phone Chromium and phone WebKit: 93 tests, **92 passed, 1 skipped (the keyboard test in WebKit, as before), 0 failed**, 14.9 minutes. `profile.spec.ts` in desktop Chromium and phone WebKit: a profile started with a passphrase and opened from a new device's first screen, with the history, a setting, a favourite and a note, and no set-up; a profile that began with a sync code given a passphrase; a device already in use joining with what it had; a stranger turned away three ways; the passphrase changed and the old one refused; the database out of reach. Each new screen passed the fit, finger-size and accessibility checks at phone size, and was looked at.

**Not done, not seen**

- The migration is **not applied**. Nothing of this has run against the real database or the live site. The real API's answers to the four new calls are known from its documentation and from the earlier functions behaving as the stand-in said, not from a call.
- The merge. The branch is pushed and a pull request is open.
- A physical phone; a phone's password store offering to keep the passphrase; whether an iPhone grants the request to keep the site's storage.
- `./out` and the copy on port 3036 were not touched.

Next: the owner's yes for the database change and the merge (approval queue item 14). Then the steps in `supabase/README.md`, "Putting the profile in place", the read-back, the merge, `npm run scan:hosted`, `npm run e2e:hosted` and `npm run files:check`.

## 2026-10-11 13:00 to 13:55 America/New_York — the profile's database change applied; 0.9.0 merged and published; live checks pass

Asked whether to change the database and publish, the owner first left it without a choice ("No preference"), which is not a yes for a change to the database, so the question was put again by itself: "Yes, apply and publish".

- **Final checks before the merge**, on the last commit of the branch (`e90e781`), in the scratch copy: `npm run check` (typecheck, lint, 316 unit tests, build, scan) and the browser suite in three configurations, **92 passed, 1 skipped (the keyboard test in WebKit), 0 failed**, 14.6 minutes.
- **The real database, read only, before:** `is_owner()` exactly as the second migration wrote it; no table or function with one of the new names; 1 code, 44 answers (last arrival number 73), 1 plan, 0 decisions, 1 file list, 1 files-only code, 9 stored files, 1 storage rule; the API's role has `safeupdate` loaded, which refuses a delete with no condition (the one delete in the migration's functions has one).
- **Migration:** applied in one transaction with `supabase db query --linked -f` and recorded as `20261011150000`. Read back: eight tables in `quran_mastery`, each with row level security on and forced; seventeen functions, none with more rights than its caller, callable by the anonymous role only; the grants on the two new tables as written; `passphrase_keys` and `profile_docs` empty; every count above, the code's hash and the exposed-schema list unchanged.
- **Through the public API**, as no code, a code never registered, and the files-only code: `profile_state` all false; `summary` zeros; `pull_docs` nothing; `push_docs` and `set_passphrase` refused (42501); `passphrase_keys` and `profile_docs` read directly give no rows, and adding to either is refused (42501). The two tables were still empty afterwards. So the API serves the new functions and the rules hold for everyone who is not the owner.
- `npm run files:check`: every line ok.
- **Merge:** the host's preview had passed; [pull request 9](https://github.com/randy-schutt1/quran-class-mastery/pull/9) was squash-merged as `0c7b0e3`. Production answered as 0.9.0 (build `mv43ufn2`) about three minutes later.
- `npm run scan:hosted`: clean. `npm run e2e:hosted`, three configurations: **52 passed, 8 skipped, 0 failed**, 9.9 minutes; the 8 are the same as before. The test of a device that has not opened the profile passed in all three with the new wording, and that browser asked nothing of any address but the app's own.

**A code shown that should not have been, and replaced.** In the first run of the direct-table checks a header was spliced into another header's value. The API answered "invalid schema" and quoted the value back, files-only code included, into this session's output. The code reads the owner's files and nothing else, and went only to the owner's own project. The check was run again with the headers passed separately and printing counts only. Told, the owner said "Yes, replace it": the old code was taken out of `.env.local`, `npm run files:reader` made a new one, its checksum replaced the old one in `file_reader`, and then the old code got `false` from `can_read_files` and no list from `files`, and `npm run files:check` passed in full with the new one (9 of 9 objects, 186.6 MB). `CLAUDE.md` now says how to call the API by hand without this happening.

**The copy on this Mac.** Asked, the owner said "Yes, update it", and after 0.9.0 was live, asked again for that version, "Yes, update it to 0.9.0". Each time the published `main` was built in a scratch folder and its `out` copied over `./out`; port 3036 answered as 0.8.1 and then as 0.9.0 (build `mv44d131`). A clean headless browser opened it: the first screen offers the profile, the health page says 0.9.0, no errors, and nothing asked of any other address. The 0.5.0 `out` that was there is kept in the session's scratch folder only; it can be built again from `8fb5030`. Two commands for this were declined along the way (once before the owner had been asked, once in a form that began by deleting a scratch folder); neither was run again as it stood.

**Not seen, and why**

- **The sync code, or a passphrase's key, opening the new tables on the real service.** No test holds either, on purpose. At the time of writing no device had synced under 0.9.0: `profile_docs` held 0 rows and `passphrase_keys` 0. It is first seen when the owner opens a copy that has the code, and when the owner chooses a passphrase.
- The live site in the session's own browser: opening it there was refused, so the live screens were seen only through the browser tests.
- A physical phone; the Home Screen copy moving off 0.5.0; a phone's password store offering to keep the passphrase.

**State.** The citation lines are gone (0.8.1), an old installed copy moves over by itself (0.8.1), and the profile is live (0.9.0). Left for the owner: choose a passphrase on a device that has the sync code, then open the profile on each other copy. This entry is a push to `main` with no change to the app.

## 2026-10-11 14:30 to 15:35 America/New_York — a lesson introduced before steps can be worked in steps; on a branch, not merged

The owner: "I started before the massive update. Why didn't the update backfill from the demonstrative pronouns? ... my version shows the old version only for demonstrative pronoun."

**Audit, from the code and a test** (`src/domain/path.ts`, `src/features/session-start.ts`, `tests/unit/path.test.ts` "until it is chosen")

- 0.7.0 did not put words introduced before it into steps on purpose (decision D10): it built one "Introduced earlier" row per lesson, every stage marked done, ready, with one placement check.
- Such a lesson offered: the placement check (each word once, typed), another look and a re-check for what it missed, the lesson's quizzes, and the words' ordinary reviews. Passing the check changes the row's label to "Confirmed" and lets the lesson count for the "lesson ready" milestone; failing it carries the missed words into later sessions. Neither opens or locks anything.
- No route reached the six stages for those words: `stageOf` returned nothing for such a row for any stage but the placement check and the look after it. The word bank and "find it in an ayah" could turn up one card at a time in the weekly mix or as review cards inside another step's stages, never as a stage of these words.
- "Holding" on that row means four in five of its words have been recalled on a later day. It is a label; it holds nothing back.

**Built** (branch `work-earlier-lesson-in-steps`)

- "Work this lesson in steps" under the placement check. It lays the lesson out in steps without saving anything; the first card answered in Step 1 makes it so on every device.
- The choice is read from the answers: a lesson is worked in steps once a step of it holds a word that was on a schedule before the step's first answer. No new task type, skill, field or table.
- Steps made only of words met before lock no later lesson and are held by no limit on new words. Schedules are not rewritten; Meet moves none.

**Checks, with their actual results**

- Typecheck and lint clean. Unit tests: 324 passed (316 before). `npm run scan -- --git` clean. Nothing Arabic-related was touched, so the ayah-link check was not run.
- Five deliberately weakened copies of `path.ts` (the next lesson reading the strict "ready"; holds applied to such a step; the "earlier" row kept; the look-ahead ignored): each makes at least one new test fail. The first try at the holds case failed nothing, so a test was added for it.
- Browser suite, scratch copy, three configurations: 96 tests, **95 passed, 1 skipped (the keyboard test in WebKit, as before), 0 failed**, 16.3 minutes. The new test passed in desktop Chromium, phone Chromium and phone WebKit; its screens (the choice, the lesson laid out, the reading card, the lesson after step 1) were looked at.

**Not done, not seen**

- Not merged, not published. `./out` and the copy on port 3036 were not touched. The version number is not changed; it is set at the merge.
- The owner's own lesson and history: not opened. The tests use the synthetic course with answers given the old way.
- A physical phone.

Next: the owner's yes for the merge.

## 2026-10-11 15:40 to 16:25 America/New_York — 0.10.0 merged and published; live checks pass

The owner, shown the pull request: "Merge and publish".

- The version was set to 0.10.0 on the branch. On that commit, in the scratch copy: `npm run check` passed (typecheck, lint, unit tests, build, scan), and the new browser test passed again in the three configurations. The whole browser suite was not run again after the version change; it had passed on the commit before it (95 passed, 1 skipped, 0 failed). In the scratch copy 2 unit tests are skipped because the copy leaves out the private files; in the repository all 324 run and pass.
- [Pull request 10](https://github.com/randy-schutt1/quran-class-mastery/pull/10) was squash-merged as `6c971d2`. The host's preview check showed as passed; whether that was the last commit's preview or the one before it was not told apart.
- Production answered as 0.10.0 (build `mv47mcwy`) within a few minutes.
- `npm run scan:hosted`: clean. `npm run e2e:hosted`, three configurations: **55 passed, 8 skipped, 0 failed**, 11.6 minutes; the 8 are the same as before, and the 3 more passed are the new test, against the live site.
- No database change, no upload.

**Not done, not seen**

- The copy on port 3036 is still 0.9.0; `./out` was not touched. Updating it needs the owner's yes for this version.
- The owner's own lesson laid out in steps, on the owner's devices (known issue V10). A physical phone.

Next, for the owner: open the first lesson on the Path and choose "Work this lesson in steps" under the placement check.

## 2026-10-11 21:30 to 23:55 America/New_York — the audit's fixes, on a branch; not merged

The owner pasted a goal: carry the audit of 2026-10-11 through as one local run, from a packet of six files (their checksums matched its manifest). The record of the run, criterion by criterion, is `docs/learning-upgrades-run/`.

**Before any change**

- `main` at `a3448b6`, 0.10.0, clean. Port 3036 answering as 0.9.0. New branch `learning-upgrades`.
- Scratch copy: typecheck and lint clean, 324 unit tests, build of 143 files, scan clean.
- The audit's defects reproduced on that build with a throwaway browser script: a wrong typed answer, Check, reload, the answer typed in, saved `correct, unaided` with "Unaided correct 1" on the summary; a hint lost by a reload; "show me" then ending the session leaving no answer; a Meet stage giving "first recall attempt" with no recall and "5 of 6" under "First tries only".

**Built**

- A card saves what it is about to show before it shows it, in every exercise, and is drawn from that record (`src/domain/evidence.ts`, `saveCheckpoint` in `src/services/study.ts`, `useGuard` in the tasks). Ending a session with an answer or a hint on screen saves that card as it stood.
- Reports: met apart from recall started; first tries apart from repeats; no day before the start missed or planned; recall after a gap split into checked, marked by the learner and corrected by hand, leaving out answers given with the word seen the same day or within twelve hours; Words in ayahs without "You know", with one stated count over the whole text.
- A 20-second limit on a database call and a 30-second limit on a silent download, with "did not answer in time" as its own state. The profile panel shows saved here, confirmed, waiting and device-only apart.
- Today with one next action; Progress with eight sections folded.
- `course/ayah-links.json` remade by its script for six added counts. Compared before and after: links, entries and sources identical.
- The gate for reviewed teaching content, unused, and five packets for review.

**Found on the way, and fixed**

- A written-Arabic card in an ayah with no way on, when the word as listed stood one letter from its form there.
- First tries and repeats told apart by time alone. A browser test with a fixed clock gave every answer the same instant, and a missed card was counted as a repeat. Now read from the card.
- Three screens off the side of a phone at twice the text size, in WebKit only: Today's "Change plan", the Path's stage dots, the weekly report's tables.
- Marking a restored card on its row could lose a race with a quick Continue and then report a conflict that was not one. The answer is now told directly.
- Ending a session could fail to save and say nothing. Both "end" buttons now report it.

**Checks, with their actual results**

- All in a scratch copy with an env file that names only the local stand-in service; disposable browser profiles; the synthetic course, and the built-in course where a test needs it.
- Final tree: typecheck and lint clean. Unit tests: **389 passed** (324 before), 0 failed. Build `mv4nucum`, 142 files, 5.29 MB, scan clean. `npm run scan -- --git` clean. `node scripts/link-ayahs.mjs --check` passes.
- Browser suite, three configurations, 140 tests. First whole run on the final build: 138 passed, 1 skipped (the keyboard test in WebKit, as before), **1 failed**: the new real-course reload test in phone WebKit, which looked once for the summary's "next" block and stopped early. The test now waits; it then passed 9 of 9 (three times in each configuration). The whole suite again on the same build: **139 passed, 1 skipped, 0 failed**, 23.5 minutes.
- A second scratch copy built with `QCM_BUNDLE_TRANSLATION=1`: `exercises.spec.ts` 12 of 12 in the three configurations.
- Nineteen deliberate breaks of the new rules: eighteen caught by a test; one removed a second safeguard for the same thing and changed nothing until the first was removed too.
- A unit run made while a browser run had the machine failed once on time (an existing test, 20.4 s against 20 s). Nothing was changed for it; idle, the same tree passed twice.
- Looked at: the restored typed card, the "not saved, so not checked yet" notice, Progress after a Meet stage, Words in ayahs with its count, Today at desktop width, and the final build running at http://localhost:3056.

**Not done, not seen**

- Not merged, not pushed, not published. No migration, no upload, no key made or changed. `./out` and the copy on port 3036 were not touched; `main` is where it was.
- No teaching content was written and none is active. The audit's largest finding, that the app does not teach grammar or measure understanding of an unseen phrase, is still open and waits on a qualified reader.
- A physical iPhone. The live database with a request that is never answered. Any result from real days of study.
- `scripts/check-updates.mjs` with a real 0.5.0 build: nothing in the update path changed.

Next, for the owner: read `docs/learning-upgrades-run/completion-report.md`, look at the running copy it names, and say whether to merge.

## 2026-10-12, about 05:10 to 06:10 America/New_York — 0.11.0 merged and published; live checks pass; the Mac's copy updated

The owner, shown the completion report of the learning upgrades run: "Merge and publish".

- The version was set to 0.11.0 on the branch (`24b31eb`). On that commit, in the scratch copy: `npm run check` passed (typecheck, lint, 389 unit tests, build `mv51lyjq` of 142 files, scan clean), and the whole browser suite was run again: 140 tests, **139 passed, 1 skipped, 0 failed**, 23.5 minutes. The skip is the keyboard focus test in WebKit, as always. In the repository: `npm run scan -- --git` clean, `node scripts/link-ayahs.mjs --check` matches.
- The branch was pushed for the first time and [pull request 11](https://github.com/randy-schutt1/quran-class-mastery/pull/11) opened. The host's preview build of `24b31eb` passed. It was squash-merged as `eaaed67`; `main` and the branch hold the same tree.
- Production answered as 0.10.0 before the merge and as 0.11.0 (build `mv52otdi`) under two minutes after it.
- `npm run scan:hosted`: clean. The live course files are identical to the repository's, the translation and its proposals are not on the host, and the build accepts translation version 1.1.2.
- `npm run e2e:hosted`, three configurations: **61 passed, 8 skipped, 0 failed**, 13.7 minutes. The 8 are the same as for 0.10.0. The 6 more passed are two new tests in each configuration, against the live site: the real-course test (each kind of exercise reloaded after its feedback and found as it was) and the test at twice the text size. The translation test and the reference-PDF test ran and passed, with the files-only code.
- No database change, no upload, no key made or changed.

**The copy on this Mac.** The report asked about it as a separate question, and the owner answered: "Yes, update the copy on port 3036". The published `main` (`eaaed67`) was put in a scratch folder with `git archive`, built there with the Mac's own settings file (build `mv530095`, 142 files, scan clean), and its `out` copied over `./out`. The same server process answers as 0.11.0. A clean headless Chromium and WebKit opened it: the set-up screen offers the profile, the health page says 0.11.0, no errors, no service worker, nothing in cache storage, and nothing asked of any address but its own. The 0.9.0 `out` that was there is kept in the session's scratch folder only. One command for this was declined (it began by deleting a scratch folder) and was not run again in that form.

**Not done, not seen**

- A physical iPhone (gate G03; the device packet's sections A and B can now be done, since the phone gets 0.11.0). The live database with a request that is never answered. Any result from real days of study.
- The owner's own history under 0.11.0: no test holds the passphrase or the sync code, on purpose. The Progress figures for the same history will read differently (known issue L72).
- `scripts/check-updates.mjs` with a real 0.5.0 build: nothing in the update path changed.
- No teaching content. Gates G01, G02 and G04 are as they were.

Next, for the owner: on the phone, bring the app to the front and look at Settings for 0.11.0; then `docs/approval-queue.md` items 14 to 17.

## 2026-10-12, about 06:35 to 08:35 America/New_York — the study cards cleaned up, on a branch; not merged

Four messages from the owner, each with changes to the cards. All on the branch `card-cleanup`, cut from `main` at `b368309` (0.11.0). Local only.

**Built**

- The met-word card's heading is "A word you have met. Read it again." "Why this card?" and its panel are gone from every card.
- Choose the meaning: after the choice, right or wrong, the word is shown marked in one ayah, with that verse of the translation and the ayah's place. The line about what the schedule counts is gone. Which ayah is `ayahToRead` (`src/domain/cards.ts`): a link the owner confirmed first, then the course's own example, then the shortest ayah where the word stands plain; the same one each time.
- Every ayah box on a card reads ayah, verse, place. The source line ("text: Tanzil Project… not checked by a person") and the credit line under a verse are gone from cards. The place links to the ayah on tanzil.net; Tanzil and the translation stay credited by name on Words in ayahs and in Settings.
- A card that asks what a word means shows the verse only once it is answered (or, on a confirmed link, with its words left out, as before). Find-the-word and fill-the-gap show it from the start. The owner did not ask for this split; it is there because the verse contains the answer.
- Fill in the blank: the note "Shown is your course's meaning…" is gone.
- "I am stuck" is "Stuck?", "I don't know, show me" is "Reveal", on one line on a typed card.
- The stage "In the Qur'an" is made of ayah cards only: no later-day warm-up recall, no carried word, no typed recall of earlier words. Mixed practice opens with the first two. Earlier words come as find-the-word cards. A step word with no ayah (15 of 466 in the built-in course, counted from the course and links files) keeps one typed card, because the Path counts the stage done only when every word has an answer in it; that rule was not changed.

**Found on the way**

- "Reveal" measured 42px wide in WebKit; the layout tests failed on it in five places. The quiet text buttons on a card now have a minimum width as well as a minimum height.
- Two new tests had faults of their own before they passed: one expected an ayah for every word of the synthetic course (every other word has one), one opened Practice before the ended session had been saved.

**Checks, on the last commit (`4e4819d`), in the scratch copies**

- Typecheck and lint clean. Unit tests: 22 files, **397 passed**, 0 failed (389 before; 8 new: 7 for the ayah a word is shown in, 1 for the ayah-only stage). The new stage test was run with typed reviews put back, and with the warm-up put back: it failed each time.
- Build `mv56vch0`, 142 files, 5.29 MB, scan clean. `npm run scan -- --git` clean.
- Whole browser suite, three configurations: 146 tests, **145 passed, 1 skipped, 0 failed**, 24.1 minutes. The skip is the keyboard focus test in WebKit. 6 are new (two tests in three configurations).
- The copy that carries the translation (this Mac only, build `mv57qxxx`): `exercises.spec.ts`, **15 of 15**. The verse was seen before the answer on find-the-word and fill-the-gap, and not before it on the card that asks the meaning.

**Not done, not seen**

- Not merged, not pushed, not published. `./out` and the copy on port 3036 were not touched (0.11.0, build `mv530095`). The version number is not changed; it is set at the merge.
- A physical phone. The owner's own history and device with these cards.
- `scripts/check-updates.mjs` with a 0.5.0 build: nothing in the update path changed.

Next, for the owner: look at the screenshots in the ignored `evidence/card-cleanup/`, and say whether to merge and publish.

## 2026-10-12, about 08:25 to 09:00 America/New_York — 0.11.1 merged and published; live checks pass

The owner, shown the checks and the choices made along the way: "Merge and publish".

- The version was set to 0.11.1 on the branch (`b0dc5b7`). On that commit, in the scratch copy: `npm run check` passed (typecheck, lint, 397 unit tests, build `mv58dd73` of 142 files, scan clean), and the core and update browser tests passed in the three configurations, 24 of 24. The whole browser suite was not run again after the version change; it had passed on the commit before it (145 passed, 1 skipped, 0 failed). In the repository: `npm run scan -- --git` clean, `node scripts/link-ayahs.mjs --check` matches.
- [Pull request 12](https://github.com/randy-schutt1/quran-class-mastery/pull/12): the host's preview build of `b0dc5b7` passed. Squash-merged as `ced6ed7`; `main` and the branch hold the same tree.
- Production answered as 0.11.0 before the merge and as 0.11.1 (build `mv58qme2`) about a minute after it.
- `npm run scan:hosted`: clean. The translation and its proposals are not on the host.
- `npm run e2e:hosted`, three configurations: 75 tests, **67 passed, 8 skipped, 0 failed**, 14.4 minutes. The 8 are the same as for every release. The 6 more are the two new card tests in each configuration, against the live site with the owner's translation read by the files-only code: the word in an ayah with its verse once a meaning is chosen; the verse kept back on the card that asks the meaning; the verse there from the start on find-the-word and fill-the-gap.
- No database change, no upload, no key made or changed.

**Not done, not seen**

- The copy on port 3036 is still 0.11.0 (build `mv530095`); `./out` was not touched. Updating it needs the owner's yes for this version.
- A physical phone. The owner's own history with these cards.
- Four choices made in building this stand as built and are the owner's to change: the verse waits for the answer on a card that asks the meaning; the ayah's place links to tanzil.net in place of the source line, and the translation's credit is off cards; 15 words with no ayah keep one typed card in the ayah stage; a confirmed link still gives "type the meaning of the highlighted word" there.

Next, for the owner: on the phone, bring the app to the front (Settings should say 0.11.1), and work a step as far as "In the Qur'an".

## 2026-10-12, about 09:05 America/New_York — the Mac's copy brought up to 0.11.1

Asked in the release report, the owner: "Yes, update the copy on port 3036".

- The published `main` (`edfcfd5`) was put in a fresh scratch folder with `git archive` and built there with the Mac's own settings file: build `mv5abx43`, 142 files, scan clean, no translation in it.
- The 0.11.0 `out` (build `mv530095`) was copied to the session's scratch folder, then the new `out` was copied over `./out`. The two are identical file for file.
- The same server process answers on port 3036 as 0.11.1. A clean headless Chromium and WebKit opened it: the set-up screen, the health page saying 0.11.1, no errors, no service worker, nothing in cache storage, and nothing asked of any address but its own.
- That yes covers 0.11.1 and no later version.

## 2026-10-12, afternoon America/New_York — 0.12.0 built on a branch: translating whole ayahs

The owner: "I want to add a new section ... for translating the Quran", then answers to twelve questions (decision log, six rows of 2026-10-12), then "Go ahead and build it".

- Branch `translate-ayahs`, version 0.12.0. A seventh stage in every step (`st`, after "In the Qur'an"), a Translate section at `/translate/`, and one whole-ayah card in two directions. CHANGELOG 0.12.0 has the detail.
- New: `src/domain/translate.ts`, `src/features/session/tasks4.tsx`, `src/features/translate/TranslateScreen.tsx`, `src/app/translate/page.tsx`, `tests/unit/translate.test.ts`. Changed: the Path rules and stage builder, how a card that covers several words is saved (`recordCard`), five formats, the step row on the lesson page.
- In a scratch copy, never in `./out`: `npm run check` passed on the final tree (typecheck, lint, 420 unit tests of which 23 are new, build `mv5urrp4` of 148 files, scan clean).
- The whole browser suite, three configurations, on a scratch build made with the translation in it (`QCM_BUNDLE_TRANSLATION=1`, for this Mac only): **145 passed, 7 skipped, 0 failed**, 24.8 minutes. It ran on the tree before the version number, two lines of wording and the docs were changed; nothing a test reads changed after it.
  - New there: the whole-ayah card on the synthetic course (a word answered wrongly, reloaded, still wrong and not answerable again; a word not found saved as a miss; a meaning chosen saved as a choice), and on the real course both ways (the verse kept back until the words are given; gaps filled by choosing and from letters). Each at phone size with the fit, finger-size and accessibility checks, in Chromium and WebKit.
  - The stage is also walked by the existing step tests, which now pass through seven stages.
- A unit test builds the stage for every step of the built-in course against the real text: more than nine steps in ten get whole ayahs; the rest fall back to recalling each word once.
- In the repository: `npm run scan -- --git` clean, `node scripts/link-ayahs.mjs --check` passes with `course/ayah-links.json` unchanged.
- No database change, no upload, no key made or changed. Not merged, not published. `./out` and the copy on port 3036 were not touched.

**Not done, not seen**

- A physical phone. The owner's own history: with real study behind them the ayahs hold many more studied words than the one or two the tests see, and that fuller card has only been reached in unit tests.
- Safari's own keyboard over the meaning box.
- With no link confirmed, nearly every answer on these cards is practice. That is the rule the owner chose to keep; it means the stage will not move review dates until links are confirmed in Owner tools.
- Choices made in building that are the owner's to change: ayahs of 3 to 18 words; a wrong letter in a written gap is a miss with no second try; a whole-ayah card does not come back in its session; a step part-way through its check is not held by the new stage.

Next, for the owner: say whether to merge and publish, and whether to bring the copy on port 3036 up to it.

## 2026-10-12, later America/New_York — 0.12.0 merged and published; live checks pass; the Mac's copy brought up to it

The owner, shown the checks and the choices made in building: "Merge and publish, and update the copy on port 3036".

- [Pull request 13](https://github.com/randy-schutt1/quran-class-mastery/pull/13): the host's preview build of `cc5bd2e` passed. Squash-merged as `37a084e`; `main` and the branch hold the same tree.
- Production answered as 0.11.1 before the merge and as 0.12.0 (build `mv5vs2dz`) under a minute after it.
- `npm run scan:hosted`: clean. The translation and its proposals are not on the host.
- `npm run e2e:hosted`, three configurations: 78 tests, **70 passed, 8 skipped, 0 failed**, 16.3 minutes. The 8 are the same as for every release. The 3 more than last time are the new whole-ayah test in each configuration, against the live site with the owner's translation read by the files-only code: Arabic to English with the verse kept back until the words are given, then English to Arabic filled by choosing and from letters.
- The copy on port 3036: the published `main` (`37a084e`) was put in a fresh scratch folder with `git archive` and built there with the Mac's own settings file: build `mv5vtgi5`, 148 files, scan clean, no translation in it. The 0.11.1 `out` (build `mv5abx43`) was copied to the session's scratch folder, then the new `out` was copied over `./out`; the two are identical file for file. The same server process answers as 0.12.0, `/translate/` is served, and a clean browser opened the health page with no errors. That yes covers 0.12.0 and no later version.
- No database change, no upload, no key made or changed.

**Not done, not seen**

- A physical phone. The owner's own history, where an ayah holds many studied words.
- The choices listed in the entry above stand as built and are the owner's to change.

Next, for the owner: on the phone, bring the app to the front (Settings should say 0.12.0), then open More → Translate ayahs, or go on with the current step as far as "Translate".


## 2026-10-18 America/New_York — 0.12.1 on the branch `path-hold-actions`: a held step always has a way on

The owner: "I'm trying to move on to prepositions module but there's no way for me to unlock it ... There's no button to take this course. Look into the issue and ensure it doesn't happen to me in the future."

- Cause, from the code (the owner's own answers were not read: this cloud session holds no sync code): a new step held back by one of the Path's guards showed only a note, on the lesson page, the Path, Today and the end of a session. The one way past a hold, "Open it now for class", is shown only on a locked lesson. Prepositions was open (Question words ready) but held, so it had no button. With three lessons met in a few days, the cap of 15 words waiting for a later-day recall is the likeliest hold; which one applied on the owner's devices was not seen.
- Fix: `HoldNotice` (`src/features/path/StepParts.tsx`) everywhere a hold is shown: "Review N due", "Take a lesson check: …", "Change the daily limit" / "Change the limit", and always "Meet N new words anyway". Nothing new is stored. `PathHold` carries `due` and `nextDue`. Today's two-card row gets `grid-cols-1` (it was 2px wider than a phone at 200% text with the notice in it). Decision-log row of 2026-10-18; CHANGELOG 0.12.1.
- Checks, in a cloud container, in a scratch copy of the tree: typecheck and lint clean; unit tests **419 passed, 2 skipped** (one new: a held step reports what is due and when, and starting it anyway begins it and lifts the hold); build clean, scan clean; `npm run scan -- --git` clean.
- Browser tests, Chromium only (desktop and phone setups; this container has no WebKit, and its Chromium is a different revision, so the runs used a scratch config pointing at it): layout, core, features and evidence, **68 passed, 0 failed**; the new held-step test (lesson page, Path and Today at 390px with fit, finger-size and accessibility checks and at 200% text, then "Meet 3 new words anyway" through to a begun step) passed again on the final build.
- Not merged, not published. No database change, no upload. The copy on port 3036 and `./out` were not touched.

**Not done, not seen**

- WebKit (phone-webkit), including the 200% text check there. Run `npx playwright test layout` on the Mac before merging.
- The owner's own devices: which hold applied at Prepositions.

Next, for the owner: say whether to merge and publish 0.12.1, and whether to bring the copy on port 3036 up to it.

## 2026-10-18, later America/New_York — 0.12.1 merged and published

The owner: "Merge and deploy".

- [Pull request 14](https://github.com/randy-schutt1/quran-class-mastery/pull/14): the host's preview build of `76aff84` passed. Squash-merged as `fd16f4e`; the host reports the production deployment of `fd16f4e` as completed.
- Not checked from here: this cloud container's network policy refuses `quran-class-mastery.vercel.app`, so `health.json`, `npm run scan:hosted` and `npm run e2e:hosted` were not run against the live site. Run them on the Mac.
- WebKit has still not run on 0.12.1 (see the entry above).
- The copy on port 3036 was not asked about and was not touched. No database change, no upload.
## 2026-10-18, from about 08:30 America/New_York — branch `games-and-fixes`: six requests after using 0.12.0

The owner asked for six things: practice sizes of 25, 50, 75, 100 or all; a look at a choose-the-Arabic card that wanted a word with another meaning as "also right"; no explanations under "Correct"; a game with points; analytics that accumulate; numbers that refresh. Asked to choose, the owner picked Word Rush and Ayah Hunt, game answers that never move a schedule, game time counting as study, one point total shown as levels, the three sets of lines under "Correct", and all four analytics fixes (decision log, 2026-10-18). Plan: `~/.claude/plans/there-are-few-updates-humming-meadow.md`.

Checkpoint 1 (commit `840f1b2`):
- Practice: How many cards is 25, 50, 75, 100 or All, default 25.
- The card's fault was in code, not the course: the check for "the same meaning" split every gloss at a slash, so an entry whose gloss joins two words with a slash was read as also meaning the first of them. Two relations now: a broad one keeps a plausibly right word out of the wrong choices; a narrow one (a whole listed meaning the same; a spaced qualifier or a question mark keeps senses apart) decides what is also right. Over the built-in course, 91 pairs that were "also right" became the 18 the course glosses identically, 7 pairs are newly kept apart as choices, and every entry still gets at least 10 clash-free wrong choices. Typed answers are checked exactly as before.
- One link rule added: the "yes" entry is linked only where the grammar file marks an answer particle. Three ayahs where its letters spell a noun for livestock are no longer linked (`node scripts/link-ayahs.mjs --check` passes; counts in `docs/ayah-links.md`; `course/pack.json` unchanged).
- No line under "Correct" on choice, word-tile, tap-every-one and typed-Arabic cards outside an ayah.
- A course gloss written into a code comment was caught by `npm run scan -- --git` after the commit had been made locally (the scan's failure was hidden behind a pipe); the commit was amended before anything left the Mac. Run the scan on its own, never piped.

Checkpoint 2:
- A check or exam ended from Today, replaced by another session, or ended from its results page saves the answers given. A sitting with questions unanswered marks them `partial`: they count as study and move schedules, and never toward passing a step, a placement or a part check. Answers saved before carry no mark and count as before.
- Sync no longer waits for good on a session left open: only while one is on screen or its heartbeat is under three minutes old. It also runs every two minutes while the app is on screen. Today reads unseen milestones live.
- `npm run typecheck`, `npm run lint`, `npm run test` (432 tests) pass in the repository. Nothing built in the repository; `./out` and port 3036 untouched. Commit `494ebea`.

Checkpoint 3 (commit `5772cc2`): translating on Progress and in the weekly report; points and levels; the session summary counting recall as Progress does; the translating stage's progress on a step; the game data model (formats, stage `game`, `saveGameAnswers`, points with a daily limit, levels). Unit tests 441.

Checkpoint 4 (commit `93bbfc8`): the Games page with Word Rush and Ayah Hunt, the level bar on Today, a Games panel on Practice; browser tests for both games at phone size and at twice the text size, a reload in a round, a real-course Ayah Hunt, an exam ended from Today, translating on Progress.
- Found by the browser tests and fixed: a round's best was worked out with the round itself in it, so "A new best" could never show.
- 0.12.0's own code, run over a log holding game answers (a script in the session scratchpad): schedules identical with and without them; it counts them as "Choose the meaning" and gives its own points (known issue L87).
- Whole browser suite in a scratch build (`mvduqzax` and later), three configurations: 159 passed, 8 failed, 1 skipped, 32 minutes. The 8: three were mistakes in the new tests (a reload before the result was on screen, an ambiguous button name); three were the old usable-entry counts on Words in ayahs (50,527 and 57,737, now 50,524 and 57,734 after the link rule); one was the PDF test, because the scratch copy had been made without the reference PDFs; one was an older test that could pick a missed card's return as its second word.

## 2026-11-09 — Yaqeen lists (0.14.0, branch `yaqeen-content`)

- The owner moved three PDFs into the project and chose: built in like the course; only new words; Parts IV and V of the Path; verb forms stored and drilled.
- `scripts/extract-yaqeen.mjs`: reads the PDFs page by page, keeping each page in `work/yaqeen/pages/`. Every item's Arabic is found in Tanzil's text or the grammar file. Two runs give byte-identical output.
  - verses: 50 of 50
  - phrases: 492 of 500
  - words: 566 read, 421 already in the workbook, 107 new and found
- `scripts/course-merge-yaqeen.mjs`: course 2026.11.09-1, 92 lessons and 1,028 entries.
  - `linkAs` after/over: not one of the workbook's links changed. Workbook coverage is still 50,605 and 57,796 words.
- App: link kind `over`; the verb-form card; repeated ayahs in Translate; the Words sort and filter; list data on word pages; Owner tools.
- Checks:
  - unit tests 463 pass
  - typecheck, lint and the Git scan clean
  - the merge `--check` and the link `--check` pass
  - scratch build clean
  - the new browser tests pass in desktop Chromium
- Commits: `fe2460c`, `210cc70`, `69eae3b`, `597587b`, and the docs commit after them.
- Browser tests in a scratch build (never `./out`):
  - six spec files on three setups (desktop Chromium, phone Chromium, phone WebKit): 115 passed, 7 failed, 4 skipped.
  - the 7 failures:
    - long phrases in Words rows and the verb-forms table ran off the side at 200% text; both are fixed
    - the reach panel test expected the workbook-only figures; it now checks both
    - the Library test failed because the scratch copy had no `private-materials/`; it now expects the two smaller list PDFs on this Mac
  - re-run of those three tests: 7 of 7 pass.
- The Next.js build printed a "SecurityFatalError" naming an upgrade command and stopped once. A second run built. The upgrade was not run; it is left to the owner.

## 2026-11-09 — 0.13.0 and 0.14.0 merged and published

- The owner said "merge and deploy. yes put in private storage".
- Merges:
  - Pull request 15 (0.13.0) was squash-merged.
  - `yaqeen-content` was rebased onto `main`. The tree was identical; the weak-words commit was already on `main`.
  - Pull request 17 (0.14.0) was squash-merged as `813cad7`.
- Vercel production build: done. `health.json` reports 0.14.0.
- `npm run scan:hosted`: clean. The three new browser tests pass on the live site in Chromium and WebKit.
- Private storage:
  - `translation:align` was remade for the new course, then `files:prepare`.
  - `files:upload` uploaded the 6 new objects.
  - Recording the file list failed three times, because Postgres ports are closed on this network, inside the sandbox and outside it. The statement is in `work/private-files/file-list.sql`.
- File list: recorded through the Management API over HTTPS, on the owner's "Use the keychain token". The token was never printed. The read-back shows 7 PDFs listed, the three lists among them.
- `npm run files:check` passes: 14 of 14 objects are whole, and none can be read without a code.
- The reference-PDF test against the live site passes: five PDFs reach a device by themselves.

## 2026-11-10 — the copy on port 3036 brought up to 0.14.0

- On the owner's "Yes, update it".
- Built `main` at `3b174b7` in a scratch folder (`git archive`, with `.env.local` and a clone of `node_modules`). Build `mwavazam`; the build scan is clean.
- Copied with `rsync -a --delete` into `./out`.
- Port 3036 now reports 0.14.0. It serves `repeated-ayahs.json` and the 2026.11.09-1 course (1,028 entries, 92 lessons).
- It opens with no console errors.
