# Acceptance ledger: learning upgrades run

Copied from the goal packet's `acceptance-checklist.md` at the start of the run (2026-10-11, America/New_York). Every row began as NOT STARTED.

A row is PASS only on evidence produced in this run. The evidence for each row, test by test, is in the row of the same id in [completion-report.md](completion-report.md); the commands and their output are in [validation.md](validation.md).

## Implementation rows

| ID | Required result | Status |
|---|---|---|
| I01 | Baseline and worktree inspected, unrelated work and owner data preserved, feature branch and scratch/disposable test set-up established | PASS |
| I02 | Wrong / check / reload / right does not produce an unaided first try | PASS |
| I03 | Hint and reveal, close and reopen, separate-session and stale-tab transitions preserve assistance and exposure status | PASS |
| I04 | Correct original answers, idempotent checkpoints and saves, and save-error recovery remain correct | PASS |
| I05 | Existing events, backups, replay, legacy history, exams, grouped, Arabic and context tasks remain compatible | PASS |
| I06 | Four Meet-only entries give met 4, recall attempted 0, delayed 0, retained 0 across summary, Path, word and Progress | PASS |
| I07 | Four original recognition items with one miss and two correct retries report first-try 3 of 4 and repair 2 of 2 | PASS |
| I08 | Dates before a defensible start are not missed and are not counted as planned obligations | PASS |
| I09 | Started Quran links do not claim known or understood words; a retained display, if supplied, uses retention evidence | PASS |
| I10 | Corpus denominator and exclusions documented and consistent; overlap counted once; attached-particle coverage separate; held entries excluded | PASS |
| I11 | Checked, self-reported and corrected recall are visibly separate; the override workflow is preserved | PASS |
| I12 | Study-date gaps versus elapsed and exposure gaps, and intervening practice, are honestly labelled | PASS |
| I13 | First-practice milestone and set-up and batch-size labels describe their actual evidence and policy | PASS |
| I14 | A never-resolving cloud request times out; the in-flight guard releases; a later retry succeeds without duplicates or a false "synced" | PASS, against the local stand-in service |
| I15 | Locally saved, pending cloud, cloud acknowledged and device-only data are distinct; owner profile, key and update policies unchanged | PASS, against the local stand-in service |
| I16 | Today, Path and Progress foreground a clear next action and useful metrics; every existing feature remains reachable | PASS |
| I17 | Responsive Arabic and English, diacritics, controls, focus, reduced motion, text resizing and errors work | PASS, in emulated browsers; a physical phone is gate G03 |
| I18 | Build, update and private-content boundaries preserved | PASS |
| I19 | The final implementation and the appropriate regressions pass | PASS |
| I20 | Local branch, diff and checkpoints are reviewable and the runtime is concrete | PASS |
| I21 | Status, docs, changelog and run records describe the final implementation and the outstanding gates | PASS |
| I22 | An evidence-backed final report exists and its results are surfaced in the conversation | PASS |

No implementation row was moved to a gate, and none was passed on a different result from the one it asks for. Two rows carry a qualifier because of where their evidence comes from, not because part of them is unbuilt.

## Preparation rows

| ID | Required preparation | Status | Deliverable |
|---|---|---|---|
| P01 | One-lesson concept, grammar and phrase pilot with reuse of existing components | READY FOR REVIEW | [pilot-spec.md](pilot-spec.md); `src/domain/concepts.ts`, `tests/unit/concepts.test.ts` |
| P02 | Reserved unseen-context assessment with no teaching leakage and a preserved first response | READY FOR REVIEW | [unseen-assessment-spec.md](unseen-assessment-spec.md) |
| P03 | Four-week personal learning evaluation using actual elapsed delays and exposure history | READY FOR REVIEW | [evaluation-protocol.md](evaluation-protocol.md) |
| P04 | Content, diacritic, context, translation and rights review packet | READY FOR REVIEW | [content-review-packet.md](content-review-packet.md) |
| P05 | Target-device, live-service and recovery verification packet | READY FOR REVIEW | [device-verification-packet.md](device-verification-packet.md) |

READY FOR REVIEW means the document exists and says what would have to be true. It is not an approval, a device result or a learning result. No reviewed content was found in the repository (every entry's recorded evidence is an automated check or the build agent's), so nothing was activated.

## External gates

In [gates.md](gates.md). All open; none was closed, and none was treated as closed.
