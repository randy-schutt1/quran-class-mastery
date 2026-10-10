# Product intelligence and reporting

Domain: Quranic vocabulary, language learning and personal class study. Objects: sourced words/forms, skills/cards, lessons, review events, plans, sessions and notes.

## Metrics

- Coverage: introduced unique available items / selected verified-or-eligible course items; disclose missing/quarantined content separately.
- Unaided delayed recall: eligible correct attempts / eligible attempts after declared delay, broken down by skill; show numerator/denominator, window and sample size.
- Recognition accuracy separate from free recall, production, audio and contextual results.
- Due/overdue counts; backlog minutes estimated from actual pace or labeled defaults.
- Current/best qualifying-study streak; daily goal attainment; weekly planned-day adherence.
- Retention milestone count based on the documented policy, not XP or card views.
- Class readiness: assignment coverage + matching-skill checkpoint results, with untested areas stated. No single opaque probability of passing.

Exclude hinted responses, same-session answer leakage and demo data from unaided delayed metrics. Keep attempted-but-wrong in denominators. Missing evidence is untested, not mastered. Estimated corpus coverage requires sourced frequencies, morphology mapping and overlap handling; otherwise omit it.

## Recommendations

Overdue review → bounded recovery session; recurrent failure → contrast/source explanation; weak class topic → assignment drill; review burden rising → reduce new words; stable words → longer scheduler interval; missing evidence → a delayed checkpoint. Each suggestion states the reason and opens the exact next action.

## Reports

Session summary and weekly printable report: actual minutes, introduced items, delayed recall counts by skill, consistent days, weak concepts, content gaps and next plan. CSV for learning events/word status and JSON for complete recovery. Reports never expose private content to remote services without explicit future activation.

## Expansion

After 30 days, improve pace estimates and scheduler fitting if enough history; no model-generated insight unsupported by records. Analytics can be deterministic in V1. Confidence helps identify confident errors but is optional, not an extra tap every card.

## As built — 0.1.0 (2026-10-10)

Implemented in `src/domain/reports.ts`, `mastery.ts`, `streaks.ts`, `xp.ts`.

| Measure | Definition in code |
|---|---|
| Recall after a gap | scored attempts with `gapDays >= 1`, not a same-session repeat, not right after reading; correct = unaided. Shown as n of N for 7 days, 30 days, all time, per skill. Under 10 attempts is labelled a small sample; zero is "Not tested yet" |
| Stages | New, Learning, Strengthening (one delayed unaided success), Maintaining (milestone rule met), Needs refresh (was strengthening or better, then missed or well overdue) |
| Weak word | two or more non-successes in its last four attempts, or a miss on the last |
| Study day / goal day | at least one retrieval attempt / active time reached the goal snapshot for that day |
| Streak | consecutive planned days studied; rest days neither break nor are required |
| Class readiness | counts for the assigned lessons plus the last preparation exam; no pass probability |

Recommendations are rule-based and state their reason: backlog notice on Today, the next action on the session summary, repair on Progress, plan warnings when a class target does not fit. Corpus-coverage percentages are not shown anywhere because the pack has no frequency data.
