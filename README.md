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
| `./start.sh dev` | Development server |
| `npm run build` | Static export to `out/` with the course built in and a name for the build (`out/version.json`), then a scan of the output |
| `npm run check` | Typecheck, lint, unit tests, build |
| `npm run build:public` | The same build without the course (the app then asks for a pack file) |
| `npm run deploy` | Publish to Vercel, then check the live files |
| `npm test` | 150 unit tests (scheduler, storage, dates, streaks, backup, packs, ayahs, the Qur'an links, sync and its database rules) |
| `npm run e2e` | Browser tests in desktop Chromium, phone Chromium and phone WebKit |
| `npm run audit:content` | Re-run the content audit against the private pack and PDFs |
| `npm run scan -- --git` | Check tracked and staged files for private content or credentials |

## First use

1. Open the app. Choose reading comfort, what to practise, minutes per day and timezone, or skip to use the defaults (10 minutes every day, meaning recall plus ayah context).
2. Press **Start today's session**. The course is already there: the build made on this Mac carries it, and it installs itself on first launch. The workbook and the two word-list PDFs are added to the Library in the background.
3. Make a backup in **More → Settings → Your data** once you have studied. Progress lives only in the browser you study in.

## What is in the app

- **Today**: one session sized to your minutes. Due reviews first, then weak words, then the next stage of your Path step. Goal ring, week strip, streak.
- **Path**: the course's parts and lessons, each lesson worked in steps of up to five words. A step has seven short stages (meet, recall, Arabic from meaning, in the Qur'an, translate, mixed practice, step check); passing the check opens the next step. Lesson checks, a part checkpoint and a weekly mix look across steps. The one course section that has no word list is shown as reference reading.
- **Practice**: two-sided flashcards you turn over and back, typed recall, multiple choice, words in ayahs, meaning to Arabic, mixed quiz, exam mode, weak-word repair, class preparation.
- **Words in ayahs**: ayahs open as you learn. Each appears once you know the first of its course words, and more of its words light up as you learn them.
- **Words**: Arabic or English search (with or without vowel marks), seven filters, six sort orders, notes, favourites.
- **Progress**: recall after a gap with real denominators, each kind of practice reported separately, translating whole ayahs, stages, reviews due, calendar, milestones, weak words, points and levels. Weekly printable report and CSV export.
- **Games** (under More): Word Rush, a minute of words answered by choosing, and Ayah Hunt, every studied word of an ayah found against the clock. They earn points toward one level with study, count as study time, and never move a review date.
- **More**: study plan (5/10/15/20/30/custom minutes, days, scope, class date and assignment), library, settings, backup/restore/reset, owner tools (import preview, review queue, corrections with history, diagnostics, logs).

## How it treats learning honestly

Since 0.11.0 a card saves what it is about to show before it shows it, so a reload cannot turn a seen answer into a first try; "met" is counted apart from "recall started"; and the reading screen speaks of forms linked to words started, never of words known. The definitions are in `docs/learning-methodology.md`.


