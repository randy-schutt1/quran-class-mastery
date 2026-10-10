# Expansion guide

Add new course content through staged versioned packs with stable IDs and source evidence; do not hardcode words in UI. Add new skills via domain card types and scheduler tests. Add question modes via shared attempt commands, preserving grading/hint rules. Add reports as projections from immutable events; test denominators/time windows. Theme tokens and typography live in one module.

Cloud activation replaces repository transport, not the learning engine. Use an explicit local-profile-to-owner migration preview. New algorithms require versioned schedules/history and a documented rebuild path. Audio records need source/license and private local availability; no auto-upload. Speech scoring is future experimental assistance with teacher/owner review, not authoritative pronunciation judgment.

Keep offline recovery and privacy gates whenever extending. Reassess maintenance after 30 days based on actual use, recall and review burden. Avoid features with no effect on the owner's next action.

## Pointers for 0.1.0

New pack fields: `src/domain/content.ts` (schemas, `fromV2`), then `scripts/content-audit.mjs` to produce them. New skill: add to `Skill` in `types.ts`, a task view in `features/session/tasks.tsx`, and a branch in `planner.ts`. New practice mode: `QuizMode` in `planner.ts` and the list in `features/practice`. New report figure: a pure function in `reports.ts` with a unit test for its denominator. Schema change: add `version(3)` in `storage/db.ts` with an `upgrade`, and a fixture test beside the existing one. Theme: tokens at the top of `src/app/globals.css`. Sync: implement against `services/backup.ts` `restoreBackup(…, 'merge')`, which already merges by command id and rebuilds.
