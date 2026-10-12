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
| 2026-10-11 21:35 | Baseline inspected, scratch copy made, baseline checks green, audited defects reproduced on the unchanged build | (this commit) |

## Uncommitted work

None at the time of writing.

## Next

Phase 1: save the first response, hints and reveals before feedback is shown (rows I02 to I05).
