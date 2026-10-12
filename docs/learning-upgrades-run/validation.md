# Validation record: learning upgrades run

Every result here was produced in this run. Each entry says where it ran and against what. "Scratch copy" is the isolated copy described in `checkpoint.md`; nothing here ran against the owner's history, the live database or the hosted site.

## 1. Baseline (before any change)

- Repository: branch `main` at `a3448b6`, version 0.10.0, `git status` clean. New branch `learning-upgrades`.
- Running copies: port 3036 answered `/health.json` as version 0.9.0, mode local. Left as it was.
- Goal packet: the six files' SHA-256 values match `packet-manifest.json`.
- Scratch copy, unchanged source, 2026-10-11 21:32:
  - `npm run typecheck`: clean.
  - `npm run lint`: clean.
  - `npm run test`: 17 files, **324 passed**, 0 failed, 35.8 s.
  - `npm run build`: build `mv4kv5x6`, 143 files, 5.27 MB. Scan: 144 files, course text only in the four course files, no forbidden files, no credentials.

### Audited defects reproduced on the unchanged build

A throwaway browser script (kept in the scratch folder, not in the repository), phone Chromium 390 by 844, synthetic course, disposable profile:

| Sequence | What the unchanged build recorded |
|---|---|
| Typed recall: wrong answer, Check, reload, type the answer that had been shown, Continue, end the session | After the reload the card was blank and the feedback gone. One event: `correct`, unaided, rating `good`. Summary: "Unaided correct 1", "Missed or shown 0". |
| Typed recall: take a hint, reload, answer | The hint note was gone after the reload. One event: `correct`, unaided, `hintCount` 0. |
| Typed recall: "I don't know, show me", then end the session, then a new session with the same word | 0 events for the shown card. In the new session the word was saved `correct`, unaided, scored. |
| Meet stage of four words with one wrong choice | Summary: "New words introduced 4", "Recall attempts 0", milestone "First study day. You completed your first recall attempt." Progress: "0 words started"; By exercise, under "First tries only": "Choose the meaning 5 of 6". None of the six events was flagged as a repeat. |

Screenshots of these states are in the ignored `evidence/learning-upgrades/baseline/` folder.

## 2. First-response protection

- Unit, repository: `tests/unit/evidence.test.ts`, **26 tests, 26 passed**. They cover the checkpoint's rules, a card answered after each kind of interruption, ownership between tabs, a failed checkpoint save, ending a session with each kind of exposed card, starting a session over an open one, a failed save while ending, cards with several words, answers from before the protection, and a backup and restore.
- Browser, scratch copy, `tests/e2e/evidence.spec.ts`, **8 tests**: a wrong typed answer through a reload; a hint, "show me" and a turned flashcard through a reload and a closed-and-reopened tab; a second tab taking the session over; an answer seen in one session and asked again in the next; a choice and a word shown to be read; a matching board; written Arabic; a failed first save with repeated taps.
- Browser, built-in course, `tests/e2e/exercises.spec.ts` "each kind of exercise, reloaded after it has shown its feedback…": five kinds came up in the first lesson's first step and were each interrupted and restored at 390 wide with the fit, finger-size and accessibility checks: missing word of an ayah, shared-meaning "tap every one", choose the meaning, find the word in the ayah, typed meaning. That lesson has no matching board (its words share meanings) and brought up no letter tiles; both are covered on the synthetic course above.
- After the change, the baseline's four sequences give: `incorrect`, not unaided, "Unaided correct 0, Missed or shown 1"; `correct` with `hintCount` 1, not unaided; one `revealed` answer saved when the session ends, and the same word in the next session saved as practice with `lastSeenAt` set and counted under "Correct, seen recently".

## 3. Reports