- One scheduler: FSRS-6 through `ts-fsrs` 5.4.2, default parameters, target recall 90% (adjustable).
- State is kept per word **and per skill**. Multiple choice never moves a schedule. A hint or a revealed answer is saved as assisted or missed, never as unaided recall.
- "Recall after a gap" counts only unaided answers given at least a day after the word was last seen. Same-session repeats and answers given right after reading a word are excluded; wrong answers stay in.
- The retention milestone needs unaided recall on three separate days with the latest at least seven days after the one before (both adjustable). It cannot be reached on day one.
- Every answer is one database transaction with a unique command id, so a double tap, retry or reload cannot save it twice.
- Practice cannot stretch a schedule: at most one answer per card per study day moves it, and "Easy" is not available on the day a word is introduced. Everything else that day is saved as practice.
- Being **ready** (a step's check passed today) is kept apart from **holding** (recalled on later days). Ready opens the next step; nothing asks for long-term mastery before new words.
- The Path is read from the answer log, not stored beside it, so it is the same on every device that has the answers.
- A question has one right answer: choices never include another meaning the course lists for the same spelling, or another word listed with the same meaning.
- Links between the Qur'an and the course say a word is a *form* of an entry. Exercises that rest on them ask about the form (find the word, fill the gap). A question about meaning in an ayah counts toward a schedule only where the owner has confirmed the link.

## The course, and private material

**The course is fixed into the app.** `course/pack.json` holds the word lists and ayah examples from the workbook (35 lessons, 467 words, 232 ayah examples). It is committed, every build includes it, and the app installs it by itself on first launch, on this Mac, on the hosted site and on a phone. There is nothing to import. See [course/README.md](course/README.md).

The PDFs are not in the app or the repository. `private-materials/`, `private-content/`, `private-reference/`, `work/` and `evidence/` are ignored by Git. `npm run scan -- --git` and the scan at the end of every build check that course text appears only in the course files and that no PDF or credential is present.

Content has been checked by scripts and by the build agent, **not by the owner or a teacher**. Exact counts and limits are in [docs/content-audit.md](docs/content-audit.md).

## Stack

Next.js 16.4 (App Router, static export, client-rendered), TypeScript, Tailwind 4, Dexie over IndexedDB, `ts-fsrs`, zod, Scheherazade New served locally for Arabic. Tests: Vitest with fake-indexeddb, Playwright with axe.

```
src/app          routes (thin wrappers)
src/features     screens
src/components   shell and accessible UI primitives
src/domain       pure rules: packs, grading, scheduler, mastery, planner, streaks, reports
src/services     commands: study, plans, content admin, backup, library, logs
src/storage      IndexedDB schema and migrations
scripts          launcher, build, artifact scan, content audit, update checks
tests            unit and browser tests, synthetic fixtures
supabase         prepared, unapplied schema for a later sync feature
```

## Phone use

The app is published at **https://quran-class-mastery.vercel.app** (public, unlisted, not indexed) with the course built in. Open it in Safari and add it to the Home Screen; the course is there on first launch. Progress made on the Mac does not appear on the phone by itself: restore a backup, or wait for sync. It has not been tested on a physical iPhone yet; the checklist is in [docs/approval-queue.md](docs/approval-queue.md).

Publishing happens from this Mac (from 2026-12-19): `npm run deploy` uploads the app and the course's three files from `private-content/course/`, which are not in GitHub (the repository is public; see [course/README.md](course/README.md)), and runs `npm run scan:hosted` (the course on the host must be identical to `private-content/course/pack.json`, with no course text, PDF or credential anywhere else). Then run `npm run e2e:hosted` (browser tests against the live address). Merging into `main` still starts a build on Vercel, which stops because GitHub has no course, and leaves the site as it was; pushing any other branch makes a preview with no course that needs a Vercel sign-in to open.

## Ayahs from the whole Qur'an

The course's words are linked to every ayah of the Qur'an (50,605 of 77,433 words, in 6,081 ayahs). Words in ayahs lists every ayah with a word you have started, the most readable first; each word's page shows where it occurs; practice can ask words in those ayahs. The text is Tanzil Project's Uthmani text, unchanged. The links are made by rule and are unreviewed: see [docs/ayah-links.md](docs/ayah-links.md). `npm run link:ayahs` remakes them.

## English beside the Arabic

The app can show one verse translation (Saheeh International, from QuranEnc.com) beside an ayah and ask for the missing word in either language. It does this only for links the owner has confirmed in Owner tools → Translation, and only on a device the translation has reached.

The owner may use the translation, and the course PDFs, for personal study only. So neither is in Git or in the hosted app, which anyone with the address can open. They are kept in a private storage bucket in the owner's database project and reach a device once it has the sync code: the translation for the exercises, the PDFs for the Library. Nobody without the code can fetch them.

```bash
npm run translation:fetch          # downloads it, records its version and checksum
npm run wbw:fetch                  # an independent word-by-word gloss, as evidence for the proposals (not tracked)
npm run translation:align          # proposes links for the whole course (positions only, not tracked)
npm run translation:compare        # counts how it differs from Tanzil's copy of the same translation
npm run files:prepare              # lays out what would go to private storage, and prints it; changes nothing elsewhere
npm run files:upload               # uploads what the storage lacks (the owner's cloud project: only when the owner says so)
npm run files:check                # reads everything back, and confirms nothing can be read without a code
```

The proposals go up without the words of the word-by-word gloss: only the places it points at. `quran/README.md` and `supabase/README.md` have the terms and the details. Until the translation is on a device, every stage uses exercises that need no translation. `QCM_BUNDLE_TRANSLATION=1 npm run build` builds the text into a copy for this Mac only; never publish that build.

## Your profile

Since 0.9.0. There is no account, email or password. A passphrase you choose opens your profile on any device: Settings → Your profile, or the first screen of a device that does not know you yet. Answers, study plans, settings, notes and favourites, milestones and decisions about translation links are then the same everywhere, and each device rebuilds its schedules from the merged history. The same passphrase brings the verse translation and the course PDFs from private storage. What a device already had is added to the profile, never replaced. Answers as typed, corrections made in Owner tools and PDFs added to the Library by hand stay on the device. The passphrase is the only lock on the profile and on those files, and it is stored nowhere as typed, so keep it private and do not lose it. A device that came in with the long sync code of 0.4.0 to 0.8.1 still works, and can set the passphrase. Details, checks and how to reset: [supabase/README.md](supabase/README.md).

## Privacy

Classification: Personal. No account and no analytics. No network requests after the app shell has loaded, unless you open your profile on the device; then answers, study plans, settings and notes go to your own database and nowhere else. Access is whoever can use the browser on the device. Owner tools are tools, not a lock.

## Docs

Start at [docs/index.md](docs/index.md). Primary Forge: Ilm & Mastery. Forge Portal wiring is prepared in `docs/forge/` and not yet applied.
