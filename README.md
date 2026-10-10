# Quran Class Mastery

Private, iPhone-first study companion for one learner: master the supplied Quran vocabulary course through a visual path, adaptive recall, a daily study plan, and honest retention reports.

## Current status

Planning and source-copy handoff prepared on October 9, 2026. This folder does not yet contain a newly built runnable app. Claude must implement and verify the platform. No deployment or live Supabase change has occurred.

## Start here

Read [handoff.md](handoff.md), [CLAUDE.md](CLAUDE.md), and [docs/overnight-goal.md](docs/overnight-goal.md). In Claude Code opened in this folder, use the real `/goal` prompt in the last file. Do not create a custom command named goal.

## Intended features

- Today: personalized 5/10/15/20/30-minute plan, due reviews, class targets.
- Path: course units, small lessons, checkpoints, retention milestones.
- Practice: flashcards, unprompted recall, mixed quizzes, context, weak-word repair.
- Words: Arabic/English search, filtering, sorting, source pages and notes.
- Progress: daily tracker, streaks, weekly consistency, delayed recall, class readiness.
- More: reference library, settings, backup/restore, focused owner admin.

## Materials and prior work

`private-materials/` contains byte-identical copies of the three learning PDFs plus `standard1-quran.pdf` from the existing app. `private-content/` contains its original JSON pack. `private-reference/original-app/` contains reference code/docs, without Git history, dependencies, build artifacts, or real environment files. Originals are untouched.

The JSON filename says foundations, but the actual pack spans Parts I–III: 35 lesson records, 467 vocabulary records, 232 example records. These counts are an inventory, not a verification of correctness. Inherited verified flags are not new evidence.

All source materials and extracted course content remain local and gitignored. The GitHub repository stores app code, documentation, schemas, and synthetic fixtures only. The deployable shell must not bundle private course content.

## Planned stack and launch

Next.js App Router + TypeScript + Tailwind/shadcn-style accessible components; IndexedDB local repositories; installable PWA shell; optional Supabase adapter later. Provisional port 3036 (recheck before building). Claude must implement `./start.sh`, `npm run dev`, `npm run build`, and documented test commands. They do not exist at handoff time.

## Phone use

A Mac-local build is not automatically an installed iPhone app. Same-network HTTP can support a limited phone browser preview, but service-worker/offline installation needs a trusted secure context. Claude must prepare an HTTPS delivery plan and a real-device checklist, then collect external deployment approvals at the end. Do not claim physical-iPhone verification from desktop emulation.

## Privacy and classification

Classification: Personal, private course content. Local mode has no account requirement and is suitable only for your trusted device/browser. Hosted owner access must be enforced; local owner settings are not a security boundary. Export progress regularly. Cloud sync is optional and not implemented yet.

## Docs

See [docs/index.md](docs/index.md) for requirements, learning design, architecture, data, security, QA, and release gates. Primary Forge: Ilm & Mastery; secondary: Taqwa. Forge registration is a build-stage task, not completed in this handoff.
