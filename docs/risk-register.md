# Risk register

| Risk | Impact | Mitigation | Status 2026-10-10 |
|---|---|---|---|
| Overnight finish expectation | High | Staged goal, checkpoints, honest report | Closed: local release complete; external gates listed |
| Mac-only mistaken for iPhone-ready | High | Trusted https and physical-device gate | Open: stated in every report; device test pending |
| Incorrect sacred text or meaning | High | Source evidence, quarantine, separate assertions | Reduced: 232/232 ayahs match a published text; words unverified by a person; 1 held back |
| PDF extraction corrupts Arabic | High | No OCR trusted; letters compared only | Reduced: Arabic never taken from the PDF; other two lists not imported |
| Source leak via build or Git | High | Ignore rules plus scans | Mitigated: both scans clean on every build and before each push |
| Lost or duplicate progress | High | Atomic commands, idempotency, restore and concurrency tests | Mitigated on this Mac: unit and browser tests pass |
| Browser eviction or quota | High | Backup, restore, storage diagnostics | Open: persistence request and reminders exist; iOS behaviour unknown |
| Inflated mastery or streaks | Medium | Delayed per-skill evidence, active-time and date rules | Mitigated: tested |
| Excess review load | Medium | Time budget, automatic pause of new words | Mitigated in planner; real load unknown until used |
| Unknown class requirements | Medium | Reversible defaults, assignment settings | Open by nature |
| Live cloud or Forge disruption | High | Prepare first, change nothing live | Avoided: nothing live was touched |
| Future cloud conflict or auth | High | Owner binding, outbox, conflict tests before activation | Deferred: not built |
| Safari cannot show stored PDFs inline | Medium | New-tab and save fallbacks | New, open (L1) |

Implementer owns mitigation evidence; owner owns external activation acceptance. Update status after actual checks.
