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
