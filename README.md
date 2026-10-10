# Quran Class Mastery

Private, iPhone-first study companion for one learner: work through a Quran vocabulary course with a daily time budget, spaced recall, a lesson path, and reports that separate what you have covered from what you actually retain.

**Status (2026-10-10): local release 0.1.0, built and tested on this Mac.** Not deployed, not installed on a phone, no cloud sync. See [docs/morning-report.md](docs/morning-report.md) for what was verified and what was not.

## Run it

```bash
./start.sh
```

Then open **http://localhost:3036**. The script works from any directory, needs no `.env` file, installs dependencies if they are missing, builds if the build is stale, and serves the production build on localhost only. If the port is busy it says so and exits.

Other commands:

| Command | What it does |
|---|---|
| `./start.sh dev` | Development server (no offline shell) |
| `npm run build` | Static export to `out/`, offline shell, then a scan of the output for private content |
| `npm run check` | Typecheck, lint, unit tests, build |
| `npm test` | 100 unit tests (scheduler, storage, dates, streaks, backup, packs) |
| `npm run e2e` | Browser tests in desktop Chromium, phone Chromium and phone WebKit |
| `npm run audit:content` | Re-run the content audit against the private pack and PDFs |
| `npm run scan -- --git` | Check tracked and staged files for private content or credentials |

## First use

1. Open the app. Choose reading comfort, what to practise, minutes per day and timezone, or skip to use the defaults (10 minutes every day, meaning recall plus ayah context).
2. Import the course. On this Mac the setup screen offers **Use the pack found on this Mac** (the audited pack in `private-content/`). Anywhere else, use **Choose a course pack file**. You see exact counts before anything is installed.
3. Press **Start today's session**.
4. Optional: add the workbook PDF in **More → Library** so source-page links open at the right page.
5. Make a backup in **More → Settings → Your data** once you have studied. Progress lives only in the browser you study in.

## What is in the app

- **Today**: one session sized to your minutes. Due reviews first, then weak words, the class assignment, new words, and known words tried in a new way. Goal ring, week strip, streak.
- **Path**: the course's parts and lessons with soft gates, a part checkpoint exam, and the one course section that has no word list shown as reference reading.
- **Practice**: flashcards, typed recall, multiple choice, words in ayahs, meaning to Arabic, mixed quiz, exam mode, weak-word repair, class preparation.
- **Words**: Arabic or English search (with or without vowel marks), seven filters, six sort orders, notes, favourites.
- **Progress**: recall after a gap with real denominators, each kind of practice reported separately, stages, reviews due, calendar, milestones, weak words. Weekly printable report and CSV export.
- **More**: study plan (5/10/15/20/30/custom minutes, days, scope, class date and assignment), library, settings, backup/restore/reset, owner tools (import preview, review queue, corrections with history, diagnostics, logs).

## How it treats learning honestly

- One scheduler: FSRS-6 through `ts-fsrs` 5.4.2, default parameters, target recall 90% (adjustable).
- State is kept per word **and per skill**. Multiple choice never moves a schedule. A hint or a revealed answer is saved as assisted or missed, never as unaided recall.
- "Recall after a gap" counts only unaided answers given at least a day after the word was last seen. Same-session repeats and answers given right after reading a word are excluded; wrong answers stay in.
- The retention milestone needs unaided recall on three separate days with the latest at least seven days after the one before (both adjustable). It cannot be reached on day one.
- Every answer is one database transaction with a unique command id, so a double tap, retry or reload cannot save it twice.

## Private material

`private-materials/`, `private-content/`, `private-reference/`, `work/` and `evidence/` are ignored by Git and never built or deployed. The repository holds code, documentation and synthetic test fixtures only. `npm run build` and `npm run scan -- --git` check this against fingerprints taken from the private pack. A fresh clone therefore contains no course: import the pack on each device.

Content has been checked by scripts and by the build agent, **not by the owner or a teacher**. Exact counts and limits are in [docs/content-audit.md](docs/content-audit.md).

## Stack

Next.js 16.4 (App Router, static export, client-rendered), TypeScript, Tailwind 4, Dexie over IndexedDB, `ts-fsrs`, zod, a hand-written service worker, Scheherazade New served locally for Arabic. Tests: Vitest with fake-indexeddb, Playwright with axe.

```
src/app          routes (thin wrappers)
src/features     screens
src/components   shell and accessible UI primitives
src/domain       pure rules: packs, grading, scheduler, mastery, planner, streaks, reports
src/services     commands: study, plans, content admin, backup, library, logs
src/storage      IndexedDB schema and migrations
scripts          launcher, service worker build, artifact scan, content audit
tests            unit and browser tests, synthetic fixtures
supabase         prepared, unapplied schema for a later sync feature
```

## Phone use

A Mac's localhost is not reachable from an iPhone, and installing to the Home Screen with offline use needs an https address. Hosting is a decision waiting for the owner in [docs/approval-queue.md](docs/approval-queue.md). Nothing here has been tested on a physical iPhone.

## Privacy

Classification: Personal. No account, no server, no analytics, no network requests after the app shell has loaded. Access is whoever can use the browser on the device. Owner tools are tools, not a lock.

## Docs

Start at [docs/index.md](docs/index.md). Primary Forge: Ilm & Mastery. Forge Portal wiring is prepared in `docs/forge/` and not yet applied.
