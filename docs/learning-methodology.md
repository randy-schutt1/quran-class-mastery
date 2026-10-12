# Learning methodology

## Objective

Maximize durable, usable recall for the available study time. No guaranteed fastest method or exact Quran comprehension percentage. Active recall and retrieval practice overlap; use one coherent system rather than multiple decorative engines.

## Principles

1. Brief encoding: source meaning, form/pronunciation when available, clear context; optional personal mnemonic.
2. Retrieval before reveal: free recall is primary, recognition provides early support. Multiple-choice guessing is not equivalent evidence.
3. Corrective feedback: exact approved answer, accepted alternatives, specific explanation and source link.
4. Spacing across days: one tested scheduler; no fixed magic interval formula.
5. Successive relearning: return on separate occasions after successful recall. Immediate repeats train but cannot establish delayed retention.
6. Interleaving: mix established items/categories/task types. Avoid throwing every near-synonym at a beginner together; deliberate contrast repairs observed confusion.
7. Chunking: manageable 3–7 item starting batches or coherent phrase/form patterns, adjusted from data. Batch sizes are product defaults, not universal cognitive laws. Test components as well as the whole phrase.
8. Transfer: verified Quranic context recognition after basic recall. Root knowledge does not prove knowledge of every derived form.

## Scheduler

Evaluate an established pinned TypeScript FSRS library (record version/license and API documentation); default desired retention 0.90 is a tunable product starting point, not a promise. Distinguish scheduler prediction from measured recall. Cold start uses library defaults; do not pretend personal fitting with inadequate history. Reuse old logic only if it meets correctness criteria. If FSRS is not viable, implement one documented deterministic fallback and expose its actual name; never label an untested heuristic FSRS.

Persist per learner × concept/form × skill (Arabic→meaning, meaning→Arabic, audio→meaning, context, morphology as appropriate). Avoid eagerly creating every card direction: enable useful skills based on study goals. Do not let a recognition-only success promote production mastery. Bury sibling prompts within a session where they leak the answer; account for teaching/reveals before subsequent scored testing.

Ratings: Again = failure/revealed/needed hint; Hard = correct with effort and no hint; Good = correct unaided; Easy = correct effortlessly. Do not encode wrong answers as Hard. Keep outcome, hints, task type and rating separately. Confidence optional at checkpoints; latency informs workload estimates, not an unfair speed grade. No automatic grading of spoken Arabic in V1.

## Quiz types

Flashcard free recall with honest self-grade; introductory recognition with plausible non-ambiguous distractors; typed English answer with approved synonym/normalization rules and manual correction; production with self-grade/optional Arabic keyboard; verified context meaning; verb-form drills only on sourced data. Exam mode shows results afterward. Never mark reasonable alternate meaning wrong merely because a single English string differs.

## Mastery evidence

Visible stages: New / Learning / Strengthening / Maintaining / Needs refresh. Lesson completion is coverage. Retention milestone initially requires unaided successful retrieval on at least three distinct study days with a latest gap of at least seven days, plus a relevant context check where available; configurable, explicitly an app policy. On day one, no false long-term badges. Earlier useful lesson gates may use basic recall to unlock, while retention remains pending. A lapse returns the skill to refresh without deleting achievements/history.

## Priority

Overdue/due reviews → observed weaknesses → near-term class target → new items within budget → transfer. Limit backlog session size and offer a recovery plan. Repeated failures trigger explanation/source review, contrast or smaller chunks. Class deadline mode can add practice but must not manufacture delayed mastery. Missed days do not reset every item to new.

## Research references

- Retrieval/spacing review: https://www.psychologicalscience.org/publications/journals/pspi/learning-techniques.html
- Vocabulary retrieval experiment: https://learninglab.psych.purdue.edu/downloads/2008/2008_Karpicke_Roediger_Science.pdf
- FSRS options and retention/workload tradeoff: https://docs.ankiweb.net/deck-options
- Semantic-set interference: https://www.sciencedirect.com/science/article/pii/S0346251X08000420

These support design principles, not a guarantee that this custom app outperforms every alternative. Measure actual delayed performance and burden over time.

## As built — the Path in steps (0.7.0, 2026-10-10)

The plan and its reasoning are in [path-audit-and-spec.md](path-audit-and-spec.md). What the app now does:

