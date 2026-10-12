# Checkpoint: learning upgrades run

Updated after each milestone. On resuming: read this file, `acceptance.md` and `git status`, then go on from "Next".

## Where the work is

- Repository: `apps/quran-class-mastery`, branch `learning-upgrades`, cut from `main` at `a3448b6` (version 0.10.0, clean tree) on 2026-10-11.
- Last verified commit: see `git log -1` on the branch; each milestone below names its own.
- Squash-merged to `main` as `eaaed67` (0.11.0, pull request 11) and published on 2026-10-12, on the owner's "Merge and publish". The branch is on GitHub and holds nothing `main` lacks.

## What must not be touched

- `./out` in the repository: the owner's copy on port 3036 serves it (0.9.0 when the run began). Nothing in the run built into it. After the run, on the owner's yes, the published 0.11.0 was copied into it.
- The owner's study history in any browser. Tests use disposable browser profiles and the synthetic course.
- The live database, private storage, the hosted site, `.env.local`.

## Scratch copy and test origins

- Scratch copy: a folder under the session's scratch directory, made with `rsync` from the working tree (no `.git`, no `out`, no env files), with `node_modules` cloned by `cp -cR`.
- Its `.env.local` holds only `NEXT_PUBLIC_SUPABASE_URL=http://localhost:3047` and a placeholder key, so a scratch build can talk to the local stand-in service and to nothing else.
- Browser tests: app on port 3046, stand-in service on 3047 (`playwright.config.ts` defaults). Preview of the finished build: port 3056.

## Commands that are safe to run again

In the scratch copy only:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
npx playwright test
```

In the repository (no build): `npm run typecheck`, `npm run lint`, `npm run test`, `npm run scan -- --git`, `node scripts/link-ayahs.mjs --check`.

## Milestones

| When | Milestone | Commit |
|---|---|---|
| 2026-10-11 21:38 | Baseline inspected, scratch copy made, baseline checks green, audited defects reproduced on the unchanged build | `48aae80` |
| 2026-10-11 22:27 | Phases 1 to 3: first-response protection, reports, request limits, Today and Progress | `6f152ed` |
| 2026-10-11 22:54 | Review packets, the content gate, fuller tests, project docs | `931cb62` |
| 2026-10-11, end of run | Final checks recorded; completion report | `feaec99` |
| 2026-10-12 05:50 | Version 0.11.0; checks again on that commit; merged and published; live checks | `24b31eb` on the branch, `eaaed67` on `main` |

## Uncommitted work

None when the run ended.

## State when the run ended

Every implementation row of `acceptance.md` is PASS and every preparation row is READY FOR REVIEW. The gates in `gates.md` are open. Nothing is in hand.

- A running copy of the final build: http://localhost:3056 (build `mv4nucum`), from the scratch copy, started through the entry `qcm-learning-upgrades` in `.claude/launch.json`. It is not connected to the owner's database.
- A second scratch copy, `qcm-tr`, holds a build that carries the verse translation, for the exercise tests. It must never be published or copied anywhere.
- Both scratch copies are under the session's scratch directory and can be deleted at any time. Nothing depends on them.

## Next

The merge is done. What is left is the owner's: `docs/approval-queue.md` items 14 to 17 and the gates in `gates.md`. The copy on port 3036 is at 0.11.0 (the owner's yes of 2026-10-12, for that version only).
