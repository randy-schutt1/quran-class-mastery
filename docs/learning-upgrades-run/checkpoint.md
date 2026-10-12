# Checkpoint: learning upgrades run

Updated after each milestone. On resuming: read this file, `acceptance.md` and `git status`, then go on from "Next".

## Where the work is

- Repository: `apps/quran-class-mastery`, branch `learning-upgrades`, cut from `main` at `a3448b6` (version 0.10.0, clean tree) on 2026-10-11.
- Last verified commit: see `git log -1` on the branch; each milestone below names its own.
- Not merged, not pushed, not published. `main` is unchanged.

## What must not be touched

- `./out` in the repository: the owner's copy on port 3036 serves it (0.9.0 when the run began). Nothing in this run builds into it.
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
| 2026-10-11, end of run | Final checks recorded; completion report | see `git log -1` |

## Uncommitted work

None when the run ended.

## State when the run ended

Every implementation row of `acceptance.md` is PASS and every preparation row is READY FOR REVIEW. The gates in `gates.md` are open. Nothing is in hand.

- A running copy of the final build: http://localhost:3056 (build `mv4nucum`), from the scratch copy, started through the entry `qcm-learning-upgrades` in `.claude/launch.json`. It is not connected to the owner's database.
- A second scratch copy, `qcm-tr`, holds a build that carries the verse translation, for the exercise tests. It must never be published or copied anywhere.
- Both scratch copies are under the session's scratch directory and can be deleted at any time. Nothing depends on them.

## Next

Nothing, until the owner answers. The questions are in `completion-report.md` under "Gates", and in `docs/approval-queue.md` items 12 to 17.

If the owner says to merge: set the version to 0.11.0 in `package.json` (and the changelog heading), run `npm run check` and the browser suite in a scratch copy on that commit, push the branch, open the pull request, merge when asked, then `npm run scan:hosted` and `npm run e2e:hosted`. Updating port 3036 is a separate yes.
