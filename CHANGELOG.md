# Changelog

## 0.7.0 — 2026-10-10

The Path is worked in steps, with thorough practice between each batch of new words. Built from `docs/path-audit-and-spec.md`. On the branch `path/units-and-stages`; not merged and not published.

- **Steps and stages.** A lesson is split into steps of up to five words (fewer where the words are easily confused). Each step has six short stages: Meet, Recall, Arabic from meaning, In the Qur'an, Mixed practice, Step check. Passing the check opens the next step; a lesson opens when every step of the one before is ready. "Ready" means able to go on today. Holding the words over days is still shown separately.
- **The Path is read from the answers.** No new table and no cloud change. It follows the answers to another device through sync, and survives a rebuild. Words introduced before steps existed stay as they are and lock nothing.
- **New exercises:** choose the Arabic, word bank, "tap every one" for entries that share a spelling or a meaning, matching, find the word in an ayah, Arabic gap-fill, a look-alike drill, and, optionally, writing the Arabic from letter tiles or the keyboard (letters are checked; vowel marks never are).
- **Earlier words are mixed in** to every stage from four pools: weak, due, recent and older.
- **Practice no longer stretches schedules.** At most one schedule-moving answer per card per study day; later answers that day are saved as practice. A later miss still counts, once. "Easy" on the day a word is introduced is saved as Good. Rebuilding applies the same rule to answers saved under it and replays older answers exactly as before.
- **One right answer.** Choices leave out any meaning the course lists for the target's spelling, and any word written like an entry that carries the target's meaning. Entries spelled the same are one card per session.
- **A missed card returns with other cards in front of it**, first in an easier form, then as it was, then once more to confirm. Near the end of a session review cards are borrowed to keep the distance.
- **Reviews follow how well a word is held:** typed recall first; then also met in an ayah or asked for from the meaning; at the milestone the ayah comes first and hints are no longer offered.
- **When a word will not stick:** another look and a re-check after a missed check; after three runs the step goes forward with the word carried; a word missed again and again is flagged for another approach and no longer holds a step back.
- **Checks across more than a step:** a lesson check on a later day (80% to pass; more than two waiting holds the next lesson), a larger part checkpoint drawn from every lesson, and a weekly mix.
- **A new step waits** for due reviews, for words not yet recalled on a later day (15 by default), after an absence, and for the daily new-word limit, which now applies on the Path. A lesson opened for class is never held.
- **Meaning-in-ayah questions on links nobody has confirmed are practice only** and no longer move a schedule.
- **A verse translation, behind reviewed links.** `npm run translation:fetch` fetches QuranEnc's `english_saheeh` (the text known as Saheeh International), pinned by version and SHA-256. It stays out of Git and out of hosted builds; a build carries it only with `QCM_BUNDLE_TRANSLATION=1`. Owner tools → Translation proposes links where the course meaning stands in the verse; the owner confirms, marks other words or rejects. Confirmed links give gap-fills in both directions, with the verse shown unchanged and credited.
- **Answers record more:** the exercise, the step and stage, whether it was practice, and how many cards had passed since the answer was on screen. All optional fields; the six task types are unchanged, so older copies, backups and the sync database read them as they are. Backups and sync now keep an answer whose kind of exercise a copy does not know.
- **Honest summary and points:** an answer given right after reading a word is reported apart from recall and earns the repeat rate.
- Settings: typed or self-graded recall, how Arabic is supplied, practice per step, and how many words may wait for a later-day recall.
- Progress: first recall on a later day (words learned in steps beside words introduced earlier), and first-try accuracy per exercise.
- The Tanzil credit now shows on every session card that shows an ayah.
- `vercel.json` keeps the host from building this branch before the owner decides. Remove the entry after merging.
- Tests: 194 unit tests (was 150), one of which needs the translation on the machine and is skipped without it; browser specs rewritten for the new flow, 67 tests in three configurations (was 53).

## 0.6.1 — 2026-10-10

- Fixed, on the hosted site only: with the connection dropped, no tab and no session would open from a copy that was already open. Vercel builds with a deployment id, which stops the router fetching screens ahead of time when the export is served as plain files. `scripts/build-app.mjs` now builds without it, and fails the build if the export carries no build id. Found by `npm run e2e:hosted` right after 0.6.0 was published; local builds were never affected.
- `vercel.json`: the entry that kept Vercel from building the `load-from-server` branch is removed.

## 0.6.0 — 2026-10-10

By the owner's decision: every opening loads from the server.

