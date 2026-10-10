# Claude build handoff

## Outcome

Build a private, polished, iPhone-first Quran vocabulary learning platform for the owner. Deliver a working local app with real supplied content, adaptive recall, a visual course path, daily consistency tracker, configurable study plans, quizzes, search, sorting/filtering, progress reports, library, settings, admin, and reliable recovery. Produce a tested deployable app shell and optional Supabase migration/adapter plan without waiting for keys or manual SQL.

## Start sequence

1. Read CLAUDE.md/AGENTS.md and docs/index.md. Planning is already supplied; do not restart ideation or ask the sleeping owner routine design questions.
2. Inspect private-reference/original-app for reusable schema, scheduler, import/export, curriculum, and UI logic. Audit before reusing; original source remains untouched.
3. Inventory/validate private-content and private-materials/source-manifest.json. Preserve original flags, but separate assertions from fresh source checks. Make a safe initial course import usable immediately.
4. Inspect repo/branch state and available tooling. Build on build/local-platform (or a clearly named equivalent), preserving main's planning baseline.
5. Implement sequential milestones in docs/build-plan.md; run appropriate checks at each. Update checkpoints and commit. Continue useful local work through optional integration failures.
6. Complete realistic browser flows and recovery tests. Produce docs/morning-report.md, release notes, known issues, and final approval packet.

## Materials

- private-materials/80-percent-quranic-words-english.pdf
- private-materials/85-percent-quranic-words.pdf
- private-materials/how-to-understand-85-of-quran-bookmarks.pdf
- private-materials/standard1-quran.pdf (existing reference asset; verify suitability and provenance before use)
- private-content/quran-85-part-1-foundations-pack.json (actual title spans Parts I–III; 35 lessons, 467 vocabulary entries, 232 examples)
- private-reference/original-app/ (filtered reference code/docs)

Treat the pack as a valuable initial dataset, not proof of correctness/completeness. Course skeleton in the old app contains 36 slots; pack has 35 records. Reconcile missing lesson IDs and empty prerequisites visibly; no silent 100% completion. Compare overlapping PDFs and deduplicate by concept/form/source rather than concatenate lists. Map book page and PDF page separately.

## Defaults that avoid unnecessary questions

Name Quran Class Mastery; single learner; English meaning recall primary; production and pronunciation optional; 10 min/day initial plan; available choices 5/10/15/20/30/custom; device timezone initially America/New_York; no assumed class deadline; calm warm-neutral/emerald design; no public signup; no required external services.

## Autonomy and boundaries

Implement, install reasonable dependencies, test, fix, document, commit and push safe code to the private GitHub repo. Do not deploy to Vercel, change live Supabase schemas, publish source materials, buy services, or alter unrelated systems. Prepare everything locally and collect remaining external actions in docs/approval-queue.md only after local implementation is reviewable. Tool-level security review may still block an action; do not bypass it.

Use actual /goal, not a custom prompt pretending to supply persistence. /goal does not approve tools or guarantee overnight completion. Mac sleep, rate limits, permission prompts and content accuracy can affect completion. See docs/overnight-runbook.md.

## Completion evidence

Working ./start.sh; build/type/lint/tests pass; Playwright core and iPhone-sized flows; production-build offline/reload verified in a secure desktop context; real local import and study exercised; backups restored; no private data in Git or build; screenshot evidence kept private; actual terminal output reported; pending owner/device/deployment decisions separated. Do not call the whole app enterprise-certified or iPhone-validated from these checks alone.

## Structural audit detail — 2026-10-09

The absent roadmap slot is `part-1-l08` (Types of ما addendum). Determine whether its material is represented in other lesson records or must be sourced separately. Do not add an empty lesson as though it were complete.
