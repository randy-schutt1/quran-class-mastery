# Changelog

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