- **No offline shell.** Nothing of the app is kept in the browser; the service worker that served it is gone. The app needs a connection to open.
- **A copy that stays open stays current.** Each build has a name (`out/version.json`). When the app comes to the front it asks which build is published and loads itself again, once, if it is not the one running. It waits while a session is on screen, a sync is under way, a dialog is open or something typed is unsaved. The "An app update is ready / Update now" notice is gone.
- A browser that still holds the shell of 0.4.0 to 0.5.0 drops it (`scripts/sw-retire.js`). The course, answers and library are in IndexedDB and are not touched.
- The session screen is fetched ahead of time, so a copy that is already open can still start studying if the connection drops.
- `scripts/build-app.mjs` replaces `scripts/build-sw.mjs`; `scripts/scan-hosted.mjs` reads the file list from `build-info.json` and fails if the host still serves a caching service worker; new `scripts/check-updates.mjs`.
- Browser tests: `offline.spec` is replaced by `updates.spec`.

## 0.5.0 — 2026-10-10

- The whole Qur'an is linked to the course: 50,608 of 77,433 words are forms of course entries, across 6,081 ayahs. Tanzil's Uthmani text ships with the app, unchanged and credited.
- Words in ayahs, each word's page and words-in-ayahs practice now use those links.
- New: `scripts/link-ayahs.mjs`, `course/link-rules.json`, `course/ayah-links.json`, `docs/ayah-links.md`.
- Course 2026.10.10-1: eleven of the pack's own example links, shown by the grammar file to mark a different word, are held back for review.
- 150 unit tests.

## 0.4.0 — 2026-10-10

- Sync between devices with a one-time sync code and no account (Settings → Sync). Live on the hosted app and this Mac; off on each device until turned on there.
- New migration `20261010130000_sync_code.sql` replacing the unused account-based tables. Applied to "Personal Projects".
- Local database schema 3: adds the list of events confirmed by the sync database.
- Plans that start on the same date are now chosen the same way on every device.
- In-app privacy text now says what sync sends.
- 133 unit tests; browser tests add three two-device sync tests in Chromium and WebKit.

## 0.3.0 — 2026-10-10

- The course is fixed into the app. `course/pack.json` is committed and built into every copy, including the hosted one; nothing is imported on any device.
- `npm run deploy` checks that the hosted course is identical to the tracked file.
- The scanners now treat the course files as the only allowed place for course text.

## 0.2.1 — 2026-10-10

- Published at https://quran-class-mastery.vercel.app as a static build without the course text.
- Cloud schema `quran_mastery` applied to the Supabase project "Personal Projects". The app does not use it yet.
- The schema is now tested on every run against an in-process Postgres (16 tests). Its allowlist function no longer runs with its owner's rights.
- New scripts: `npm run deploy`, `npm run scan:hosted`, `npm run e2e:hosted`.
- Browser tests: a wait that did not actually wait for the offline shell is fixed; it only showed against a real network.

## 0.2.0 — 2026-10-10

- Flashcards are two-sided cards that turn over and back.
- New "Words in ayahs" screen that opens ayahs and lights up words as they are learned.
- The audited course is built into local builds and installs itself; no pack import. Reference PDFs under 60 MB are added to the Library automatically on this Mac.
- `npm run build:public` builds without the course. The repository still contains no course text.
- 104 unit tests, 57 passing browser tests (1 skipped in WebKit).

## 0.1.0 — 2026-10-10 — First local release

- Built the local platform: setup, staged course import, daily sessions, practice modes, exam mode, course path, words, progress, weekly report, study plan, library, settings, backup and restore, owner tools.
- Scheduler: FSRS-6 through ts-fsrs 5.4.2, per word and skill; mastery judged from recorded evidence.
- Storage: versioned IndexedDB with a tested upgrade; every answer saved atomically and idempotently.
- Offline app shell with a learner-controlled update; local launcher and `start.sh` on port 3036.
- Content audit of the private pack with per-record evidence; derived pack kept outside Git.
- 100 unit tests and 53 passing browser tests (1 skipped in WebKit); private-content scans on the build and the repository.
- Prepared but not applied: hosting config, cloud schema, Forge Portal entries.
- Not included: deployment, physical-iPhone validation, cloud sync, audio.

## 0.0.1 — 2026-10-09 — Build handoff

- Created an isolated Quran Class Mastery project at the requested apps location.
- Copied original study PDFs, content pack, and private reference implementation.
- Specified the adaptive learning engine, daily motivation, study planning, navigation, admin, search, storage and release gates.
- Prepared a real Claude Code /goal prompt and local-first overnight workflow.
- No new app functionality, deployment, physical-device validation, or live cloud integration is claimed.
