# P01. One-lesson comprehension pilot: specification

**Status: READY FOR REVIEW. Nothing in this document is active in the app.** No explanation, example or exercise described here exists as content. The app holds the gate for such content and nothing behind it (`src/domain/concepts.ts`, tested with invented data in `tests/unit/concepts.test.ts`).

This page holds no course text and no Arabic. Words and ayahs are named by lesson, count and id.

## Why

The app teaches which meaning goes with which word, and tests it well. It does not teach why a form fits where it stands. In the first lesson several entries share one English gloss; a learner can pass every stage by pairing spellings with glosses and still not know what tells the entries apart. That gap is the audit's main finding about method (A8).

The remedy is small and specific: a short explanation tied to the words of the step in hand, followed at once by an exercise that can only be answered by using it.

## Scope of the pilot

| | |
|---|---|
| Lesson | `part-1-l01`, the course's first: 12 entries, all in one category, 5 groups of entries that share a gloss, 12 example links of which 4 are held back, no morphology data in the pack |
| New content | 2 to 3 concept cards, 6 to 10 relationship exercises, 1 cumulative review |
| Not in scope | Any other lesson, a grammar syllabus, audio, new ayah examples written by anyone but the reviewer, any change to the six stages or the scheduler |
| Length | A concept card is read in 30 to 90 seconds. The pilot adds about 3 minutes to the lesson's first pass. |

The lesson was chosen because the gap is plainest there, it is the lesson the owner has studied most, and its words are short and frequent, so reviewed examples are easy to find.

## What a concept card is

A record of the shape `ConceptCard` in `src/domain/concepts.ts`:

- a title and an explanation in plain English, **with no Arabic script of its own**;
- the course entries it is about, by id, all from one lesson;
- contrasts: for two or more of those entries, the one thing that tells them apart;
- examples: ayahs by id, with which marked word, and a note;
- its sources (title and page), its reviews, and the rights to show it.

Arabic appears on a concept card only by reference. The card names an entry or an ayah; the screen draws it from the course pack or the Qur'an text exactly as stored. A card therefore cannot misquote either, and cannot bring in text nobody has checked. `conceptProblems` refuses a card with Arabic script in any of its own text.

## What the exercises are

Each is one of the exercise kinds the app already has, so no new task type, skill or scheduler is needed. That is a hard constraint of the project, and it is also why the pilot is cheap.

| Purpose | Existing kind it reuses | What is new |
|---|---|---|
| Show the explanation, ask nothing | `notice` (a shown card, saved as "viewed", never as an answer) | The text of the card |
| Tell two forms apart given a described situation | `contrast` (choose among look-alikes; recognition, moves no schedule) | The prompt: a situation in English in place of a gloss |
| Choose the form that fits a gap in an ayah | `cloze-ar` (the missing word of an ayah, chosen) | Reviewed choice of ayah and of the wrong options |
| Say what a phrase relates to | `context-typed` (typed, checked against accepted answers) | The accepted answers, each approved by the reviewer |
| Cumulative review | The lesson check as it is | Two of its questions drawn from the above |

The first three are recognition and stay recognition: a learner who gets them right has not shown recall, and nothing in the reports will say they have. Only the typed one can move a schedule, and only for an answer the reviewer has approved.

Every one of them saves its first response before it shows feedback, as every exercise now does.

## Where it sits in a step

A step keeps its six stages. Within them:

1. **Meet**: after the last word of the step is read, the concept card for those words is shown once.
2. **Recall**: unchanged.
3. **Arabic from meaning**: one "tell them apart" question in place of one plain choice.
4. **In the Qur'an**: one reviewed gap-fill in place of one found-by-rule gap-fill.
5. **Mixed practice**: unchanged.
6. **Step check**: unchanged. The pilot does not change what makes a step ready.

A concept card is offered again from the word's page and from the lesson page. It is never a gate: skipping it locks nothing.

## What must be true before anything is shown

`mayShow(card, context, place)` decides, and lists every reason when the answer is no:

1. The record is well formed: tied to usable words of its own lesson, pointing only at ayahs the app holds, naming a source, carrying no Arabic of its own.
2. A teacher or scholar has approved its explanation after its wording last changed. If it has examples, the same for the examples and for the sense each marked word has in its ayah.
3. The latest qualified review of each part is an approval. A later "changes requested" closes the card again.
4. The rights to show it are recorded with evidence, and reach as far as the copy of the app does. Rights for the owner's own devices do not reach the hosted app, which anyone with the address can fetch.
5. It is not test data.

The owner's approval and an agent's check are recorded and are **not enough**. The point of the gate is a second, qualified reader.

Where reviewed content would live is itself a rights question (gate G02). If the reviewer's text may be used on the owner's devices only, it goes the way the translation goes, through private storage, and is never in Git or a published build. That is the default this specification assumes.

## What the reviewer is asked for

For each card: is the explanation correct and is it the right thing to say first; is each contrast true of every entry named; does each example show the point, and does the marked word carry in that ayah the sense the card relies on; what wrong options are fair; which typed answers are acceptable. The packet for that is `content-review-packet.md`.

## How the pilot is judged

By the protocol in `evaluation-protocol.md`, for this lesson's words against the lessons before and after it that do not have cards: first later-day recall, the step check at first sitting, and the unseen-context rubric. One learner and twelve words: a reason to continue or stop, not a finding.

## What is built now, and what is not

| Built in this run | Not built |
|---|---|
| The record shape and the gate, with 12 tests on invented data | Any concept card |
| A test that no screen, service or script reads the module, and that the course folder holds no concept data | The screen that would draw a card |
| This specification | Any change to the stages, the planner or the session |

Building the screen is about a day once reviewed content exists, because it is the `notice` card with a different body.