- **Small batches, worked through.** A lesson is split into steps of up to five words, four where a step would hold entries that are easily confused (the course teaches some tight sets: twelve demonstratives in one lesson). Course order is kept.
- **Six stages per step**, each a short session: Meet (read, then pick the meaning), Recall (typed, twice, with other cards between), Arabic from meaning (choose, then a six-word bank), In the Qur'an (find the word, then fill its gap in the ayah just read), Mixed practice (with earlier words), Step check (no hints, results at the end).
- **Receptive before productive, recognition before recall**, and support fades inside a step: four choices then six, same-lesson choices then look-alikes, choosing then typing, the word alone then in an ayah.
- **Ready is not retained.** Passing the check opens the next step today. Holding is still judged only from unaided recall on later days. Three guards stop readiness becoming a sprint: due reviews first, a cap on words not yet recalled on a later day, and the daily new-word limit.
- **Retrieval, not repetition, moves the schedule.** One schedule-moving answer per card per study day. A step done over two days makes its warm-up or its check the first real next-day recall.
- **Mistakes come back spaced**, easier first, then as they were, then once more. A word that keeps failing gets another look beside its look-alikes, is carried forward rather than blocking, and is finally flagged for a different approach.
- **Interference is handled by contrast, after recall.** Entries that share a spelling are asked for together ("give each meaning"); entries that share a meaning are asked for together ("tap every one"); look-alikes get their own drill.
- **Context is meant as form until someone confirms meaning.** Finding a word and filling a gap rest on the form links. Meaning in an ayah counts only on confirmed links.
- **Support fades inside a step and after it.** Choices start among words of the lesson and move to words written nearly like the target; four options become six; the word is first chosen, then built or typed; first met alone, then found in an ayah, then filled into a gap in another ayah. Hints are one tap away while a word is new, a tap further once it has been recalled on a later day, and gone at its milestone.
- **Cards about one word are kept apart** (four other cards between them where the stage allows), because one card refreshes the answer to the next, in whichever direction it asks.
- **Readiness has two parts:** every word of the step typed from memory, and the check as a whole at the pass mark. Neither is retention; a step shows Holding separately, once four in five of its words have been recalled on a later day.
- **Words introduced before steps** are not taught again and lock nothing. Whether each is still held is treated as unknown until the lesson's placement check has asked it once, typed and without hints. That is a retrieval test of the whole set, so what is still known is confirmed in one sitting and study time goes only to what was missed.
- **A translation's wording is not the course's meaning.** Where a person has marked that the published translation words a word differently in some ayah, the learner is shown both side by side and asked nothing. Accepting the translator's wording as an answer there would teach the wrong meaning for the word.
- **What is measured:** Progress → "First recall on a later day" compares words learned in steps with words introduced earlier, and "By exercise" shows first-try accuracy per exercise. These show whether the change helped; passing software tests does not.

## As built: what each figure means (branch `learning-upgrades`, 2026-10-11)

These are the definitions the reports use. Each is a count over saved answers with its denominator. None is an estimate, and none changes an answer or a schedule.

| Term | Meaning | Not |
|---|---|---|
| Met | A usable entry that has been shown as a new word, or is on a recall schedule (the only sign there is for a word scheduled before introductions were recorded, or first asked in a quiz) | Recalled. Nothing is known about memory |
| Recall started | The entry has at least one recall answer, right or wrong: it is on a schedule | Remembered |
| Recalled after a gap | At least one unaided right answer on a later study date than the card's previous scored answer | Holding |
| Holding | The retention milestone is met now, and the entry has not since been missed or left well past its review date | "Ever reached the milestone", which is shown beside it |
| First try | The first answer for a word, in an exercise, in a session | A card that came back after a miss, its confirmation, or a planned second ask: those are repeats |
| Checked by the app | The app compared what was typed, written or chosen with the course | Marked by the learner, or corrected by hand |
| Marked by you | The learner saw the answer and said how it went (flashcards, said aloud, the word in an ayah) | Checked |
| Corrected by hand | The app's check said wrong and the learner counted it right. Saved as right, moves the schedule, counted, and in neither figure above | Checked |
| Later study date | A date on the study calendar after the previous scored answer's. Two answers twenty minutes apart across midnight are on different dates | 24 hours. The hours are shown |
| Last recorded card | The last saved card about a word before an answer, in any session, read from the whole log | The last time the word was seen. A card shown and never answered, or a device that has not synced, is not known |
| Seen recently | The last recorded card was on the same study date, or within 12 hours (`FRESH_HOURS`) | A schedule rule. It only decides which column of a report an answer is in |
| A form of a word started | A word of the Qur'an text linked by rule to an entry that has a recall answer | A word that is known, understood or can be read |

**What a card saves, and when.** Before a card shows anything in return for what the learner did, that is written to the session row. The card is drawn from it. The answer saved at the end is the first response, with every hint that was shown and every reveal that was asked for. A reload, a reopening, another tab or a new session cannot make it cleaner. `src/domain/evidence.ts` holds the rules.

**What counts as the answer being on screen**, for "last recorded card":

| Card | When its answer is on screen | Recorded |
|---|---|---|
| A new word to read | The moment it is drawn | Yes: written before it is drawn, and saved as shown if the session ends there |
| Typed, written, chosen, found in an ayah | When the check is shown | Yes: the first answer is written before the check is shown |
| "Show me" | When it is tapped | Yes |
| A hint | Part of the answer, when it is tapped | Yes, as a hint: the card is assisted from then on |
| A flashcard, a word in an ayah the learner marks | When it is turned over | Yes. If the session ends before it is marked it is saved as shown |
| A matching board | Each pair, as it is made | The tries are kept through a reload. A board left unfinished when the session ends is not saved |
| Choices on a card that is never answered | The right answer is among them | No. This is not known |
| Another entry's meaning named beside an answer ("same spelling, other entries") | When the answer is shown | No, not for that other entry |
| An exam | Only at its results | Each answer is dated when it was given, a little before its result was shown |

So "last recorded card" can be later than the truth and never earlier, and the reports say "recorded".

**The scheduler was not changed.** What moves a schedule, the one schedule-moving answer a day, and the retention milestone are as they were. The new distinctions are in the reports only.
