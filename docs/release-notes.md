# Release notes

## 0.1.0 — First local release — 2026-10-10

Branch `build/local-platform`. Runs at http://localhost:3036 with `./start.sh`. Not deployed.

### What works

- Setup with reversible defaults and a staged course import that shows exact counts before installing.
- Daily session sized to 5, 10, 15, 20, 30 or custom minutes: due reviews, weak words, class assignment, new words, then known words in a new way.
- Practice: flashcards, typed recall with correction, multiple choice, words in checked ayahs, meaning to Arabic, mixed quiz, exam mode with results at the end, weak-word repair, class preparation.
- One scheduler (FSRS-6, `ts-fsrs` 5.4.2) with separate state per word and skill.
- Sessions that save after every answer, resume after reload, and cannot be double-counted or overwritten from a second tab.
- Course path with soft gates, class jump, part checkpoints and one reference slot.
- Words: Arabic/English search, filters, sorting, notes, favourites, personal accepted answers.
- Progress: recall after a gap, per-practice results, stages, reviews due, calendar, streaks, milestones, points; weekly printable report; CSV export.
- Study plan versions with a workload preview and a calendar reminder file.
- Library for your PDFs with source-page links.
- Settings: theme, Arabic size, vowel-mark policy, hints, target recall, milestone rule, timezone.
- Backup, validated restore (replace or merge), automatic snapshots, rebuild from history, confirmed reset.
- Owner tools: import preview and diff, review queue with evidence, corrections with history, diagnostics, logs.
- Offline app shell with a controlled update.

### Verified

Typecheck and lint clean; 100 unit tests; 53 browser tests across desktop Chromium, phone Chromium and phone WebKit; clean-clone build; build and repository scanned for private content. Details in [morning-report.md](morning-report.md) and [qa-checklist.md](qa-checklist.md).

### Content

467 words: 466 usable, 1 held back. 232 ayah examples, all matching the published text; 212 usable for context practice. 35 lessons plus 1 reference slot. No content has been verified by the owner or a teacher. See [content-audit.md](content-audit.md).

### Not included

Hosting, physical-iPhone testing, cloud sync, audio, speech grading, push notifications, widgets. See [known-issues.md](known-issues.md).

### Upgrade notes

First release. The database is at schema version 2; the upgrade from the development schema (version 1) is covered by a test.

## 0.0.1 — Preparation — 2026-10-09

Planning documents and copies of the private sources. No runnable app.
