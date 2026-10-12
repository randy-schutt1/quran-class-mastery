# P02. Reserved unseen-context assessment: specification

**Status: READY FOR REVIEW. No assessment exists in the app, no passage has been reserved, and no rubric has been approved.** The only code is two small functions that tell whether a reserved ayah has already been seen (`src/domain/concepts.ts`: `reservedLeaks`, `stillUnseen`, `withoutReserved`), tested with invented ids.

This page holds no course text, no ayah text and no translation text.

## What it is for

Everything the app measures today is about words the learner has been shown, in ayahs the app has shown them. None of it says whether they can make sense of a short phrase they have not met. That is what "understanding" in the workbook's title would mean, and it is the one thing the app cannot currently speak to (audit A9).

This assessment asks a small, fixed number of short phrases the learner has never been shown in the app, and scores three things apart. It produces counts with their denominators. It never produces a percentage of the Qur'an.

## Choosing the passages

Done once, before the baseline, and then closed.

1. **Pool.** Short ayahs or ayah segments (6 words or fewer as the app counts words) in which at least half the words are forms of entries from lessons the learner has started. The pool is drawn by rule from `course/ayah-links.json`, so it can be reproduced.
2. **Exclusions.** Any ayah that is one of the course's 232 examples. Any ayah that appears as `exampleId` on any answer in the log (`reservedLeaks` reports these with the date). Any ayah the linker left out. Any ayah whose marked words are linked only through an attached particle.
3. **Draw.** A fixed random draw from what remains, with the seed recorded: 12 passages for the baseline and 12 for each later sitting, never the same passage twice across sittings.
4. **Review.** The reviewer sees the draw and may strike any passage whose plain sense is disputed, needs commentary to state, or is unsuitable to ask out of context. Struck passages are replaced from the same draw order.
5. **Pinning.** The set is saved as ids only (`ReservedSet`: an id, the date it was fixed, the ayah ids), with the checksum of the Qur'an text and of the links file it was drawn from. Nothing is added after it is fixed.

## Keeping them unseen

- Every place that picks an ayah for practice passes its choices through `withoutReserved`, so a reserved ayah is never drawn for a stage, a quiz, or "Words in ayahs" practice.
- The reading screen leaves reserved ayahs out of its list until their sitting is over.
- Before a sitting, `stillUnseen` is run against the whole log. A passage that has leaked (through an older copy of the app on another device, say) is dropped and reported; it is not asked and not scored.
- Passages are not shown in the Library, in search, or on a word's page before their sitting.

A passage is unseen **in the app**. The learner may know it from recitation or class. The answer sheet asks, per passage, "Had you met this before?" and the report gives the two groups apart.

## A sitting

- One passage at a time, Arabic only, exactly as in the text, credited as everywhere else.
- Three prompts per passage, each typed, none with options:
  1. the meaning of one marked word **as it is used here**;
  2. one question about form or relationship (who or what a marked pronoun refers to, whether a marked word is one or many, what a marked particle does);
  3. the meaning of the whole phrase, in the learner's own words.
- No hints, no "show me", no feedback until the sitting ends. It is an exam session in the app's existing sense: answers are saved as they are given, nothing is graded or shown until the end.
- The first response is the response. It is saved before anything is shown, by the same mechanism as every other card. A reload returns to the same prompt with what was typed.
- Time per passage is recorded and not limited.

## Scoring

Three scores, never added together.

| Score | What counts as right | Who decides |
|---|---|---|
| Lexical sense | The word's sense in this passage, not merely its course gloss where the two differ | The reviewer's list of accepted senses for that passage |
| Form and relationship | The stated referent, number or function | The reviewer's key |
| Phrase meaning | A paraphrase that carries the phrase's plain sense | The reviewer, 0, 1 or 2 against a written description of each level |

Rules that keep the scores honest:

- **The published translation's wording is not the key.** Reproducing it is recognition of a wording. A different, correct paraphrase is right; the translation's exact words with a wrong sense of the marked word is not.
- **Accepted answers are fixed before the sitting.** The reviewer may add a variant after seeing an answer, and each such addition is recorded with the answer that prompted it. The learner cannot correct a check by hand in this assessment: there is no "my answer meant the same".
- **Every passage stays in the denominator**, answered or not. A blank is wrong.
- **Leaked or previously known passages are reported apart**, not removed silently.

## What is reported

For each sitting: passages asked, and for each of the three scores the count right out of the count asked, with the passages the learner said they had met before shown separately. Median time per passage. The list of passages by id, so the sitting can be reproduced.

What is never reported: a percentage of the Qur'an understood, a projection from 12 passages to the whole text, or a single combined score.

## What is needed before this can exist

1. A reviewer (gate G01) to approve the draw, write the accepted senses and the relationship key, and write the three-level description for phrase meaning.
2. A decision on where the key lives. It is the reviewer's work; by default it goes through private storage like the translation, and is never in Git or a published build.
3. The screen: an exam session with three typed prompts per card and no automatic grading. About two days once 1 and 2 exist.
4. Wiring `withoutReserved` into the three places that pick ayahs for practice. Half a day, with a test that a reserved ayah is never drawn.

None of 3 or 4 is built. Building them before the content exists would be a screen with nothing true to show.
