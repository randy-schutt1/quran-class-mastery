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