- Unit, repository: `tests/unit/reports.test.ts`, **17 tests, 17 passed**. One reads the real links file, text and pack and holds the file's counts to what the app computes.
- Two tests that existed before were changed, because the shape of the report they read changed and for no other reason: `backup.test.ts` "separates introduced, delayed-tested and stable" (the eight flashcard answers it counts are now under "marked by you", 7 of 8 as before, with "checked by the app" empty) and `path.test.ts` "reports the first later-day recall…" (first tries read from `.first`). No other existing unit test was edited.
- Browser, scratch copy, `tests/e2e/reports.spec.ts`, **4 tests**: the Meet-only walk through every screen with a Sunday start; recall after a gap with a checked answer, a correction and a miss; Today's one next action in four states; and, on the built-in course, Words in ayahs after a failed recall, after a recall three days on, and after a lapse.
- Eleven existing browser assertions were updated for wording that changed on purpose (introduced to met; "You know" to "forms of words you have started"; the weekly report's two columns; a folded Progress section opened before it is read). Listed in the diff of `core.spec.ts`, `features.spec.ts` and `real-pack.spec.ts`.

## 4. The links file

- `node scripts/link-ayahs.mjs --check` before any change: "course/ayah-links.json matches its sources."
- After adding six counts to the script, `node scripts/link-ayahs.mjs` (the plain run; the hold-examples pass was not run). Compared with a copy of the file from before: `counts` differs; `ayahs` (every link), `vocab` and `sources` are identical. `course/pack.json` and `course/link-rules.json` have the same SHA-256 as before.
- New counts: `textWords` 77,433; `textWordsInSkippedAyahs` 50; `textWordsWholeLinked` 50,608 (65.36%); `textWordsAnyLinked` 57,799 (74.64%); `ayahsWholeLinked` 6,081; `ayahsEveryWordLinked` 218. They equal the audit's independent recount. For usable entries the app computes 50,527 and 57,737.
- `--check` again afterwards: matches.

## 5. Do the tests bite

Each rule was removed in turn in the repository's working tree, the relevant unit tests were run, and the file was put back (checked with `git diff --stat`).

| Removed | Tests that then failed |
|---|---|
| The saved answer ignores the checkpoint | 7 of 24 |
| A first answer can be replaced by a later one | 1 |
| Ending a session saves nothing for the open card | 6 |
| Another tab may write a checkpoint | 1 |
| The last-seen time is not recorded | 2 |
| A returning card keeps its checkpoint (one of two removals) | 0: the other removal still clears it. With both removed, 2 failed |
| A card that came back counts as a first try | 3 of 17 |
| Days before the start are planned | 1 |
| The 30-day window ignores the start | 2 |
| A word seen the same day counts as recall after a gap | 2 |
| A correction by hand counts as checked | 2 |
| Across midnight only the study date is compared | 1 |
| An attached particle makes a word count as linked | 3 |
| A lapsed word stays in the "recalled after a gap" view | 1 |
| A met-only word is counted as new | 1 |
| A stalled call is reported as "could not be reached" | 4 of 10 |
| The owner's own approval is enough to show a concept card | 1 of 12 |
| The first-day milestone always says recall | 1 |

## 6. Request limits and layout

- Unit, repository: `tests/unit/timeout.test.ts`, **10 tests, 10 passed**, using the real HTTP transport with `fetch` replaced by one that passes calls to the in-process database or never answers.
- Browser, scratch copy, `tests/e2e/profile.spec.ts` "when the database stops answering…" (desktop Chromium and phone WebKit; the profile spec has never run in phone Chromium): the stand-in service was made to accept and never answer, then to act and never answer, then to answer. The panel's four lines were read in each state and the database's event count checked: nothing twice.
- Browser, `tests/e2e/layout.spec.ts` "at twice the text size…": first run in phone WebKit reported `/: 37px wider`, `/: control off the side: Change plan`, `/path/: 67px wider`, `/report/: 60px wider`. Phone Chromium reported none. After the three fixes both pass. Screens checked: Today, Path, a lesson, Progress (folded and open), Words in ayahs, Words, a word, Settings, the weekly report, a typed card with its feedback, and that card restored.
- Set-up and Settings wording was read in the built pages: "Path steps of up to five new words", "Path steps still hold at most five new words", and the Settings hint that six or seven changes only a lesson's own review session.

## 7. The final tree

Commit `931cb62` plus one later line in a test file (below). Scratch copy, 2026-10-11, 22:55 onward.

| Command | Result |
|---|---|
| `npm run typecheck` | Clean (exit 0) |
| `npm run lint` | Clean |
| `npm run test` | 21 files, **389 passed**, 0 failed, 0 skipped, 42.8 s. 324 existed before; 65 are new. The same in the repository with the machine idle: 389 passed, 41.1 s |
| `npm run build` | Build `mv4nucum`, 142 files, 5.29 MB (0.10.0 at the baseline: 143 files, 5.27 MB). Scan: 143 files, course text only in the four course files, no forbidden files, no credentials |
| Wording, read in the built files | Present: the three corrected set-up and Settings lines, "You completed your first practice", "Not saved, so not checked yet", "did not answer in time". Absent: "up to seven new words at a time", "You know ", "Every word known", "first try in this session", "New words introduced" |
| `npx playwright test` (first whole run on this build) | 140 tests, 23.4 min: **138 passed, 1 skipped, 1 failed**. Skipped: the keyboard focus test in WebKit, as in every earlier run of this project. Failed: the new real-course reload test, in phone WebKit only |
| That failure | The test looked once for the summary's "next" block and, not finding it yet, stopped two sessions early (3 kinds of card seen where it requires 5). The app was right; the test did not wait. It now waits. It had passed in WebKit in the run before |
| The same test again, `--repeat-each=3`, three configurations | **9 of 9 passed**, 3.5 min. Five kinds restored each time |
| `npx playwright test` (second whole run, same build, with that one line) | 140 tests, 23.5 min: **139 passed, 1 skipped, 0 failed**. Skipped: the keyboard focus test in WebKit |
| A second scratch copy built with `QCM_BUNDLE_TRANSLATION=1` (this Mac only): build `mv4otv1r`, 144 files, 7.19 MB, translation and proposals inside, scan clean for a build of that kind. `npx playwright test exercises` on ports 3066 and 3067 | **12 of 12 passed**, three configurations, 3.4 min, the two-language exercise test among them |

Earlier whole runs, for the record: on the Phase 1 build, 114 tests, 113 passed, 1 skipped, 0 failed, 17.4 min. A second whole run on a later build was stopped at 113 passed with 3 failures, all three one test in three configurations whose expected label had been changed in the app after the run began; it was stopped because the build was about to be replaced.

A unit run made while a browser run was using the machine failed once: an existing test that builds every stage of the real course ran 20.4 s against its 20 s limit. Nothing was changed for it. The same tree passed 389 of 389 with the machine idle, twice.

Not run: `scripts/check-updates.mjs` with a real 0.5.0 build (no change to `src/lib/keep-current.ts`, `scripts/sw-retire.js`, `scripts/build-app.mjs` or `AppShell.tsx`; the two tests in `updates.spec.ts` did run, in phone Chromium and phone WebKit); `npm run scan:hosted`, `npm run e2e:hosted` (nothing was published); `npm run files:check`, `files:prepare`, `files:upload` (nothing in private storage was touched).

## 8. What was not touched, checked at the end

- `main` is at `a3448b6`, as at the start. The branch was never pushed: `git branch -r` shows no `learning-upgrades`.
- `./out` in the repository: `out/version.json` and `out/build-info.json` unchanged from the start (the owner's 0.9.0 build). Port 3036 answers as 0.9.0, from the same process as at the start.
- Not in the diff against `main`: `src/lib/passphrase.ts`, `src/lib/keep-current.ts`, `scripts/sw-retire.js`, `scripts/build-app.mjs`, `supabase/`, `vercel.json`, `next.config.ts`, `package.json`, `package-lock.json`, `src/domain/scheduler.ts`, `src/domain/path.ts`, `src/domain/planner.ts`, `src/domain/stages.ts`, `course/pack.json`, `course/link-rules.json`, everything under `quran/`.
- `.env.local` was not read into any command's output, copied or changed. The scratch copies have an env file of their own that names only the local stand-in.
- No request was made to the live database, to private storage or to the hosted site.
- Working files in the ignored `work/` folder that their own tools rewrote: `ayah-links-report.json` and `example-link-review.json` (by the links script), and `translation-candidates.json` (by a unit test that runs the alignment script on every unit run, as it always has; it now records the links file's new checksum).
- Test browsers: disposable profiles, the synthetic course or the built-in course, and the local stand-in service. No sync code, passphrase or files code of the owner's was used.

## 9. After the run: the merge and the live site (2026-10-12)

On the owner's "Merge and publish". Everything in sections 1 to 8 was written before this and is unchanged.

| Where | Command or check | Result |
|---|---|---|
| Scratch copy, commit `24b31eb` (0.11.0) | `npm run check` | Typecheck and lint clean; 21 files, **389 passed**, 0 failed; build `mv51lyjq`, 142 files, 5.29 MB; scan clean |
| The same | `npx playwright test` | 140 tests, 23.5 min: **139 passed, 1 skipped, 0 failed**. Skipped: the keyboard focus test in WebKit |
| Repository | `npm run scan -- --git`; `node scripts/link-ayahs.mjs --check` | Clean, 248 files; matches |
| GitHub | Pull request 11, the host's preview build of `24b31eb` | Passed. Squash-merged as `eaaed67`; the tree is the branch's |
| Live site | `/health.json`, `/version.json` | 0.10.0 before the merge; 0.11.0, build `mv52otdi`, under two minutes after |
| Live site | `npm run scan:hosted` | Clean. Course files identical to the repository's; translation and proposals not on the host |
| Live site | `npm run e2e:hosted` (core, updates, layout, real-pack, exercises, own-files; three configurations) | 69 tests, 13.7 min: **61 passed, 8 skipped, 0 failed**. Skipped, as for every release: the two-device passphrase test (3), the update-arrival test (3), the offline and backup test in desktop Chromium (1), the keyboard focus test in WebKit (1). The first needs the stand-in database and storage, the second rewrites the served `version.json`, the third was written for the local build; none of the three can run against the live site. The two new tests ran there: each kind of exercise reloaded after its feedback, and twice the text size |
| Port 3036, on the owner's second yes | Published `main` built in a scratch folder (build `mv530095`), copied over `./out`; clean headless Chromium and WebKit | Answers as 0.11.0 from the same process. No errors, no service worker, nothing cached, no address contacted but its own |

Still not run or seen: a physical iPhone; the live database with a silent request; the owner's own history under 0.11.0; `scripts/check-updates.mjs` with a real 0.5.0 build.
