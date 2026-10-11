# Path audit and implementation specification

Date: 2026-10-10. Scope: the difficulty, exercise variety, repetition and progression of the Path. This is an audit and a plan. No application code, course content, cloud data or schema was changed, and nothing was published.

**How to read the evidence labels**

- **[O] Observed**: seen in the running app. A copy of the existing local build was served on its own port (`localhost:3136`), which gave it a separate, empty browser database. The profile had 0 events and no sync code before the first tap, and sync was never opened. The owner's own profile on port 3036, the phone and the cloud copy were not touched. That build is 0.5.0; `git diff 8fb5030..HEAD` shows no change since then under `src/domain`, `src/features/session`, `src/features/path`, `src/features/practice` or `src/services/study.ts`, so its learning behaviour is the same as the hosted 0.6.1 (the hosted `health.json` reports 0.6.1).
- **[C] Code**: established by reading the current source, with file and line.
- **[U] Unverified**: not checked; listed again in section 10.

Time was moved forward in the test copy by overriding the page clock (+25 hours, then +30 days). Nobody waited real days.

---

## 1. Assessment

### What already supports effective learning

- **An honest record.** Every answer is an immutable event with its task type, hints, reveal, and whether the answer had just been shown (`src/services/study.ts:200-268`). Schedules and day totals are rebuilt from events, which is also how sync and merged restores work.
- **Evidence kept apart from prediction.** A word's stage comes from counters of what happened (unaided, after a gap of a day or more, on separate days), not from the scheduler's interval (`src/domain/scheduler.ts:101-152`, `src/domain/mastery.ts:41-49`). Same-session repeats and answers given right after teaching never count as delayed recall.
- **Recognition is never treated as recall.** Multiple choice and reading a word do not move a schedule (`src/domain/grading.ts:72-74`). A hint turns a correct answer into "assisted".
- **Good corrective feedback in typed recall.** Slashes, brackets and "to" are expanded; a wrong answer that is the meaning of another course word says which one [O]; the learner can correct the check.
- **Missed cards come back**, sessions save after every answer, a reload resumes at the same card [O], and an exam mode withholds feedback until the end.
- **Careful handling of the Qur'an text.** Ayah text is rendered from untouched slices of Tanzil's file, right to left, with the credit shown; uncertain words and links are held back.
- **The daily session already mixes old and new.** One day later it built 27 cards: 11 overdue reviews interleaved with two groups of four new words [O].

### What limits difficulty and retention

1. **Advancing on the Path needs exposure, not understanding.** A lesson is "covered", and the next one opens, when each word has one scored attempt of any outcome (`src/domain/planner.ts:37,56`). In the test copy a 12-word lesson was covered and lesson 2 opened after 3 sessions, 27 cards and about two and a half minutes, with one word missed three times and one answered only with a hint [O].
2. **A new word gets one retrieval before the next batch**, and it is a self-graded flashcard shown seconds after the answer, in the same order the words were taught (`planner.ts:220-231`, `:209-212`) [O].
3. **Path sessions do not mix in earlier vocabulary.** A lesson session draws reviews only from its own lesson (`planner.ts:412-417`). Lesson 2's first batch ignored a lesson 1 word that was due and had been missed three times [O].
4. **The variety exists but is optional.** Typed recall, multiple choice, words in ayahs, meaning-to-Arabic and mixed quizzes are all on the Practice screen or behind lesson buttons. None is a required step. Meaning-to-Arabic is off by default, and reviews in Today and the Path are always self-graded flashcards.
5. **Checkpoints measure but do not gate.** The Part I checkpoint was taken and scored 1 of 12; nothing changed on the Path [O].
6. **Same-day answers move the long-term schedule.** Every scored attempt is fed to FSRS, including the one right after teaching and every same-session repeat (`study.ts:245-263`, `scheduler.ts:104`). One tap on "Easy" seconds after reading a new word set its next review 8 days out [O].
7. **Some questions have two right answers.** Twice in one 12-card multiple-choice quiz, a word the course lists under two meanings was shown with both meanings as options and one was marked wrong [O].
8. **Context practice is a flashcard with an ayah around it.** It is self-graded against the course gloss, and it runs on Qur'an-wide links that nobody has reviewed for meaning, while moving a `context` schedule (`src/domain/quran.ts:113-136`).

### Highest-impact changes, in order

1. **Turn each batch into a short unit of six stages with a readiness check** before the next batch, using formats the app already has. This alone meets the central requirement.
2. **Draw every Path stage from three pools**: this batch, recent words, and due or weak words from the whole course.
3. **Stop same-day practice from inflating schedules**: at most one schedule-moving attempt per word per day, no "Easy" on the day a word is introduced.
4. **Fix the correctness gaps** that would undermine harder practice: two-right-answer choices, same-spelling entries asked as separate identical cards, misses returning with no gap at the end of a session, the daily new-word limit not applying on the Path.
5. **Add formats that need no new content**: choose the Arabic, matching, Arabic word bank, find the word in the ayah, Arabic gap-fill by selection, contrast drills.
6. **Add Sahih International verse translation behind a reviewed alignment**, for English and Arabic gap-fills, with a fallback that never invents a translation.

The main cost is pace. Today's default introduces 8 words in about 4 minutes. The proposed unit spends roughly 13 to 16 minutes on 5 words. That is the trade the request asks for; section 5 makes it configurable.

---

## 2. Evidence-backed findings

Priority: P0 undermines learning integrity or correctness; P1 limits depth; P2 polish.

