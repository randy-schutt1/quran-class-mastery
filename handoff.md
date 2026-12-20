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

## 2026-12-19 — course files untracked (branch `chore/untrack-course-pack`)

The GitHub repository is public. Asked, the owner chose to remove the course from it rather than make it private. `course/pack.json`, `course/ayah-links.json` and `course/repeated-ayahs.json` are untracked and kept in `private-content/course/` (see `course/README.md`, `docs/decision-log.md`). On the branch only; not pushed, merged or deployed.

When it is merged and pulled into the main checkout, Git deletes the three files from `course/` there. Copies are already in `private-content/course/` in the main checkout, checked by SHA-256 against the tracked files on 2026-12-19:

| File | SHA-256 |
|---|---|
| `pack.json` | `c711a8e1f2082ba00513fc24c4752e4415a88dcb5057fed6cf0b0e4d58b34cd1` |
| `ayah-links.json` | `40d098b34d0a2fb40ee3ab11cf1e63e52e630b7b610f312c5c7ae5f7d120cf32` |
| `repeated-ayahs.json` | `ab6811139bb9bd895d6349b30ca47046b27b64eac2912790b4ec6207647655ad` |

Git deployments are off (`"git": {"deploymentEnabled": false}` in `vercel.json`, owner's choice 2026-12-19), so a merge no longer starts a Vercel build. Publish with `npm run deploy` from the main checkout; it uploads these three files and nothing else from `private-content/`.

## External blockers

- **The course is still in the public repository's history and on its other branches.** Untracking removes it from `main` from this commit on, not from before. `course/pack.json` is in 3 commits on `main` (from `1a04bf4`, 2026-10-10), `course/ayah-links.json` in 4, `course/repeated-ayahs.json` in 1 (`813cad7`, 2026-11-09). All 12 other branches on GitHub still hold `course/pack.json` (and the other two where they existed by then) at their tips (13 heads in all, checked with `git ls-remote` on 2026-12-19), and the 17 pull requests keep read-only refs (`refs/pull/*`) that a push cannot change. GitHub showed 0 forks on 2026-12-19; anyone who cloned the repository or a cache of it may still hold a copy, and that cannot be checked from here. The Vercel production deployment of 2026-11-10 recorded the repository as private, so it became public after that (when exactly is unverified).
  - Owner's decisions (2026-12-19): keep the repo public and untrack the files (PR #18, merged); delete the other branches on GitHub (done: all 12 deleted, `main` is the only branch; backup bundle at `private-content/branch-backup-2026-12-19.bundle`); no history purge was asked for. The files therefore remain in `main`'s history (3–4 commits) and in 17 pull-request refs until the owner chooses a purge or making the repo private.
  - Published 2026-12-19 from this Mac with `npm run deploy`: live build `mxv5jsm3`; `scan:hosted` reported the course identical to `private-content/course/` and no course text anywhere else.
  - Options: (1) make the repository private (`gh repo edit randy-schutt1/quran-class-mastery --visibility private --accept-visibility-change-consequences`), which hides history, branches and pull requests at once; (2) rewrite history to remove the three files (`git filter-repo --path course/pack.json --path course/ayah-links.json --path course/repeated-ayahs.json --invert-paths` on a fresh mirror clone, then force-push every branch and tag), and ask GitHub Support to purge the pull-request refs and cached views; this changes every commit hash; (3) delete the stale branches, which removes the copies at their tips but not from history.
  - How to verify: `gh repo view randy-schutt1/quran-class-mastery --json visibility` for (1). For (2) and (3), in a fresh clone: `git log --all --oneline -- course/pack.json course/ayah-links.json course/repeated-ayahs.json` prints nothing, and `gh api repos/randy-schutt1/quran-class-mastery/contents/course/pack.json?ref=<branch>` returns 404 for every branch.
- **Publishing after the merge needs this Mac.** Run `npm run deploy` from the main checkout once it has pulled the merge; then `npm run scan:hosted` (part of `deploy`) must report the host's course identical to `private-content/course/pack.json`. Git deployments are off (owner's choice 2026-12-19), so nothing publishes from GitHub any more.
