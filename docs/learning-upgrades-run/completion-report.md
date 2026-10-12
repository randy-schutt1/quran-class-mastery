# Completion report: learning upgrades run

Run of 2026-10-11 (America/New_York), from the goal packet of the same day. Branch `learning-upgrades`, local only, cut from `main` at `a3448b6` (0.10.0).

**In one paragraph.** Every implementation-ready item of the audit is built and tested on this Mac. A card now saves what it is about to show before it shows it, so the reproduced defect (wrong answer, Check, reload, type the answer just read, saved as an unaided first try) no longer exists, in any exercise. Reports tell met from recalled, first tries from repeats, days before the start from missed days, and answers the app checked from answers the learner marked or corrected. Database calls have a time limit. Today has one next action and Progress folds its detail away. The comprehension pilot and the unseen-context assessment are **specified and gated, not built and not active**: no teaching content was written. Nothing was merged, pushed, published, uploaded or migrated, and the owner's copy on port 3036 was not touched.

**After the run.** On 2026-10-12 the owner said "Merge and publish". The branch was merged to `main` as 0.11.0 ([pull request 11](https://github.com/randy-schutt1/quran-class-mastery/pull/11)) and published; the checks made then are in section 9 of [validation.md](validation.md). The rest of this report is as written at the end of the run, before the merge, and is left that way.

**What this does not show.** That study is more effective. No learner result exists. Nothing ran on a physical iPhone or against the live database.

## Final checks

All in the scratch copy unless stated. Full detail, with the failures met on the way and how each was resolved, is in [validation.md](validation.md).

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm run lint` | Clean |
| `npm run test` (unit) | 21 files, **389 passed**, 0 failed, 0 skipped (324 before this run; 65 new) |
| `npm run build` and its artifact scan | Build `mv4nucum`, 142 files, 5.29 MB. Scan clean: course text only in the four course files, no forbidden files, no credentials |
| `npm run scan -- --git` (repository) | Clean: 248 tracked and staged files, course text only in the three course files, no forbidden files, no credentials |
| `node scripts/link-ayahs.mjs --check` (repository) | "course/ayah-links.json matches its sources." |
| `npx playwright test`, three configurations | 140 tests, build `mv4nucum`: **139 passed, 1 skipped, 0 failed**, 23.5 min. Skipped: the keyboard focus test in WebKit, as in every earlier run of this project. This was the second whole run on the build. The first had one failure, in a new test that did not wait for a block of the summary to be drawn; the test was corrected, passed 9 of 9, and the whole suite was run again |
| The same exercise spec on a build that carries the verse translation | Build `mv4otv1r` (this Mac only, never to be published): **12 of 12 passed**, three configurations |
| Tests fail when each rule is removed | 19 deliberate breaks. 18 were caught by at least one test. One removed the second of two safeguards for the same thing and changed nothing; with both removed, two tests failed (validation.md, section 5) |

Not run, and why: `scripts/check-updates.mjs` with a real 0.5.0 build (nothing in the update path or the retiring worker changed; the two update tests in the browser suite did run); `npm run scan:hosted` and `npm run e2e:hosted` (nothing was published); anything against the live database.

## Implementation rows

Every row is PASS on the evidence named. "Unit" is `tests/unit`, "browser" is `tests/e2e`; a browser test ran in desktop Chromium, phone Chromium (390 wide) and phone WebKit unless it says otherwise.

| ID | Result | Status | Evidence |
|---|---|---|---|
| I01 | Baseline inspected; owner data and unrelated work preserved; branch and scratch set-up made | PASS | validation.md section 1; checkpoint.md. `main` and `./out` unchanged at the end (section 8) |
| I02 | Wrong, Check, reload, right gives no unaided first try | PASS | Before: one answer `correct, unaided, good`, summary "Unaided correct 1" (validation.md section 1). After: browser `evidence.spec.ts` "a wrong answer that was checked stays wrong through a reload" (the card returns with its feedback; saved `incorrect`, `restored`; summary "Unaided correct 0, Missed or shown 1"). Unit `evidence.test.ts` "wrong, checked, then offered as right: saved as wrong" |
| I03 | Hint and reveal, close and reopen, another session and a stale tab keep assistance and exposure | PASS | Browser `evidence.spec.ts`: "a hint, 'show me' and a turned flashcard each survive a reload and a reopening"; "a second tab that takes the session over…"; "an answer seen in one session is not a clean first try in the next"; "a choice that was made, and a word that was shown…"; "a matching board keeps its wrong tries…"; "written Arabic…". Unit: the eight tests under "a card that showed its answer cannot be answered again as new" |
| I04 | Right first answers, repeat-safe checkpoints and saves, recovery from a failed save | PASS | Unit: "a right first answer stays right, and is saved once however often it is sent" (three sends, one event, one schedule step, one day credit); "if the checkpoint cannot be saved nothing is recorded, and trying again works"; "if saving the exposed card fails the session is not ended…". Browser: "if the first answer cannot be saved nothing is shown, and trying again checks it once" (two taps on Check, three on Continue, one event) |
| I05 | Old events, backups, replay, legacy history, exams, grouped, Arabic and context tasks still work | PASS | Unit: all 324 tests that existed before still pass unchanged except two whose expected report shape changed (named in validation.md section 3); "answers saved before the protection existed are left exactly as they are"; the backup test. Browser: the whole existing suite; `exercises.spec.ts` "each kind of exercise, reloaded after it has shown its feedback…" on the built-in course |
| I06 | Four words met: met 4, recall attempted 0, delayed 0, retained 0, on summary, Path, word and Progress | PASS | Unit `reports.test.ts` "four words met and picked out…" (no schedule exists). Browser `reports.spec.ts` "four words met and picked out, nothing recalled…": summary, Path, lesson, word page, Words list, Progress, weekly report |
| I07 | Four choices, one miss, two right retries: first tries 3 of 4, repeats 2 of 2 | PASS | The same unit test (raw log unchanged: six answers) and "a card that came back is a repeat even when every answer carries the same time". Browser: Progress, By exercise shows "3 of 4" and "Repeats: 2 of 2"; Matching "4 of 4", with the per-word count explained |
| I08 | Days before the start are neither missed nor planned | PASS | Unit: four tests under "days before the learner started…" (a Sunday start, imported history, rest days and a plan change, both clock changes of 2026 and another timezone). Browser: Today's week strip, Progress "Since you started… out of 1 planned", the calendar, the weekly report |
| I09 | Linked words are not called known; the narrower view uses retention evidence | PASS | Browser `reports.spec.ts`, built-in course: after a failed first recall the words are lit as "forms of words you have started", the page holds none of "you know", "known", "understand", "can read"; the second view is empty, then lit after a recall three days on, then empty again after a miss. Unit: "a word answered wrongly once is started, and is not in the recalled-after-a-gap set; a lapsed word leaves that set" |
| I10 | One documented denominator; overlap once; attached particles apart; held entries out | PASS | Unit, on the real files: "the counts in the links file are the counts the app works out from the same files" (77,433; 50,608; 57,799; usable 50,527 and 57,737). The links file was remade by its script: links, entries and sources identical, six counts added (validation.md section 4). Browser: the screen shows the usable figures and states the denominator |
| I11 | Checked, self-marked and corrected recall are separate; the override still works | PASS | Unit: "each kind of exercise has one tier…", "checked, self-marked and corrected answers are counted apart, and a miss stays in". Browser `reports.spec.ts` "recall after a gap keeps app-checked answers, a correction by hand…": "1 of 2" checked, "1 more answer was counted right by your own correction", and the corrected answer is still saved right and moved its schedule |
| I12 | Study-date gaps, elapsed time and practice in between are labelled | PASS | Unit: "a later study date is not a day: an answer just after midnight is kept out, and the hours are reported"; "a word on screen earlier the same day, in another session, is not recall after a gap"; "'a week on' says what it rests on". Browser: the panel's own words and hours |
| I13 | The first-practice milestone and the set-up and batch-size wording are true | PASS | Unit: the milestone's wording with and without a recall. Browser: the milestone on the summary and on Progress says practice. Set-up and Settings wording changed to the Path's limit of five; read in the build (validation.md section 6) |
| I14 | A request that is never answered ends; the guard lets go; a later sync sends everything once | PASS (against the stand-in) | Unit `timeout.test.ts`, with the real HTTP transport and `fetch` stalled: "lets go of its guard, says nothing is confirmed, and a later sync sends everything once"; "if the database stored the answers and the reply never came…". Browser `profile.spec.ts` "when the database stops answering…" (desktop Chromium and phone WebKit) |
| I15 | Saved here, waiting, confirmed and device-only are told apart; profile, key and update policy unchanged | PASS (against the stand-in) | The same browser test reads all four lines in each state. `src/lib/passphrase.ts`, `src/lib/keep-current.ts`, `scripts/sw-retire.js`, `supabase/` are not in the diff. `docs/cloud-and-deployment.md` has the table of what is saved where |
| I16 | One clear next action on Today, Path and Progress; nothing removed | PASS | Browser `reports.spec.ts` "Today offers one next action in each state…": exactly one primary control on a first day, with a session open, with more to do, and back after three days; every place in the navigation still there; all eleven Progress sections present |
| I17 | Responsive Arabic and English, controls, focus, reduced motion, text size, errors | PASS, in emulation | Browser: `layout.spec.ts` at 360, 390, 430 and 1440 (existing); "at twice the text size…" (new; found and fixed three overflows in WebKit); light and dark accessibility scans with every Progress section open; the new session states at all four widths. Automated scans cover WCAG 2 and 2.1 A and AA rules; that is not a claim of conformance. A physical phone is gate G03 |
| I18 | Build, update and private-content boundaries kept | PASS | Scratch build and its scan; repository scan; the links check; the two update tests. No translation or PDF in the build or in Git |
| I19 | The final tree passes | PASS | The table above |
| I20 | Branch, diff and checkpoints reviewable; a concrete build to look at | PASS | Section "How to look at it" below |
| I21 | Docs, changelog and run records say what is so | PASS | CHANGELOG "Unreleased", `log.md`, `docs/project-status.md`, `docs/known-issues.md` (L67 to L76, V11 to V13, four stale lines corrected), decision log (16 rows), and this folder |
| I22 | This report, with its results given in the conversation | PASS | This file |

## Preparation rows

None of these is an approval, a device result or a learning result.

| ID | Deliverable | Status |
|---|---|---|
| P01 | [pilot-spec.md](pilot-spec.md); the gate in `src/domain/concepts.ts` with 12 tests on invented data | READY FOR REVIEW |
| P02 | [unseen-assessment-spec.md](unseen-assessment-spec.md); the leak check in the same file | READY FOR REVIEW |
| P03 | [evaluation-protocol.md](evaluation-protocol.md); the attempts CSV now carries the columns it needs | READY FOR REVIEW |
| P04 | [content-review-packet.md](content-review-packet.md) | READY FOR REVIEW |
| P05 | [device-verification-packet.md](device-verification-packet.md) | READY FOR REVIEW |

## What changed, by file

- **New rules:** `src/domain/evidence.ts` (checkpoints, what an answer may be saved as, evidence tiers, "seen recently"); `src/domain/concepts.ts` (the content gate, unused).
- **Saving:** `src/services/study.ts` (`saveCheckpoint`, `closeOpenCard`, `recordCard`; `endSession` and `startSession` save an exposed card).
- **Exercises:** `src/features/session/tasks.tsx`, `tasks2.tsx`, `tasks3.tsx`, `SessionScreen.tsx`.
- **Reports:** `src/domain/reports.ts`, `streaks.ts`, `mastery.ts`, `quran.ts`; `src/features/data.ts`; `src/services/plans.ts`.
- **Screens:** Today, Path, Lesson, Word, Words, Progress, Weekly report, Words in ayahs, Practice, Welcome, Settings, the profile panel, `src/components/ui.tsx` (`Disclosure`).
- **Network:** `src/services/cloud.ts`, `private-files.ts`, `sync.ts` (one count added to its status).
- **Data made by a tool:** `course/ayah-links.json` (counts only), `scripts/link-ayahs.mjs`.
- **Tests:** five new unit files, three new browser specs, additions to four existing specs, a stall switch in the stand-in service.
- **Not touched:** the scheduler, the Path's rules, the planner, the passphrase, the update check, the database migrations, the course pack, the Qur'an text, the translation.

## What was preserved, and how to undo

- Every answer, schedule, session, plan and setting already saved is read as before. No migration runs: the database's schema version is unchanged.
- The new fields are optional. A copy on 0.9.0 or 0.10.0 reads answers that carry them and rebuilds the same schedules.
- To drop the work: delete the branch. `main` is at `a3448b6` and was never checked out over.
- If merged and then regretted: revert the merge. Answers saved in the meantime keep their extra fields, which older code ignores.

## How to look at it

- The branch: `git log main..learning-upgrades`, `git diff main...learning-upgrades`.
- A running copy: http://localhost:3056, build `mv4nucum`, served from the scratch copy (the entry `qcm-learning-upgrades` in the ignored `.claude/launch.json`). It has the built-in course and an empty, disposable profile. It answers `/health.json` as version 0.10.0, because the version is not changed on the branch; the build name is what tells it from the published copy. **It is not connected to your database**: its profile panel points at the local stand-in, which runs only during tests, so do not type your passphrase into it. It lasts as long as that server and the scratch folder do. To make it again: copy the tree to a scratch folder as `CLAUDE.md` says, `npm run build` there, then `node scripts/serve.mjs --port 3056 --no-local`. Port 3036 is a different copy and was not touched.
- Screenshots of the changed states are in the repository's ignored `evidence/learning-upgrades/`: 40 from desktop Chromium, 38 from phone Chromium, 40 from phone WebKit, and 4 of the unchanged build under `baseline/`. `ev-` are the session screens (a card restored, the failed first save, the leave dialog, summaries), `rp-` the reports, Today and Words in ayahs, `pf-` the profile panel with a silent database, `text200-` twice the text size, `restored-` the built-in course's exercises after a reload. They show the built-in course and are not for sharing.

## Known gaps in what was built

- A flashcard turned over and left unmarked is saved as a miss if the session is ended (L68). The owner may prefer otherwise (approval queue 17).
- A matching board left unfinished at the end of a session is not saved (L69).
- A backup made with a card's answer on screen, then restored, saves nothing for that card (L76).
- "Last recorded card" knows only saved cards (L67).
- Progress figures for recall after a gap will differ from 0.10.0's for the same history (L72).
- The links file's checksum changed with its six added counts. Nothing on a device depends on that. The proposals file in private storage records the old checksum and keeps working; when the files are next prepared on the Mac, a new copy is laid out and needs the owner's upload to match (L77).

## Gates, each with its next action

| Gate | State | Next action, and whose |
|---|---|---|
| G01 Content authority | Open | Owner: name a qualified reader. Then queue A of the content review packet |
| G02 Rights | Open | Owner: the five questions in queue B of the same packet |
| G03 Physical device | Open | Owner, after a merge: sections A and B of the device packet |
| G04 Learner outcomes | Open | Owner: pick a day 0 for the evaluation protocol |
| G05 Live activation | Open | Owner: say "merge and publish", or not. Then the version is set to 0.11.0, the branch is pushed and merged, and the hosted checks are run. Port 3036 is a second, separate yes |
| G06 Optional expansion | Deferred | None needed |