| # | Finding | Current behaviour | Learning consequence | Evidence | Pri | Recommended change |
|---|---|---|---|---|---|---|
| F1 | Lessons open on exposure | "Covered" = every usable word has a recall schedule; a schedule is created by any scored attempt, including a miss | The Path can be walked without learning anything; coverage reads as progress | [C] `planner.ts:36-60` (`introduced` :37, `covered` :56). [O] 12-word lesson covered in ~2.5 min; a word missed 3 times counted as introduced; lesson 2 showed "You are here" | P0 | Gate the next batch on a same-day readiness check (section 3, S6). Keep "Open it now for class" as the explicit bypass |
| F2 | One retrieval per new word | Introduction = teach card, then one flashcard (plus one unscored multiple choice only for "new to Arabic script") | Far too few retrievals; no production, no context, no objective check | [C] `planner.ts:220-231`. [O] batch session was exactly teach×5, flashcard×5 | P0 | Six-stage unit, 8 to 10 retrievals per word in at least 5 formats |
| F3 | Teaching needs one tap | "I have read it" has no minimum and no check | Exposure can be under a second | [C] `tasks.tsx:196-240`. [O] teach events of 0.6 s recorded | P1 | Follow each teach card with a recognition question within 2 to 3 items (S1) |
| F4 | Test order equals teach order | Words are tested in the order shown, batches always in course order | Serial position becomes a cue | [C] `planner.ts:209-212` | P1 | Shuffle within stage; never ask in teach order |
| F5 | Path sessions ignore earlier lessons | A lesson session takes due reviews only from that lesson, and none if started soon after | No cumulative practice on the Path | [C] `planner.ts:412-417`. [O] lesson 2 batch had no review while a lesson 1 word was due | P0 | Pool-based selection across the course in every stage (section 5.2) |
| F6 | Daily new-word limit not applied on the Path | `buildLessonSession` does not read `plan.newPerDay` | The plan's pacing is bypassed | [C] `planner.ts:411`, `session-start.ts:39-43`. [O] Today said "limit of 8 new words is reached" after 12; the Path still started 5 more | P1 | New batches governed by the readiness gate and an "unconfirmed words" cap (5.5) |
| F7 | Same-day answers move FSRS | Every scored attempt calls the scheduler, leaked or not; "Easy" is offered right after teaching | Schedules stretch on evidence that is not recall; first review can be a week away | [C] `study.ts:245-263`, `scheduler.ts:104`, `grading.ts:92-96`. [O] "Easy" after teach → due in 11,520 min (8 days); a word answered Again, Again, Again advanced 3 reps | P0 | One schedule-moving attempt per card per study day; cap the introduction-day rating at Good (5.4) |
| F8 | Summary and points overstate | "Unaided correct" excludes same-session repeats but not answers given right after teaching; those earn the full 10 points | The learner is told recall happened when it was short-term echo | [C] `SessionScreen.tsx:465`, `xp.ts:18-35`. [O] "Unaided correct 5", 50 points in 8 seconds | P1 | Report "right after reading" separately; give it repeat-level points |
| F9 | Misses can return with no gap | A missed card is re-inserted 3 places later, or at the end if fewer remain | Near the end of a session the "return" is immediate; no retrieval effort | [C] `study.ts:349-360` (`Math.min(items.length, idx+1+3)`). [O] second return of a missed word came after one card | P1 | Guarantee the distance by padding with real review items (5.3) |
| F10 | A word can fail every time and nothing changes | After two returns the session ends; the Path offers the next batch | Persistent difficulty is not acted on | [O] word missed 3 times, then "Learn the next 5 words" | P0 | Repair loop, carry-forward, smaller next batch, leech handling (5.6) |
| F11 | Two valid answers in multiple choice | Distractors exclude the target's same-spelling twin entry but not other entries whose gloss equals the twin's gloss | A correct answer is marked wrong | [C] `planner.ts:81-102`. [O] the word listed as both "This" and "These" was shown with both as options; likewise "She who"/"Those who" | P0 | Exclude any candidate whose meanings overlap the target's twins (section 4.3) |
| F12 | Same spelling asked as separate identical cards | Twin entries are separate cards with the same Arabic prompt; "Recall them all" is shown even before the twin has been introduced; typed recall accepts either meaning alone | The prompt cannot say which entry is meant; self-grading is ambiguous | [C] `tasks.tsx:274,386`. [O] the same Arabic prompt appeared twice in one 5-word batch | P1 | One prompt group per spelling; see 4.3 and decision D3 |
| F13 | Typed recall never appears in Today or the Path | Reviews are always self-graded flashcards (`taskForSkill`) | No objective check unless the learner opens a quiz | [C] `planner.ts:114` | P1 | Typed recall is the default recall format in S2, S5, S6 |
| F14 | Meaning-to-Arabic is outside the Path | Off by default; self-graded; optional typing is not checked; cards made in Practice never return in daily reviews unless the skill is enabled | The productive direction is not practised | [C] `bootstrap.ts:14`, `tasks.tsx:299-306`, `planner.ts:269-272`. [O] | P1 | S3 with selection support; decision D8 |
| F15 | Checkpoints do not gate | Part checkpoint needs 10 introduced words, draws up to 15, stores a score | A failed checkpoint has no effect | [C] `PathScreen.tsx:17,146`; `lessonAccess` takes no session input. [O] 1 of 12, Path unchanged | P1 | Step check gates the next batch; lesson and part checks per 5.5 |
| F16 | "My answer meant the same" is frictionless and counts as unaided | Any typed answer can be overridden to correct with a default Good rating | Fine as an escape hatch; unsafe inside a gate | [C] `tasks.tsx:406-409,496-498`. [O] "zzz nonsense" accepted | P2 | Keep it; in S6 show overrides on the result and exclude an overridden item from the pass count unless the answer was saved as an accepted wording earlier |
| F17 | Hints give most of the answer | Second hint shows the first letter and length | For short glosses it is the answer; correctly saved as assisted | [C] `tasks.tsx:113-118`. [O] "t _ _ _" for a four-letter gloss | P2 | No change to scoring. No hints in S6 |
| F18 | Context practice is self-graded on unreviewed links | Qur'an-wide ayahs are marked `source-checked` with link status `source-provided`; a self-grade moves the `context` schedule | Scored context rests on links that do not assert meaning (documented in `docs/ayah-links.md`) | [C] `quran.ts:113-136`, `content.ts:196-201`, `tasks.tsx:327-372` | P1 | Tier the content (section 6.6); decision D4 |
| F19 | New words are added after a long absence | After 30 simulated days Today offered 12 overdue reviews and 8 new words together | Returning learners get new load before old words are recovered | [O] | P1 | Comeback rule (5.7) |
| F20 | Lists are taught as tight sets | Lesson 1 is twelve demonstratives; 74 of 466 usable entries share a gloss or the same letters with another entry | Similar items taught together interfere (Nation, "Learning vocabulary in lexical sets: dangers and guidelines", 2000; the project's own methodology, principle 6) | Pack analysis: 17 same-gloss groups, 23 same-letter groups | P1 | Keep course order; smaller batches for confusable sets, recall first, deliberate contrast after (S4 fallback, 5.1) |
| F21 | Course and ayah spellings differ | The pack and Tanzil's text mark the same word differently | Any Arabic answer matching must normalise, or it will reject correct answers | [O] course form and ayah form of "those" differ in marks | P1 | Shared normaliser (4.4) before any Arabic input |
| F22 | New event kinds would be dropped by an older build | Sync and restore validate `taskType` against a fixed list; a pulled event that fails is skipped while the cursor advances | A device on an older build would silently lose answers | [C] `backup.ts:122-137`, `sync.ts:158-178,241` | P0 for rollout | Store new formats under the six existing task types plus an optional `format` field (section 8) |

**Where advancement needs demonstrated understanding today**

| Step | Needs | Evidence |
|---|---|---|
| Next batch in a lesson | Nothing; offered at once | [O] |
| Next lesson | One scored attempt per word, any outcome | [C][O] |
| Next Part | Same | [C] |
| Stage "Strengthening" | One unaided success a study day or more after the previous attempt | [C] `mastery.ts:41-49` |
| Retention milestone | Unaided success on 3 separate days, the latest after a gap of 7 or more | [C] `scheduler.ts:150-152` |
| Opening context or production for a word in Today | One delayed unaided recall; at most 3 words per session | [C] `planner.ts:344-361` |

The retention side is sound. The gap is everything between "shown once" and "recalled tomorrow".

---

## 3. Proposed Path

### 3.1 Shape

- **Lesson** (unchanged, course order) → **steps** of a few words → each step has **six short stages**. A stage is its own session of 8 to 14 items, two to three minutes, saved after every answer.
- The Path shows steps inside the open lesson as a row of six stage dots. The lesson list, colours, thread and typography stay as they are.
- A step is **Ready** when its check is passed today. That opens the next step. A lesson is **Ready** when all its steps are, which opens the next lesson. **Holding** is a separate, later state earned across days. Nothing requires long-term mastery before new words.

### 3.2 Stages

N is the step size (default 5). "Review item" means a word from outside the step chosen by the pools in 5.2.

| Stage | Purpose | Exercises (N = 5) | Vocabulary mix | Adaptive behaviour | Done when | Learner sees |
|---|---|---|---|---|---|---|
| **S1 Meet** | Introduce; supported recognition | 5 teach cards, each followed within 2 to 3 items by "choose the meaning" (4 options); then one matching board of the 5 pairs | Step words only; the board adds 2 pairs from the previous step | A wrong choice returns after 3 items, at most twice | Each word chosen correctly once | "Meet 5 words" |
| **S2 Recall** | Unaided Arabic → English | Typed meaning, each word twice, at least 4 items apart; 4 review items | 10 step, 4 review | After a miss: reveal, then return as multiple choice, then typed again. Hints allowed and saved as assisted | Each word typed correctly once with no hint, at least 3 items after its answer was last on screen | "Recall" |
| **S3 Produce** | English → Arabic with support | Per word: choose the Arabic (4 options), then word bank (6 options, or tiles for multiword entries); 2 review items | 10 step, 2 review | Distractors move from same-lesson words to look-alikes after a first success | Each word selected correctly once from the bank | "Arabic from meaning" |
| **S4 In the ayah** | Authentic context | Per word with an eligible ayah: find the word in a short ayah, then an Arabic gap-fill by selection in a different ayah. Where a reviewed English mapping exists, one bilingual gap-fill replaces the second. Words with no eligible ayah get a contrast drill | 5 to 10 step items, up to 3 review | Shorter ayahs first; longer ones once the word is Strengthening | Every item attempted. Correctness is recorded but does not gate while links are unreviewed | "In the Qur'an" |
| **S5 Mix** | New with previous | 12 items, formats rotating | 6 step, 3 recent, 2 due or weak, 1 older | Misses return per 5.3 | All items answered | "Mixed practice" |
| **S6 Check** | Readiness to continue | 10 items, no hints, results at the end: 5 typed meaning (every step word), 3 choose-the-Arabic (the step words weakest today), 2 typed meaning on recent words | 8 step, 2 recent | Missed step words go to a repair loop (5.6), then a short re-check on those words only | 8 of 10 correct and every step word correct on its typed item | "Step check", then "Ready" or "Two words need another look" |

Stage order is fixed; S1 to S3 unlock one after another, S4 and S5 may be done in either order, S6 needs S2, S3 and S5.

**Pacing.** About 65 to 70 interactions and 13 to 16 minutes of active time per step. With a 10-minute plan a step naturally spans two days: S1 to S3 on the first, S4 to S6 on the second after a three-card warm-up. That split is useful: the check then also serves as the first next-day recall.

### 3.3 After the step: cumulative and spaced review

- **Daily reviews** keep using the one scheduler. The format follows the word's stage (5.8).
- **Lesson check**: opens the study day after a lesson's last step is Ready. 12 to 15 items across all its steps. 80% moves the lesson to Holding.
- **Part checkpoint**: the existing exam, enlarged to 25 items, stratified by lesson and weighted toward weak and never-delayed words.
- **Weekly mix**: every 7 study days or 40 new words, 20 items across everything introduced. Diagnostic only; feeds the weak list.

### 3.4 Learner-facing states

| Object | States |
|---|---|
| Stage | Locked · Open · In progress (k of n) · Done today · Done |
| Step | Locked · Open · In progress (stage k of 6) · Ready · Holding (80% of its words recalled unaided after a gap) · Needs refresh |
| Lesson | Locked · Open · In progress (x of y steps ready) · Ready · Holding · Opened for class |
| Word (unchanged) | New · Learning · Strengthening · Maintaining · Needs refresh, plus a "needs another approach" flag (5.6) |

"Covered" disappears as a goal. For history already recorded it is kept as "Introduced earlier" (section 8, migration).

---

## 4. Exercise specification

### 4.1 Existing formats, assessed

| Format | State today | Verdict |
|---|---|---|
| Teach card | Clear, shows look-alikes and same-spelling notes | Keep; pair with an immediate recognition question |
| Multiple choice, Arabic → English | Plausible same-lesson distractors; unscored | Keep; fix F11; use only as support |
| Flashcard (self-graded) | The only recall format in Today and the Path | Keep as an accessibility alternative to typing, not as the default evidence |
| Typed English recall | Best-built format; optional | Promote to the default recall format |
| Words in ayahs | Self-graded course gloss with an ayah around it | Keep as the fallback context card; unscored until the link is reviewed (D4) |
| Meaning → Arabic | Self-graded; typed attempt not checked | Keep as "say it aloud"; add selection formats in front of it |
| Mixed quiz / exam | Typed, multiple choice, context in turn | Reuse the exam runner for S6 and the lesson and part checks |
| Weak-word repair | Re-teach then one flashcard | Extend into the repair loop (5.6) |

### 4.2 Recommended formats

"Stored as" is the existing task type the event is saved under, with the new optional `format` field carrying the detail (section 8). "Moves schedule" is subject to the one-per-day rule in 5.4.

| Format (`format`) | Measures | Content needed | Answer rules | Difficulty progression | Feedback | Stored as · skill · moves schedule |
|---|---|---|---|---|---|---|
| Teach (`teach`) | Nothing | Entry | — | — | Look-alikes, same-spelling note, source page | teach · recall · no |
| Choose the meaning (`mc-meaning`) | Form → meaning recognition | Entry + 3 distractors | One correct option; rules in 4.3 | 4 → 6 options; same lesson → look-alikes | Correct option, why the picked one is a different word | recognition · recall · no |
| Choose the Arabic (`mc-arabic`) | Meaning → form recognition | Entry + 3 distractors | Options never include another entry with the same gloss | 4 → 6; same lesson → same-letter look-alikes | The Arabic, its marks, the look-alike it was confused with | recognition · produce · no |
| Matching (`match`) | Fast two-way recognition | 5 to 7 pairs with no shared gloss or spelling | A pair is correct on first try or not; later tries are practice | 5 → 7 pairs; add previous-step pairs | Wrong pairs flash and are listed afterwards | recognition · recall · no (one event per pair) |
| Typed meaning (`typed-meaning`) | Unaided recall of meaning | Entry, accepted answers | Existing `gradeTyped` plus learner-approved wordings; twins' meanings accepted | With hints → no hints → marks hidden on the prompt (existing setting) | Existing, including "that is the meaning of …" | typed · recall · yes |
| Flashcard (`flash-meaning`) | Self-reported recall | Entry | Self-grade; "Easy" not offered on the introduction day | — | Existing | flashcard · recall · yes |
| Word bank (`bank-arabic`) | Meaning → form recall with support | Entry + 5 distractors; tiles for the 67 multiword entries | Selection must equal the entry; no same-gloss partner among the options | 6 options → tiles in order → letters (optional, 4.4) | Correct form; "also listed with this meaning: …" | recognition · produce · no |
| Say the Arabic (`say-arabic`) | Self-reported production | Entry | Self-grade | Offered once the bank is reliable | Existing | production · produce · yes |
| Typed Arabic (`typed-arabic`, optional) | Production, with spelling reported separately | Entry + normaliser (4.4) | Correct if the letters match after normalising; marks never required | Off by default | Word correct or not; spelling exact, letters-only, or near | production · produce · yes |
| Find the word (`spot-form`) | Recognising a known form in running text | Ayah + rule-made form link | The tapped token is the linked token | Short → longer ayahs; highlighted area → whole ayah | Full ayah, reference, Tanzil credit; attached particles named | recognition · context · no |
| Arabic gap-fill, selection (`cloze-ar`) | Form recall in context | Ayah with one linked token hidden; 4 to 6 tokens as options, all taken from Tanzil's text | The chosen token equals the hidden one | 4 → 6 options; distractors from the same ayah family later | Canonical ayah in full | recognition · context · no |
| Meaning in context (`context-meaning`) | Meaning of a word where it occurs | Ayah + link. Scored only with a reviewed sense | Self-grade today; typed against course gloss and the reviewed English span later | Self-grade → typed | Course gloss labelled as such; published translation labelled as such | context · context · only when reviewed |
| English gap-fill (`cloze-en`) | Arabic → English in context | Reviewed span mapping (section 6) | Two objectives, 6.7 | Selection → typed | Full verse, attribution, footnote on request | recognition (selection) or context (typed) · context · typed only |
| Arabic for the English (`cloze-en-ar`) | English → Arabic in context | Reviewed span mapping | Selection of the exact token; typed per 4.4 if enabled | Selection → tiles | Full ayah and full verse | recognition (selection) or production (typed) · produce · typed only |
| Contrast (`contrast`) | Telling confusable entries apart | A same-gloss or same-letter group | Sort or pick: each item to its entry | 2 → 3 → 4 items | The distinguishing letters or marks | recognition · recall · no |
| Check (`check`) | Readiness | The above, exam runner | No hints; results at the end | — | Per-item result; overrides shown | as the underlying format |

### 4.3 Rules against leakage and ambiguity

1. **One right answer.** For target T with same-spelling twins W: exclude from the options any entry whose accepted answers overlap T or any member of W, and any entry with T's letters. In the Arabic direction also exclude every entry that shares T's gloss. (`pickDistractors`, `planner.ts:81-102`; today only T's own meanings are checked.)
2. **One prompt per spelling.** Entries with identical spelling form a prompt group. In a stage only one card per group is asked. Arabic → English accepts any member's meaning and the feedback lists all of them. "Recall them all" is shown only when every member has been introduced.
3. **Same gloss, different Arabic** (17 groups, for example the two entries glossed "This"). English → Arabic prompts must not present these as one-answer questions. The pack carries no gender or number note to tell them apart, so: never offer the partner as a distractor, and in feedback show "also listed with this meaning". Adding a disambiguating note is a content decision for the owner or a teacher (D3).
4. **No order cues.** Shuffle items within a stage; options shuffled per item; never test in teach order.
5. **One source for options.** All options in an ayah gap-fill come from Tanzil's text, never a mix of ayah forms and course forms, or the spelling style gives the answer away.
6. **No sibling leak.** A word's Arabic → English and English → Arabic items are at least 4 items apart; a word appears at most once per format per stage, except the planned second recall in S2.
7. **Attached particles.** Where a token carries an attached particle ("and", "in", "for"), the whole token is the unit. The feedback names the parts. Such tokens are not used for the first two encounters of a word.

### 4.4 Arabic input

- Default is selection only (`arabicInput: 'select'`). Tiles (`'tiles'`) build a word from letter tiles with two or three decoys and need no keyboard. A system Arabic keyboard (`'keyboard'`) is optional.
- **Three separate results** are recorded: the word is right (comprehension or production, which is what counts); the letters are right (spelling); the marks match (reported, never required).
- **Normaliser** for comparison only, never for display or storage: NFC; remove vowel marks, Qur'anic annotation marks and tatweel; unify alef forms; treat the dagger alef as optional; final ya with or without dots. `baseLetters` in `src/lib/arabic.ts` already does most of this, and `scripts/link-ayahs.mjs` already evens out the Uthmani writing conventions; move both into one tested module.
- A one-letter difference is "near": shown, retried once, not recorded as a failure of production on the first try.

---

## 5. Repetition and advancement rules

All numbers are starting defaults. Put them in one file (`src/domain/path-config.ts`) so they can be tuned from data.

### 5.1 Step size

| Rule | Default | Why |
|---|---|---|
| Step size | `min(settings.batchSize, 5)`: 3 new to script, 5 otherwise | The methodology's 3 to 7 range; 5 keeps a stage under three minutes |
| Confusable step | 4, when the step would hold two or more members of a same-gloss or same-letter group | Interference; leave room for the contrast drill |
| Never a step of 1 or 2 | Rebalance as `chunkIntroductions` does today | A two-word stage is trivial |
| After a hard step | Next step one smaller (minimum 3) when the check scored under 60% or two words were carried forward; back to normal after two clean steps | Respond to difficulty with load, not blame |

At 5 per step the course is 106 steps for 466 words.

### 5.2 Choosing vocabulary

| Pool | Definition |
|---|---|
| Step | The words of the current step |
| Recent | Introduced in the previous two steps, or in the last three study days, with no delayed unaided success yet |
| Weak | `isWeak`, last result a miss, or carried forward |
| Due | Scheduler says due; most overdue first |
| Older | Everything else introduced; pick the lowest stability first, one per lesson before repeating a lesson |

- S2 to S4: every third item is a review item, taken Weak → Due → Recent.
- S5 (12 items): 6 Step, 3 Recent, 2 Weak or Due, 1 Older. Empty pools fall through Recent → Due → Older → Step.
- S6 (10 items): 8 Step, 2 Recent.
- One card per word per stage (except S2's second recall), one per prompt group.
- Selection is seeded per session as now, so a resumed session is the same session.

### 5.3 How mistakes return

1. A miss, hint or reveal schedules a return **at least 3 items later**. If fewer than 3 items remain, review items are appended from the pools until there are 3. This replaces `Math.min(items.length, …)` in `study.ts:356`.
2. The first return steps down one level (typed → choose; bank → choose). The second is the original format.
3. After a correct return, one confirmation in the original format follows 5 or more items later, so a missed word ends the stage with two correct answers.
4. Limits: 4 extra items per word, 12 per stage. Past that the word is **carried forward**: it opens the next stage and the check, and the stage ends.
5. Returns are practice. They never count as delayed recall and, under 5.4, do not move the schedule again.

### 5.4 Practising hard without inflating schedules

| Rule | Detail |
|---|---|
| One schedule-moving attempt per card per study day | The first scored attempt of the day moves FSRS and the evidence counters, as now. Later attempts that day are saved with `scored: false`, `practice: true` |
| A later miss still counts once | If the day's first attempt was a success and a later one is a miss, apply "Again" once that day |
| No "Easy" on the introduction day | On the day a word is introduced, or right after its answer was shown, the rating is capped at Good |
| Selection never moves a schedule | Unchanged principle, extended to matching, bank, find-the-word and selection gap-fills |
| Delayed evidence unchanged | A success counts toward stage and milestone only when a study day or more has passed since the previous attempt |
| Points | Practice attempts earn the repeat rate; the existing per-card daily cap stays |
| Old history untouched | The rule applies to events written with `rules: 2`. `rebuildSchedules` applies the same rule to those events only, so merged histories converge and earlier schedules are not rewritten |

With these, ten same-day encounters leave the same schedule as one. The repetition does its work in memory, not in the interval.

### 5.5 Readiness versus retention

| | Readiness (today) | Retention (across days) |
|---|---|---|
| Question | Can this step be left for the next? | Is the word held? |
| Evidence | S2 unaided typed recall at least 3 items after exposure; S3 correct from the bank; S6 passed | Unaided success after a gap of a day or more; milestone as now |
| Opens | Next step; next lesson when all steps are Ready | Holding, Maintaining; context-first reviews |
| Shown as | "Ready" | "Holding" |

Guards that keep readiness from becoming a sprint, without demanding mastery:

- **Unconfirmed cap.** A new step opens only while fewer than 15 words are waiting for their first next-day recall. Otherwise the Path says "12 words are waiting for their first recall. Review, then continue."
- **Due reviews first.** As now: new material waits while due reviews exceed one session.
- **Outstanding lesson checks.** At most two lessons may be Ready without a passed lesson check before the next lesson waits.
- **Class jump** stays and bypasses all three, recorded as it is today.
- `plan.newPerDay` remains an upper bound on words entering S1 per day, on the Path as well as in Today.

### 5.6 Persistent difficulty

| Trigger | Response |
|---|---|
| Missed twice in a stage | Carried forward; opens the next stage |
| Missed in S6 | Repair loop on those words: teach card beside its look-alikes, prompt for a personal reminder, two typed recalls 4 items apart; then a re-check of those words only. Two loops a day at most |
| Still missed after two loops | The step becomes Ready with those words flagged "carry". They open every later session until answered correctly unaided on two separate days. The next step is one smaller. The learner is not blocked |
| 4 misses in the last 8 scored attempts, or 4 lapses | "Needs another approach": shown on the word page with actions (see it in ayahs, compare with a look-alike, write a reminder, add an accepted wording). Excluded from gates; still reviewed |
| Check under 60% | Suggest stopping for today; S1 to S3 for the missed words reopen tomorrow |

### 5.7 Short sessions, interruption, returning

- Each stage is one session. Leaving keeps it open; Today and the Path offer "Resume" at the same card (existing behaviour, observed).
- Stage completion and step state are **derived from events**, not stored in a separate table. Ending a stage early leaves it incomplete; starting it again builds only what is still unmet today.
- **Coming back another day mid-step:** a warm-up of one typed recall per step word. That attempt is a genuine next-day recall and counts as such. Words recalled keep their S1 and S2 credit; the others repeat S2. Then continue at the first unmet stage.
- **After 3 or more missed planned days:** the first session is reviews only. No new step opens until due reviews fit one session and the current step's warm-up is done.
- Exam-style checks keep the current rule: unanswered items are not recorded.

### 5.8 Raising challenge, fading support

| Word stage | Review format | Support |
|---|---|---|
| Learning | Typed meaning | Hints available (assisted) |
| Strengthening | Alternate typed meaning with find-the-word or Arabic gap-fill; word bank every third review when production is on | Hints one tap further away |
| Maintaining | Context first (meaning in context, gap-fills where reviewed); an isolated prompt only after a context miss | No hints; optional prompt without vowel marks |
| Needs refresh | Teach card, choose the meaning, then typed | Full support, then fade again |

Within a step the same fade runs faster: 4 options → 6; same-lesson distractors → look-alikes; choose → type; alone → in an ayah; highlighted → find it.

### 5.9 Time

- Step: 13 to 16 minutes. All 106 steps: about 25 hours of step work, before reviews.
- Reviews will add a comparable amount over the course. At 10 minutes a day expect roughly 8 to 11 months; at 20 minutes, 4 to 6. These are estimates from default timings, not measurements.
- A setting `pathDepth: 'standard' | 'thorough'` can halve S2's second recall and S5's length for a faster pass. Thorough is the default this request asks for.

---

## 6. Sahih International sourcing plan

The publisher writes "Saheeh International"; Quran.com and common usage write "Sahih International". They are the same work.

### 6.1 What the work is

| Fact | Finding | Source |
|---|---|---|
| Translators | Umm Muhammad (Emily Assami), Mary Kennedy, Amatullah Bantley | [Wikipedia](https://en.wikipedia.org/wiki/Sahih_International); [GloQur review](https://gloqur.de/quran-translation-of-the-week-192-the-saheeh-international-a-saudi-team-translation-into-english/); [Daily Beast](https://www.thedailybeast.com/how-three-american-women-translated-one-of-the-worlds-most-popular-qurans/) |
| First edition | 1997, Abul-Qasim Publishing House, Jeddah | [Princeton catalogue record](https://catalog.princeton.edu/catalog/SCSB-11718689) |
| Later rights lines | A scan of the print edition is reported to carry © Abul-Qasim 1997 and Al-Muntada Al-Islami 2004, all rights reserved; seen in search results, not opened | [U] |
| Conventions | Square brackets for words supplied by the translators; "Allāh" rather than "God"; numbered footnotes | Wikipedia; samples below |
| Standing | Widely used; described by critics as reflecting a conservative Sunni reading | Wikipedia |

No page was found on which the publisher grants permission to app developers. [U]

### 6.2 Source options

| Option | Access | Identity and version | Coverage and shape | Stated terms (summarised) | Fit |
|---|---|---|---|---|---|
| **QuranEnc** `english_saheeh` | Keyless API per sura or ayah; CSV download. [Docs](https://quranenc.com/en/home/api/), [page](https://quranenc.com/en/browse/english_saheeh) | API listing on 2026-10-10: version 1.1.2, last update 2025-06-24. **Titled "English Translation - Noor International Center", "Issued by Noor International Center"**; the key says `saheeh`. Sample verses match the familiar Saheeh wording | Fields: sura, aya, translation, footnotes, its own Arabic. 1:1 is the basmala; 2:1 and 9:1 have none in front. Footnote markers `[n]` inline, bodies in a separate field | May be downloaded and re-published if: unchanged; publisher and QuranEnc named; version number stated; transcript information kept; notes reported back; kept up to date; no inappropriate advertising | **Recommended source of record**: the only option with explicit republishing terms and a version number |
| **Tanzil** `en.sahih` | File download (text, XML, SQL). [List](https://tanzil.net/trans/), [changelog](https://tanzil.net/trans/log/en.sahih) | "Saheeh International"; no version number; last logged fix May 2011; origin of the text not stated | One line per ayah. Footnotes and first-ayah handling not checked [U] | Non-commercial use only, otherwise permission from the translator or publisher; link back if more than three translations are used; the list itself may not be redistributed | **Cross-check**, from the supplier of the app's Arabic text |
| **Quran Foundation API** (Quran.com) | OAuth2 client credentials from a backend. [Terms](https://api-docs.quran.foundation/legal/developer-terms/) (updated 2026-10-04), [content APIs](https://api-docs.quran.foundation/docs/content_apis_versioned/content-apis/) | The translation's resource id was not confirmed [U] | Verse and word endpoints | No caching beyond one week except through Content Sync; no prepackaged database or build-time bundle; redistribution as data needs a commercial licence | **Does not fit**: this app is a static export with no backend, and it builds its content in |
| **QUL** (Tarteel) resource 193 | JSON and SQLite, several shapes including footnote tags. [Resource](https://qul.tarteel.ai/resources/translation/193), [library](https://qul.tarteel.ai/resources) | "Saheeh International"; no version; a changelog entry dated 2026-08-18 corrects one ayah | Clean structure for footnotes and formatting | No licence shown on the resource; site terms at tarteel.ai not read [U] | Useful as a second diff source, not as permission |
| **alquran.cloud** `en.sahih` | Keyless API. [Terms](https://alquran.cloud/terms-and-conditions) | Edition id only | Verse text | Asks that the translator be credited; says translations come from rights-holders or public-domain editions without saying which | Derivative; no advantage |
| **Publisher, in writing** | Contact details are printed in the edition | — | — | The only route that settles permission | Pursue alongside |

A [support thread for another Qur'an app](https://feedback.gtaf.org/quran/p/possible-footnote-error-in-the-saheeh-international-translation-in-the-app) says its Saheeh International copy was taken from quranenc.com, which supports reading `english_saheeh` as that text. It is not proof.

### 6.3 Recommendation

Use **QuranEnc `english_saheeh`, pinned to version 1.1.2**, as the source of record, cross-checked against Tanzil `en.sahih`. Before it is built into the hosted copy, settle three things:

1. **Identity.** Ask QuranEnc whether `english_saheeh` is the Saheeh International text and what "Issued by Noor International Center" means for the edition. Diff it against Tanzil's file and record the differences.
2. **Gap-fills and "no modification".** A gap-fill hides a word on screen while the stored text is unchanged and is shown in full after the answer. Whether QuranEnc and the publisher regard that as acceptable is not stated anywhere. Ask.
3. **Hosting.** The hosted app is public at an unlisted address. Serving the translation there is re-publication. QuranEnc's terms allow it on conditions; Tanzil's allow non-commercial use. Neither is the publisher's own grant.

Accessibility of the text is not permission. Until 1 and 2 are answered, the translation can be developed against on this Mac and left out of the hosted build, the way private material was handled before the course was fixed in (`QCM_BUNDLE_COURSE`).

### 6.4 Source record and format

- **Files.** `quran/translation/en-saheeh.json` (text exactly as delivered) and an entry in `quran/sources.json`: source name, key, version, last update, URLs, retrieval date, bytes, SHA-256, ayah count, the title the source gives, terms summary, attribution wording. A test like `tests/unit/quran-sources.test.ts` fails on any drift.
- **Fetch script.** `scripts/fetch-translation.mjs` reads the 114 sura endpoints (or the CSV), checks 114 surahs and 6,236 ayahs against Tanzil's ayah counts, writes the file and the record. Re-running with the same version gives the same bytes. It checkpoints per sura.
- **Verse identifiers.** `surah:ayah`, the same numbering and order as Tanzil's file and `course/ayah-links.json`. Any mismatch in ayah count stops the import.
- **Basmala.** Tanzil's Arabic file puts the basmala before the first ayah of every surah except 1 and 9; the app already skips those tokens. QuranEnc gives 1:1 as its own ayah and nothing before 2:1 or 9:1 (checked). So there is no English basmala to strip, none is ever synthesised, and no exercise uses the skipped tokens.
- **Text.** Stored and hashed byte for byte: macrons, curly quotes, dashes, brackets. Nothing is normalised in storage. Comparison for grading folds case, punctuation and macrons.
- **Brackets.** Square brackets mark words the translators supplied. They are shown as published. A bracketed word is never a gap-fill answer, because it has no Arabic word behind it.
- **Footnotes.** Markers are `[n]` with n numeric, which must be told apart from bracketed words. Markers render as a small superscript that opens the note; they are never removed from the stored text, never inside a blank, and footnotes are never answer material.
- **Attribution.** Wherever the translation is shown, and on a sources page: the translation's name as the source gives it, QuranEnc.com with a link, the version number. Tanzil's credit for the Arabic stays where it is.
- **Updates.** A new QuranEnc version is fetched deliberately, diffed, and every mapping whose verse changed returns to review.

### 6.5 Course gloss and verse translation are different things

| | Course gloss (`VocabRow.meanings`) | Sahih International verse |
|---|---|---|
| Says | What the workbook lists for the word | How the translators rendered a whole ayah |
| Unit | One entry | One ayah |
| Context | None | Bound to the ayah |
| Authority here | The course; unverified by a teacher | The published translation |

They can disagree without either being wrong. The pack's own first example shows it: in 2:2 the first word is the entry the course glosses "That" (`htu85-p1-l01-002`), and the QuranEnc text of that ayah begins "This is the Book" (checked through the API). An English gap-fill there would expect "This" while the course teaches "That". Every bilingual exercise has to say which of the two it is asking for.

### 6.6 Alignment

An English verse does not map word for word onto the Arabic. The unit is a **reviewed span mapping**:

```
{ id, ayah: "2:2",
  arabic:  { tokens: [0], text: <from Tanzil> },
  english: { start, end, text: <from the translation file> },
  vocabId, 
  relation: direct | inflected | phrase | attached-particle | idiomatic,
  glossMatch: exact | inflected | synonym | divergent,
  evidence: [ { kind: lexicon | word-by-word | reviewer, detail } ],
  status: candidate | reviewed | rejected,
  reviewedBy, reviewedAt, translationVersion, textSha256 }
```

Stored in `course/translation-links.json`, made by script, never edited by hand, like the ayah links.

**What can be automated**

1. Start from existing form links (`course/ayah-links.json`), main links only, in the short ayahs the app already prefers (22 words or fewer, the ten shortest per entry).
2. Search the verse's English, outside brackets and footnote markers, for the entry's accepted answers (`acceptedAnswers` in `grading.ts`) and simple inflections.
3. Classify: exactly one hit → candidate; several hits → ambiguous; none → divergent.
4. Add support where an independent word-by-word gloss for that token shares a content word with the span. QUL lists word-by-word translations and Quran.com publishes one; which languages QUL covers and on what terms was not checked [U]. Such a file would be build-time evidence on this Mac, like the grammar file, not something shipped.
5. Flag the hard cases for a person rather than guessing.

**What needs a person**

| Case | Why | Handling |
|---|---|---|
| Several English hits | The script cannot tell which one the token is | Reviewer picks, or reject |
| No hit (divergent), as in 2:2 | The translators chose another wording | Reviewer may map it as `divergent`. Not used in scored gap-fills at first; later shown as a "notice" card |
| Multiword entries (67) and phrases | Several tokens, sometimes not adjacent | Reviewer sets both spans |
| Attached particles | One Arabic token, two English words | The whole token and the whole English phrase, or leave out |
| Inflected forms | The course lists a dictionary form; the ayah has a conjugated verb, which English renders with its subject and tense | Span is what the translation says; grading follows 6.7 |
| Words the English leaves out, and bracketed English | No counterpart on one side | Never mapped |
| Several senses ("religion" / "judgment") | The link says form, not meaning | Reviewed only when the English span is among the entry's meanings; otherwise divergent |

**Review.** An Owner tools screen shows the ayah with the token marked, the verse with the proposed span marked, the course gloss and any word-by-word gloss, with Confirm, Adjust, Mark divergent, Reject. Each decision stores who and when. **Only `reviewed` mappings appear in scored bilingual exercises.** Review runs ahead of the learner, lesson by lesson; two reviewed mappings per entry are enough to switch a word's S4 to bilingual gap-fills. Part I is 90 entries, so about 180 decisions.

**Content tiers**

| Tier | What it is | May be used for |
|---|---|---|
| T0 | Rule-made form link, unreviewed | Find-the-word and Arabic gap-fill by selection (they test form, not meaning); the labelled course-gloss card as unscored practice |
| T1 | Candidate mapping, unreviewed | The review queue only |
| T2 | Reviewed mapping | Scored meaning in context; both bilingual gap-fills |
| Held back | Quarantined word, link or example | Nothing |

### 6.7 The two directions

**A. Read the English, supply the Arabic.** The verse is shown complete with the mapped English span underlined. The ayah is shown with the mapped token hidden. The learner chooses the Arabic from 4 to 6 tokens, or types it if that is enabled (4.4). Correct: the hidden token. Afterwards: the ayah in full, exactly as in Tanzil's file, with reference and credits. Skill: `produce`.

**B. Read the Arabic, supply the English.** The ayah is shown complete with the token highlighted. The verse is shown with the mapped span hidden. Two objectives, never mixed in one question:

| Objective | Prompt | Accepted | Input | Scoring |
|---|---|---|---|---|
| **Meaning** | "What does the highlighted word mean here?" | The entry's accepted answers, the reviewed English span, their simple inflections, and wordings the learner has approved | Typed | Scored under `context`. Feedback: "A valid meaning. The published translation reads …" |
| **Published wording** | "Which words complete the translation?" | The hidden span only | Selection among spans from other reviewed mappings of similar length | Practice only. Nobody should have to guess a translator's exact wording from nothing |

**Fallback when no reviewed mapping exists.** S4 uses the T0 formats and, if wanted, the existing course-gloss card with its current wording that the app stores no translation of the ayah. The stage is not blocked, no translation is shown as if it were aligned, and nothing is invented.

### 6.8 Unresolved

- Whether QuranEnc's `english_saheeh` is the same edition Quran.com labels Sahih International.
- Whether the publisher permits this use, and whether hiding a word on screen is acceptable to them.
- Tanzil's file contents (footnotes, first-ayah handling) and QUL's terms.
- A word-by-word English source and its licence.
- Who reviews mappings: the owner needs the translation to do it, and a teacher's review is stronger.

---

## 7. Worked learning journey

Step 1 of lesson `part-1-l01` as the app forms it today, with the proposed stages. Ids and glosses are from `course/pack.json`. Ayah references are ones the test copy actually served for these words. No translation text is used beyond the 2:2 fact in 6.5.

| ID | Course gloss | Notes from the pack and links |
|---|---|---|
| `htu85-p1-l01-001` | This | Shares its gloss with 003. Short ayahs available by form link, e.g. 26:137 |
| `htu85-p1-l01-002` | That | Shares its gloss with 004. Three pack examples including `htu85-p1-ex-001` (2:2); also 100:7 |
| `htu85-p1-l01-003` | This | Same spelling as 011 "These". No ayah eligible (shared spelling) |
| `htu85-p1-l01-004` | That | Same spelling as 012 "Those". No ayah eligible |
| `htu85-p1-l01-005` | These | Shares its gloss with 011. Three pack examples; also 15:68 |

The Arabic of each entry is in `course/pack.json` and on the lesson page; it is not repeated here, because the project keeps course text in the course files only.

This step holds two same-gloss pairs, so rule 5.1 would make it a step of 4 and move 005 to step 2. It is traced with all five to match what the app does now.

**Day 1**

- **S1 Meet** (11 screens). Teach 001; teach 002; choose the meaning of 001 (options exclude "This" from 003, so one answer is right); teach 003, whose card says the spelling is also listed as "These" but does not ask for it yet; choose 002; teach 004; choose 003, where "These" is not an option; teach 005; choose 004 and 005. Matching board of the five pairs, built so that 001 and 003 are not both on it with the same English tile. Events: `teach`, `mc-meaning`, `match`; none moves a schedule.
- **S2 Recall** (10 items; no review items exist yet). Typed meaning for 004, 001, 005, 003, 002, then again in another order. For 003 either "this" or "these" is accepted and the feedback lists both. The first typed answer for each word is the day's one schedule-moving attempt, capped at Good, due in 10 minutes. The second is practice. Suppose 002 is missed: it is revealed, returns 3 items later as choose-the-meaning, then typed again, then once more 5 items on.
- **S3 Produce** (10 items). "This": choose the Arabic. Options never contain both 001 and 003; whichever is the target, the feedback adds "also listed with this meaning". Word bank of six for each word. No schedule changes; `produce` cards are not created by selection.

**Day 2**

- **Warm-up.** One typed recall per word. Each is a real next-day attempt: scored, and a success is the first delayed evidence (stage Strengthening). A word missed here repeats S2.
- **S4 In the ayah.** 001: find the word in 26:137, then an Arabic gap-fill in another short ayah. 002: find it in 100:7; then, because `htu85-p1-ex-001` (2:2) is where the translation diverges from the course gloss, that ayah is used for the Arabic gap-fill only, never an English one. 005: find it in 15:68, then a gap-fill. 003 and 004 have no eligible ayah: a contrast drill sorts 001/003 and 002/004 by their endings. Bilingual gap-fill: `⟨reviewed mapping required: none exists yet⟩`.
- **S5 Mix** (12 items). With only step 1 learned, all 12 come from the step: typed meaning ×5, word bank ×4, find-the-word ×3. From step 2 on: 6 step, 3 recent, 2 due or weak, 1 older.
- **S6 Check** (10 items; here 5 typed and 3 choose-the-Arabic, since no recent words exist). No hints, results at the end. Pass: at least 80% and all five typed items correct. If 002 is missed: repair loop beside 004, then a re-check of 002 alone.
- Step 1 shows **Ready**. Step 2 opens (006 to 010), and its S2, S5 and S6 now carry step 1 words as review items.

**Later.** FSRS brings the words back on its own schedule. While Learning they come as typed meaning; once Strengthening, 001, 002 and 005 alternate with find-the-word and Arabic gap-fills; 003 and 004 stay isolated or in contrast drills. The lesson check opens the study day after step 3 is Ready. The milestone still needs three separate days with a seven-day latest gap.

What the learner has done with each word before step 2: about 9 retrievals in 5 formats over two days, one of them a next-day recall, against one flashcard today.

---

## 8. Implementation roadmap

Effort is focused build days for one developer or agent, tests included. Every phase goes on a branch; merging to `main` publishes the hosted site and waits for the owner.

### Data-model approach

- **No new skills and no new task types.** New exercise kinds are stored under the six existing `taskType` values with a new optional `format` field. The cloud table keeps events as JSON and checks only id, command id and size, so no migration is needed there. Older builds, backups and reports keep working because they read `taskType`, `scored` and `rating`.
- **New optional event fields**: `format`, `unitId`, `stage`, `practice`, `rules`, `sinceExposure`, `mappingId`, `spelling`. All optional, all carried by sync and backup as they are.
- **Path state is derived from events** (`pathState(course, events, settings)`), so it syncs between devices with no new table and survives a rebuild. This matters because lesson unlocks and settings do not sync today.
- **No IndexedDB version bump** for the Path. Session items gain optional fields (`format`, `options`, `pairs`, `mappingId`); sessions stay local.
- **Settings** gain keys with defaults (`pathDepth`, `arabicInput`, `maxUnconfirmed`, `checkPassPct`); `ensureBootstrap` already fills in missing keys.
- **Content** arrives as static files beside the ayah links.

### Phases

| Phase | Work | Files | Depends on | Days | Acceptance |
|---|---|---|---|---|---|
| **0 Integrity fixes** | (a) One schedule-moving attempt per card per day; Good cap on the introduction day; `rules: 2`. (b) Distractor rule 4.3.1. (c) Prompt groups for same spelling. (d) Guaranteed return distance. (e) Summary and points separate "right after reading". (f) Tolerant reader: an unknown `taskType` or `format` is kept, not dropped | `services/study.ts`, `domain/scheduler.ts`, `domain/grading.ts`, `domain/planner.ts`, `features/session/SessionScreen.tsx`, `domain/xp.ts`, `services/backup.ts`, `services/sync.ts` | — | 3 | Ten same-day attempts leave the same due date as one. Over the whole pack no multiple-choice item has two acceptable options. A miss on the last card returns after 3 items. Rebuilding from pre-change events gives the same schedules as before. Existing 100 unit and 53 browser tests pass |
| **1 Units and stages with existing formats** | Step builder; six stages using teach, choose-the-meaning, typed, flashcard, say-the-Arabic, course-gloss context; pools; readiness from events; step check on the exam runner; repair loop; Path and Lesson screens show steps; Today continues the Path; comeback rule; unconfirmed cap | new `domain/path.ts`, `domain/path-config.ts`, `domain/selection.ts`, `domain/readiness.ts`; `planner.ts`, `session-start.ts`, `PathScreen.tsx`, `LessonScreen.tsx`, `TodayScreen.tsx` | 0 | 6–8 | The next step cannot start until S6 passes, except by class jump. A step's stage sessions resume after reload. Stage state is identical on a second device after sync. Lessons with existing history stay open (migration below) |
| **2 Formats without new content** | Choose the Arabic, matching, word bank and tiles, find-the-word, Arabic gap-fill, contrast drill; format registry; Arabic normaliser shared with the linker | new `domain/formats.ts`, `lib/arabic-match.ts`, `features/session/tasks/*`; `tasks.tsx`, `components/arabic.tsx` | 1 | 6–9 | Each format has unit tests for answer rules and a browser test at phone size in WebKit and Chromium. Ayah text in the DOM after the answer equals Tanzil's string character for character. Touch targets 44 px; keyboard and screen-reader paths work |
| **3 Translation and alignment** | Fetch script and source record; attribution; candidate script; review screen; mappings file; meaning-in-context scored on T2; both bilingual gap-fills; build switch to leave the translation out of the hosted copy | new `scripts/fetch-translation.mjs`, `scripts/align-translation.mjs`, `course/translation-links.json`, `quran/translation/`; `features/admin`, `services/quran.ts`, `scripts/scan-artifacts.mjs` | 2; decisions D4, D6, D7 | 6–10, plus review time | Hash test on the translation file. No unreviewed mapping reachable from a scored exercise (test over the whole file). Attribution present wherever the text shows. `scan` knows where translation text may appear |
| **4 Cumulative checks and tuning** | Lesson check, enlarged part checkpoint, weekly mix; format by word stage (5.8); "needs another approach"; report additions | `planner.ts`, `PathScreen.tsx`, `domain/reports.ts`, `features/progress` | 1 (2 for full variety) | 3–5 | Part checkpoint draws from every lesson of the part. Reports show first next-day recall by step |

### Migration

- **Existing progress.** Words introduced before the change have no step events. They are treated as introduced with readiness unknown. Every lesson that has at least one introduced word at the changeover stays open; nothing the owner already reached is locked. Each such lesson offers one placement check (the lesson exam) that marks its steps Ready in one go. No word is taught again unless it is missed.
- **Older backups** restore as now; the same placement rule applies. Backups written after the change carry the new optional fields; the tolerant reader (phase 0f) must ship before any build writes them. Bump the backup `schemaVersion` only if a required field is ever added.
- **Sync.** Ship 0f first and let both devices take it (the app updates itself when brought to the front). Events from then on are safe in either direction. Sessions in progress are local; a step started on the Mac is resumed there, and the phone shows the stage as not yet done until the events arrive.
- **Schedules.** Not rewritten. The one-per-day rule applies only to events marked `rules: 2`.
- **Class jump, backups, updates, design.** Unchanged. The Path keeps its thread and panels; steps add a row of stage dots under the open lesson.

---

## 9. Validation plan

### Software correctness

| Area | Check |
|---|---|
| Progression | Unit: `pathState` over synthetic event logs for every stage transition, class jump, placement, carry-forward. Browser: full step on a phone-size WebKit profile; the next step button is absent until S6 passes |
| Grading | Table tests for typed English (existing set plus twins and same-gloss cases); Arabic normaliser against every course entry and every linked ayah token, so each entry matches its own tokens and no two different entries match each other |
| One right answer | Property test over all 466 usable entries and both directions: no generated option set contains a second acceptable answer |
| Repeated answers | Property: any number of same-day attempts gives the same FSRS state as the first, apart from one applied miss. `successDates` never gains two entries for one day. Rebuild from events equals live state |
| Mistake return | For every position of a miss, including the last card, at least 3 items precede its return; limits hold |
| Cumulative selection | Pool quotas met when pools are full; fall-through when empty; one card per word and per prompt group; same seed gives the same session |
| Content integrity | Hash tests for the Qur'an text and the translation; rendered ayah equals source after the answer; no blank covers a footnote marker or a bracketed word; no scored exercise reads a mapping that is not `reviewed`; quarantined records unreachable; `npm run scan` finds course and translation text only where allowed |
| Persistence | Reload and tab-close mid-stage; two tabs; storage failure message; midnight during a stage with a fixed clock; exam finalised twice |
| Sync and backup | Two-device browser test: stage done on one device shows done on the other. Old backup restores and applies placement. New backup read by the tolerant reader. A pre-0f build reading new events is the failure the tolerant reader exists to prevent; test that 0f keeps them |
| Phone and accessibility | 360 px layout, 44 px targets, focus order, labels on Arabic options (`lang="ar"`, `dir="rtl"`), reduced motion, axe on every new task; matching and tiles usable without drag |
| Live site | After a merge the owner asks for: `npm run scan:hosted`, the hosted browser tests, and the update check in WebKit that the workspace rules require |

### Evidence that learning improves

Software tests cannot show this. These can, from the event log, with the caveat that it is one learner:

| Measure | Definition | Compare |
|---|---|---|
| First next-day recall | Share of words whose first attempt a study day or more after introduction is an unaided success | Words introduced before the change against after |
| One-week recall | The same at the first attempt 7 or more days out | Before and after |
| Lapses | "Again" per 100 delayed reviews | Before and after |
| Cost | Active minutes per word reaching Strengthening, and per word reaching the milestone | Before and after |
| Carry and leech rate | Words carried forward or flagged per step | Trend; tune step size |
| By format | First-try accuracy per `format` | Find formats that are too easy (always right) or mis-specified (often overridden) |
| Checks | S6 first-pass rate; lesson check score against S6 score | A high S6 with a low lesson check means the gate is too soft |

Decide before looking what would count as no improvement: for example, first next-day recall not higher after 10 steps. Then loosen or tighten the defaults in `path-config.ts`. Small samples must be labelled as such, as the Progress screen already does.

---

## 10. Decisions and limitations

### Can proceed from the evidence

Phase 0 and phase 1. They use existing content and formats, need no permission, and address findings F1 to F15.

### Needs the owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | Adopt the readiness gate and accept the slower pace (about 5 words per 13 to 16 minutes) | Yes, with `pathDepth` to shorten it |
| D2 | Apply the daily new-word limit on the Path | Yes, as an upper bound |
| D3 | Same-spelling entries: one prompt per spelling; and whether a twin may be introduced with its partner, which moves a word a few places inside a lesson | One prompt per spelling; keep order unless a teacher prefers otherwise |
| D4 | May unreviewed, rule-made ayah links keep moving the `context` schedule | No: practice only until reviewed. This lowers context "progress" at first |
| D5 | Arabic input | Selection by default; tiles and keyboard optional |
| D6 | Translation source and where it may appear | QuranEnc pinned; local builds only until identity and permission are answered |
| D7 | Who reviews mappings and how many per word | Two per entry, lesson by lesson; a teacher if available |
| D8 | Meaning-to-Arabic inside the Path | On, by selection; self-graded and typed production stay optional |
| D9 | Typed or self-graded recall as the default | Typed, with self-grade as an accessibility switch |
| D10 | Existing progress | Keep everything open; one placement check per started lesson |

### Needs someone who knows the Arabic

- A note that separates the 17 same-gloss groups (for example the two entries glossed "This"), which the pack does not carry.
- The senses of words with more than one, the 32 link rules, and every span mapping.
- The 36 spelling notes and the held-back word already waiting in Owner tools.

### Not verified

- **No physical iPhone.** Phone behaviour was seen at 375 px in the desktop browser pane only.
- **The hosted app was not exercised.** Only its `version.json` and `health.json` were read. The local 0.5.0 build was used on the grounds stated at the top.
- **The owner's own history was deliberately not opened**, so no baseline numbers were taken from it.
- **Time was simulated.** No behaviour was observed across real days.
- **The test suites were not run** for this audit.
- **Translation.** Tanzil's `en.sahih` file was not downloaded. QUL's and Tarteel's terms were not read. The Quran Foundation resource id was not confirmed. The print edition's copyright page was seen only in search-result summaries. No reply exists from QuranEnc or the publisher. Five verses were read through QuranEnc's API to check structure; nothing was stored.
- **Alignment yield is unknown.** How many form links produce a single-hit candidate has not been measured; phase 3 should start by measuring it on Part I.
- **Timings are estimates** from the app's default seconds per card.
- **The "80%" and "85%" in the course title** describe the workbook's word list. Knowing these entries is not the same as understanding that share of the Qur'an, and nothing in this plan measures comprehension of whole ayahs.

### Left in the project by this audit

This file only. It is not committed and not linked from `docs/index.md`. A temporary launch entry used to serve the isolated copy was removed; the working tree is otherwise as it was.
