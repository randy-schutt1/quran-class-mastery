# P03. Four-week personal evaluation: protocol

**Status: READY FOR REVIEW. No evaluation has been run and no result exists.** This is a plan for the owner to run on their own study, using what the app already records. It needs no new code for its retention part; its unseen-context part waits on `unseen-assessment-spec.md`.

## The question

After the measurement repairs of this run, does ordinary use of the app leave the owner able to recall the words they studied, a day, a week and four weeks later, and at what cost in minutes? And, once the assessment exists, can they make sense of short phrases they have not been shown?

It is one learner. The answer is a description of what happened to that learner, with its counts. It is not evidence that the method works in general, and it is not a percentage of the Qur'an.

## What is not changed

**Ordinary scheduled reviews go on throughout.** Nothing is withheld to create a clean gap. What is measured is therefore recall under scheduled practice, and every figure says how much practice came in between. Measuring recall of words left alone would mean holding reviews back, which is a different study and needs the owner's separate decision.

## The sample

Fixed on day 0, before any result is looked at.

- **Target words: 24.** The words of the steps begun in the week before day 0 and during week 1, in course order, until there are 24. If fewer than 24 are begun, the sample is what there is, and the report says so.
- **Passages: 12 per sitting**, from the reserved sets, once those exist.

Words begun later are studied as usual and are not in the sample.

## The four checks

Each is one recall of each sample word: Arabic shown, meaning typed, no hint, checked by the app. That is the app's existing typed recall, taken as an exam session so that nothing is shown until the end.

| Check | When | Window |
|---|---|---|
| Baseline | The day a word's step check is first passed | Same study date |
| 24 hours | The next study date | At least 12 hours after the last recorded card about the word |
| 7 days | Seven study dates after baseline | Within one day either side |
| 28 days | Twenty-eight study dates after baseline | Within two days either side |

A check that falls outside its window is still taken and is reported under the delay it actually had.

## What is recorded for every answer

All of it is already on each saved answer, or is read from the log by `exposureOf` in `src/domain/reports.ts`:

- right or wrong, as the app checked it; whether it was corrected by hand (then it is reported apart and not counted as checked);
- the exact time since the last recorded card about the word, in hours;
- how many cards about the word were saved between baseline and this answer, and of what kinds;
- whether a card about the word had been on screen the same study date or within 12 hours (then the answer is reported apart);
- active seconds on the card;
- whether the card was restored after an interruption.

"Last recorded card" means a card that was saved. A card that was shown and never answered is not known, nor is anything on a device that has not synced. The figure can therefore be later than the truth and never earlier; the report says so.

## What is reported

For each check:

- **Words asked**, and of those: right and checked by the app; right by the owner's correction; wrong; not asked (with the reason).
- **The delay as it was**: the shortest, middle and longest time since the last recorded card, in hours or days.
- **Practice in between**: how many of the words had any card between baseline and the check, and the middle number of such cards.
- **Recently seen**: how many answers were given with the word on screen the same day or within 12 hours. These are listed and left out of the main count.

Across the four weeks:

- **Active minutes per retained word**: all active time on the sample words, reading included, divided by the number right at 28 days. Both numbers are given, not only the quotient.
- **Words never checked**, and why (a missed week, a step not reached). A learner who stops is a result too.
- **Unseen-context scores**, once that assessment exists: three counts per sitting, never combined.

## How to read it

- Twenty-four words give wide uncertainty. 20 of 24 and 17 of 24 are not different in any sense that should change a setting. A change of method is worth considering only on a large, repeated difference.
- Comparing these words with words learned before the Path existed is not a fair comparison: the words differ in difficulty and the learner has more practice at learning. The reports show the two groups side by side for interest and say this.
- A good 7-day figure with much practice in between says the schedule is keeping the words in play. It does not say they would have survived a week alone.
- Nothing here supports a claim about an industry standard, another app, or how much of the Qur'an is understood.

## What the owner does

1. Pick day 0. Note the 24 words by id (Words, filter by lesson; or the weekly report's CSV).
2. Study as usual.
3. On each check's date, start a typed quiz in exam mode on the sample's lessons from Practice, and save its results.
4. After the 28-day check, export the attempts CSV from the weekly report. Each row carries the fields above.

Steps 3 and 4 use screens that exist today. Picking exactly the 24 sample words in one quiz, and laying the report out as described, would take about a day of work and is not built: it should wait until the owner has decided to run the evaluation.
