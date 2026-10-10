# User flows and states

| Flow | Happy path | Error/recovery | Empty state |
|---|---|---|---|
| First launch | Choose daily budget/skills → import private pack → Today | Invalid import produces actionable validation; original state untouched | Import real course; optional explicitly labeled demo, kept in separate dataset |
| Daily practice | Start → attempt → feedback → next → summary | Storage failure stops advancement and offers retry/export; no fake saved toast | Maintenance session or plan next unit |
| Early exit | Leave → saved checkpoint → resume same session | Invalid old checkpoint rebuilds remaining queue without losing attempts | No session to resume |
| Path | Unit → lesson → mixed checkpoint → next | Missing source record shown as unavailable; class jump recorded separately | No course imported |
| Search | Query → filter/sort → open word/lesson/source | Clear filters, edit query; normalized search never mutates display Arabic | State reason and provide clear-all |
| Plan | Minutes/days/optional deadline → preview → save | Validate impossible dates/budgets; show estimate limits | Default 10-minute daily plan |
| Backup | Preview contents → export → restore dry run → backup existing → transaction | Bad version/checksum or quota failure leaves original intact | Export still produces valid empty profile |
| Content admin | Preview imported changes → check source → verify/reject → commit version | Show duplicate IDs/dangling links; rollback before replacing content | Source checklist and import action |
| Library | Import file → choose source → open page | Corrupt, missing, quota or unavailable browser viewer: download/open fallback | Add your reference PDFs |

Search scope: words, meanings, lessons, source labels and personal notes; excludes hidden Quran answers during a quiz. Search from outside session preserves the checkpoint; in exam mode it requires leaving the exam, not silently revealing answers.

Word filters: lesson/part, category, skill, mastery, due/overdue, favorites, verification. Sort: course order, Arabic, next due, weakest with adequate evidence, recent, validated frequency. Persist useful list state; counts must reflect actual results. Never claim corpus frequency from fabricated data.

Every screen: deliberate loading, empty, failure, success and offline states. Async taps protected against duplicate submission. Back navigation safe with unsaved content edits. Route reload supported. Every action is mapped in a button audit during QA.
