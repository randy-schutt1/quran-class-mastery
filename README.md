# Quran Class Mastery

Private, iPhone-first study companion for one learner: work through a Quran vocabulary course with a daily time budget, spaced recall, a lesson path, and reports that separate what you have covered from what you actually retain.

**Status (2026-10-10): local release 0.2.0, built and tested on this Mac.** Not deployed, not installed on a phone, no cloud sync. See [docs/morning-report.md](docs/morning-report.md) for what was verified and what was not.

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
| `npm run build:public` | The same build without the course built in |
| `npm test` | 104 unit tests (scheduler, storage, dates, streaks, backup, packs, ayahs) |
| `npm run e2e` | Browser tests in desktop Chromium, phone Chromium and phone WebKit |
| `npm run audit:content` | Re-run the content audit against the private pack and PDFs |
| `npm run scan -- --git` | Check tracked and staged files for private content or credentials |

## First use

1. Open the app. Choose reading comfort, what to practise, minutes per day and timezone, or skip to use the defaults (10 minutes every day, meaning recall plus ayah context).
2. Press **Start today's session**. The course is already there: the build made on this Mac carries it, and it installs itself on first launch. The workbook and the two word-list PDFs are added to the Library in the background.
3. Make a backup in **More → Settings → Your data** once you have studied. Progress lives only in the browser you study in.

## What is in the app

- **Today**: one session sized to your minutes. Due reviews first, then weak words, the class assignment, new words, and known words tried in a new way. Goal ring, week strip, streak.
- **Path**: the course's parts and lessons with soft gates, a part checkpoint exam, and the one course section that has no word list shown as reference reading.
- **Practice**: two-sided flashcards you turn over and back, typed recall, multiple choice, words in ayahs, meaning to Arabic, mixed quiz, exam mode, weak-word repair, class preparation.
- **Words in ayahs**: ayahs open as you learn. Each appears once you know the first of its course words, and more of its words light up as you learn them.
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

`private-materials/`, `private-content/`, `private-reference/`, `work/` and `evidence/` are ignored by Git. The repository holds code, documentation and synthetic test fixtures only, and `npm run scan -- --git` checks that against fingerprints taken from the private pack.

**The course is built into the app made on this Mac.** `npm run build` copies the audited pack from `private-content/` into `public/course/` (also ignored by Git), so the app installs it by itself and works offline with it. The build scan allows that one file and flags course text anywhere else. Consequences:

- A fresh clone, or a build made from GitHub, has no course and asks for a pack file instead.
- A build made on this Mac contains the course text. Do not publish it to a public address unless you mean to. `npm run build:public` makes a copy without it.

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

The app is published at **https://quran-class-mastery.vercel.app** (public, unlisted, not indexed). That copy has no course in it. Open it in Safari, complete setup, then either import the pack file or restore a backup made with "Include the course", and add it to the Home Screen. It has not been tested on a physical iPhone yet; the checklist is in [docs/approval-queue.md](docs/approval-queue.md).

To publish a new version: `npm run deploy`. It builds on Vercel without the course and then scans the live files for private text. `npm run e2e:hosted` runs the browser tests against the live address.

A cloud schema for progress exists in Supabase but the app does not use it; see [supabase/README.md](supabase/README.md).

## Privacy

Classification: Personal. No account, no server, no analytics, no network requests after the app shell has loaded. Access is whoever can use the browser on the device. Owner tools are tools, not a lock.

## Docs

Start at [docs/index.md](docs/index.md). Primary Forge: Ilm & Mastery. Forge Portal wiring is prepared in `docs/forge/` and not yet applied.
