# Changelog

## Unreleased — 2026-12-19

The repository is public, so the course is no longer in it (owner decision, `docs/decision-log.md`). Nothing about the app or the course changes.

- `course/pack.json`, `course/ayah-links.json` and `course/repeated-ayahs.json` are untracked and kept in `private-content/course/` on the Mac (`scripts/course-files.mjs`, `course/README.md`). A build there carries the same course, byte for byte.
- A checkout without them builds with no course, as `npm run build:public` does. A production build on Vercel without them stops, so a merge into `main` no longer publishes; `npm run deploy` from the Mac does, and uploads those three files and nothing else from `private-content/`.
- `npm run scan -- --git` fails if any of the three is tracked again.

## 0.14.0 — 2026-11-09

Asked for by the owner on 2026-11-09: three Yaqeen Books lists (Top 500 Words 2024, Top 500 Phrases in the Quran, Top 50 Verses) moved into the project, extracted and made part of the learning, with the owner's four choices (`docs/decision-log.md`, 2026-11-09). Merged to `main` and published on the owner's "merge and deploy" of 2026-11-09 (pull request 17, after 0.13.0 in pull request 15). No database change. The three PDFs were uploaded to private storage on the owner's yes the same day (see `docs/project-status.md` for the file list).

- **The PDFs** are in `private-materials/` (ignored by Git, listed with their checksums in `source-manifest.json`), as the workbook's are.
- **Extraction** (`scripts/extract-yaqeen.mjs`, `npm run extract:yaqeen`) reads every page and keeps each one in `work/yaqeen/pages/`. The PDFs' own Arabic is stored as glyphs in drawing order and is used only to find each item. The Arabic shown comes from Tanzil's text or the grammar file, matched through `src/lib/arabic-forms.mjs`. The book's counts are compared with what the files give, and any difference is kept as evidence; nothing is corrected. Results stay in `private-content/yaqeen-*.json`, with review lists in `work/yaqeen/*-report.md`:
  - all 50 repeated ayahs were found as whole ayahs; four counts differ from the book's
  - 492 of 500 phrases were found as whole words, 448 of them in the ayah the book cites; the other eight are written inside a longer word in the Uthmani text
  - 566 words were read; 421 are already in the workbook. Of the rest, 107 were found in the text or grammar file and 45 wait for a person
- **The course, 2026.11.09-1** (`scripts/course-merge-yaqeen.mjs`, `npm run course:yaqeen`):
  - **Part IV, Common words:** 75 words and verbs not in the workbook, in 8 lessons. Part IV is open from the start, beside the workbook.
  - **Part V, Common phrases:** 486 phrases in 49 lessons. Each lesson opens when the workbook lesson that teaches its last word is open.
  - 407 workbook words gain the list's transliteration and count, and 146 workbook verbs their forms.
  - Left out for a person (`work/yaqeen/merge-report.md`): nine words with a workbook word's letters but other vowels (a written answer could not tell them apart), and words the book prints twice, folded into one entry.
- **Nothing is taken from the workbook.** A common word is linked only to words of the Qur'an that no workbook entry has. A phrase is a new link kind, `over`, laid over its words, and each word keeps its own link. The workbook's figures on Words in ayahs are what they were, to the word (`tests/unit/reports.test.ts`).
- **On screen:**
  - **Path:** Parts IV and V run through the same stages, checks and scheduler. A phrase is found, blanked and highlighted as one run of words. A phrase of more than two words is built from tiles, not typed.
  - **Practice → Verb forms:** one form of a verb you have met, named from the list's five (past tense, imperfect tense, imperative, active participle, verbal noun). Only forms found as written in the Qur'an are asked, and only for a verb with three that differ (128 verbs). It is a new format under `recognition` and is practice only.
  - **Translate → Ayahs the Qur'an repeats:** the 50, ranked as the list ranks them, each read from Tanzil at its first place and shown with its other places and how many of its words are yours. A session can be started from them alone. `course/repeated-ayahs.json` holds places only.
  - **Words:** sort by the list's count, and filter by list. **Word page:** the list, its count beside the count found here, and a verb's forms with their places.
  - The list's transliteration is shown with answers when Settings → Show transliteration is on; your own comes first.
  - **Owner tools** counts the workbook's checks apart from the lists'.
- Phrases are not offered for translation-link review. A card that asks a phrase's meaning in an ayah stays practice, like any card without a confirmed link.

## 0.13.0 — 2026-10-18

Asked for by the owner on 2026-10-17 in six requests, with the choices they made when asked (`docs/decision-log.md`, 2026-10-18), built on the branch `games-and-fixes` and merged on the owner's "Merge and publish, and update the copy on port 3036". No database change, no upload, no new dependency.

- **Practice: How many cards** offers 25, 50, 75, 100 or All, 25 by default (5 to 30 before). It is chosen each time and not saved.
- **"Also right" only for the same meaning.** A choose-the-Arabic card wanted a second word as "also right" because the check for a shared meaning split every gloss at a slash, and one gloss uses a slash inside a phrase rather than between two meanings. There are now two checks (`src/domain/grading.ts`):
  - `meaningsOverlap`, broad, keeps a word out of the wrong choices when it could be taken for the right one. It now also reads every step of an arrow and the head of a comma phrase, which catches three pairs that could both be offered before.
  - `sameListedMeaning`, narrow, decides what else is right: a whole listed meaning the same, ignoring case, dots and an attached plural. A slash is never split; a qualifier in brackets written apart, a comma, a leading "to" and a question mark keep two senses apart.
  - Over the built-in course 91 pairs had been "also right"; 18 are now, the ones the course glosses identically. Typed answers are checked exactly as before.
- **One link rule:** the "yes" entry is linked only where the grammar file marks an answer particle. Three ayahs in which the same letters spell a noun for livestock are no longer linked to it (`course/link-rules.json`; counts in `docs/ayah-links.md`).
- **No explanation under "Correct"** on choose-the-Arabic, word-tile, tap-every-one and write-the-Arabic cards. Cards with an ayah keep their lines. An empty notice body is no longer drawn.
- **Checks and exams ended early keep their answers.** Ending one from Today, from its results page, or by starting another session now saves the answers given, checked as the results page would. A sitting with questions unanswered marks its answers `partial`: study that moves schedules, never a check passed (step, placement, part checkpoint). Answers saved before carry no mark and count as they did.
- **Numbers from other devices arrive.** Sync waits only while a session is on screen or has a heartbeat under three minutes old, not for any session ever left open, and runs every two minutes while the app is on screen. Today shows milestones that arrive by sync without being opened again.
- **Analytics that add up.**
  - Progress: a "Translating ayahs" section (each way: ayahs, different ayahs, words right, this week and all time, and how many were practice) and a "Points and levels" section. Words chosen on whole-ayah cards are no longer mixed into the multiple-choice figure.
  - Weekly report: the work line says what moved a review date, what was practice, what was chosen and how many words were in whole ayahs; a Translating part; game answers on a line of their own; a `game` column at the end of the attempts CSV.
  - Session summary: "Recall attempts" and the figures under it count only answers that moved a schedule, as Progress does; answers that moved none are a "Practice" figure of their own.
  - A step's translating stage shows "in progress, X of Y".
- **Games** (More → Games, `/play/`), the owner's choice of two:
  - **Word Rush:** one minute; a word's meaning chosen for its Arabic, or the other way, or both in turn. 2 points a word, twice that from the sixth right answer in a row, three times from the eleventh. Uses words met that are not due for review today and not waiting in an open session.
  - **Ayah Hunt:** five ayahs, 20 to 45 seconds each by length; tap every word you have studied. 3 points a word found and 5 more for all of an ayah; a tap on any other word costs 4 seconds and saves nothing.
  - Each answer is saved before its result shows, under three new formats within the existing task types (`game-meaning`, `game-arabic`, `game-find`), stage `game`, unscored, with no rating: no copy of the app moves a schedule from it. A round is not a session; its answers carry the round's id.
  - Game time counts toward the day's minutes, the study day and the streak. Game answers are kept out of every figure about what the answers show.
  - The games earn at most 200 points a day. A round pauses itself in the background, holds back sync and the app's own update while it runs, and cannot start while an exam is open.
- **Levels.** Study and game points form one total, worked out from the answers and never stored, shown as a level with a bar to the next on Today, Games and Progress (level 2 at 100 points, 3 at 250, 5 at 700, 10 at 2,700). Hidden with "Show points" off; a game then still shows its round score.
- The answer order shared by reports, points and games is in `src/domain/order.ts`.
## 0.12.1 — 2026-10-18

Asked for by the owner on 2026-10-18: "I'm trying to move on to prepositions module but there's no way for me to unlock it ... There's no button to take this course. Look into the issue and ensure it doesn't happen to me in the future." Built on the branch `path-hold-actions`. No database change, no upload, no new dependency.

- **The cause.** When a new step is held back (more reviews due than fit in a session, a return after days away, too many words waiting for their first later-day recall, today's new-word limit reached, or more than two lesson checks waiting), the lesson page, the Path, Today and the end of a session showed only "This step is waiting" or "The next step is waiting" with a sentence. There was no button. The one way past a hold, "Open it now for class", is shown only on a lesson that is still locked, so a lesson that was open but held could not be begun at all. With three lessons met in a few days, the cap of 15 words waiting for a later-day recall is the likeliest hold to have met the owner at Prepositions.
- **A hold now always comes with buttons** (`HoldNotice` in `src/features/path/StepParts.tsx`, on the lesson page, the Path, Today and the end of a session):
  - "Review N due", when reviews are due: starts today's session, which is those reviews.
  - "Take a lesson check: …", when lesson checks are waiting: goes to the first such lesson.
  - "Change the daily limit" (the plan) or "Change the limit" (Settings), for the two holds that are limits.
  - "Meet N new words anyway" (or "Start this step anyway" for words met before), always: opens the step's first stage. Nothing is saved for the choice; the step's first answer makes it begun, and no hold applies to a begun step. Nothing is marked ready or learned, and reviews carry on as they come due.
  - When words are waiting for their later-day recall and none is due yet, the notice says when the next one comes due.
- A hold carries the reviews due now and the date the next waiting word comes due (`PathHold.due`, `PathHold.nextDue` in `src/domain/path.ts`). When a hold applies is unchanged.
- Today's two-card row could be 2px wider than a phone at twice the text size, when a card held a long button. Its single column now shrinks to the screen (`grid-cols-1`).

## 0.12.0 — 2026-10-12

Asked for by the owner on 2026-10-12 ("I want to add a new section ... for translating the Quran"), built on the branch `translate-ayahs` to the answers the owner gave to twelve questions the same day (`docs/decision-log.md`), and merged on the owner's "Merge and publish". No database change, no upload, no new dependency.

- **A seventh stage in every step: Translate.** It sits after "In the Qur'an" and before Mixed practice, and the step check waits for it. It is made of whole ayahs that hold the step's words: two read in Arabic, then two filled in from the translation (`PATH.translate` in `src/domain/path-config.ts`).
  - How many ayahs the stage is made of is written on its answers. The stage is done when that many whole-ayah cards have been answered, in however many sittings; coming back to it gives only what is left, and never an ayah it has already used. Nothing about it is stored outside the answers.
  - A step whose check was already sat or passed keeps its state. The stage is open there to go back to and holds nothing: the step's row on the lesson page has a "Translate" button until it is done.
  - A step none of whose words stands in a usable ayah recalls each word once in this stage instead, so that the stage can be finished.
  - On a device without the translation, all four ayahs are read in Arabic.
- **A Translate section** (More → Translate ayahs, `/translate/`): the same two exercises at any time, over every word that has been met, 3, 5 or 8 ayahs, both ways in turn or one way only. Ayahs where the largest share of the words are studied come first, and ayahs not yet translated come ahead of ones that were.
- **Arabic to English.** The ayah is shown plain, every word something to tap. Tap a word you have studied and give its meaning: typed, or marked yourself, as Settings say, with "Choose instead" and "I don't know" beside it. A tap on a word that is not yours says "not one of your words yet" and saves nothing. "I have found them all" then marks every studied word of the ayah: a studied word that was not tapped is shown as "Not found" and saved as a miss. The verse of the translation appears only then.
- **English to Arabic.** The verse of the translation, whole and unmarked, and under it the ayah with every studied word left out. Each gap is filled on its own: chosen from words of the text, built from letters or typed, as Settings say. The word as the course lists it is accepted where the ayah writes it with an ending or a joined-on particle. "Show me" and "Show the rest" give a word without counting it right or wrong.
- **What counts as a studied word:** any form of an entry that has been met, as the links from the text to the course have it. A spelling the course lists under two entries is one word that accepts either meaning. The words of a phrase are one word.
- **What moves a schedule: unchanged.** An answer on one of these cards moves a schedule only if it was produced (typed, self-marked, written) and a person has confirmed that the word carries its course meaning in that ayah. The links were made by rule and reviewed by nobody, so today nearly every answer here is saved as practice, and the finished card says how many of its words that applies to. Anything chosen from a list is practice, as everywhere else.
- **Saved as:** one answer for each entry on the card, under five new formats (`ayah-typed`, `ayah-self`, `ayah-chosen`, `ayah-fill`, `ayah-fill-chosen`) within the six task types every copy already knows. The stage is tagged `st`, the section `translate`.
- **Saved before shown, like every card.** Each word's verdict is written to the card's checkpoint before it is drawn; a reload brings the card back with those words answered as they were and no way to answer them again. Ending the session part-way saves the words already answered and nothing for a word that was not reached. A whole-ayah card does not come back in its session.
- Ayahs used: 3 to 18 words long. Two ayahs with the same text are never both given.
- Texts that said "six stages" say seven.

## 0.11.1 — 2026-10-12

Asked for by the owner in four messages on 2026-10-12 ("clean up the word cards"), built on the branch `card-cleanup` and merged on the owner's "Merge and publish" the same day. No database change, no upload, no new dependency.

- The card that shows a word already met says "A word you have met. Read it again." It no longer goes on to say what will be asked next.
- "Why this card?" is gone from under every study card, with the panel it opened (the reason the card was chosen, its stage, its schedule and the scheduler's estimate). The stage and the schedule are still on the word's own page; the reason a card was chosen is no longer shown anywhere.
- **Choose the meaning: the word in an ayah.** Once a meaning has been chosen, right or wrong, the card shows the word marked where it stands in one ayah, and under it that verse of the translation when the device has the translation. This replaces the line "Recognising a word is a first step. Recall without choices comes next and is what the schedule counts." Nothing of the ayah is shown before the choice.
  - Which ayah (`ayahToRead` in `src/domain/cards.ts`): one where the owner has confirmed which words of the translation stand for the word, if there is one; otherwise the course's own example; otherwise the shortest ayah of the rest of the text where the word stands in its plain form. It is the same ayah each time for a word. A word whose spelling the course lists twice has none unless a link was confirmed.
  - The verse is shown whole and unchanged. Words in it are marked only where a link was confirmed; otherwise nothing in the English is marked.
  - On a device without the translation the ayah is shown alone.
- **An ayah's box reads: the ayah, its verse of the translation, its place.** The last line is now only the place ("Qur’an 26:137"). The line "text: Tanzil Project, unchanged. The word was matched to your course by rule and not checked by a person" is gone from every card, and so is the credit line under a verse on a card.
  - For an ayah from Tanzil's text the place is a link to that ayah on tanzil.net. Tanzil and the translation are still credited by name on Words in ayahs and in Settings, and the translation in the owner's review tools.
  - When the verse is shown: at once on a card that does not ask what the word means (find the word, fill the gap in the Arabic); only after the answer on a card that does ask (the meaning in an ayah, typed or shown), because the verse would give the answer away. Where the owner has confirmed which words stand for the word, the verse is shown from the start with those words left out, as before.
  - Nothing is shown during an exam.
- **Fill in the blank:** the line "Shown is your course's meaning for this word. The app gives no translation of the ayah here." is gone.
- **"Stuck?" and "Reveal" on one line.** "I am stuck" is now "Stuck?" and "I don't know, show me" is "Reveal", on every card that had them. On a typed card the hint control and "Reveal" share a line under the answer box, which takes out the empty space at the bottom of the card.
- **"In the Qur'an" asks about ayahs only.** The stage no longer opens with a typed recall of each word on a later day, nor with a word carried over from an earlier stage, and earlier words are no longer mixed in as typed recalls. Mixed practice still opens with the first two. Earlier words are mixed in as find-the-word cards in an ayah.
  - One exception: a word of the step that has no ayah to be asked in keeps a single typed card there, because the stage is finished only when every word has been asked in it. In the built-in course that is 15 of 466 words, 10 of them spellings the course lists twice.
  - A confirmed link still gives "type the meaning of the highlighted word" in its ayah; that is an ayah question.
- Apart from which cards the ayah stage is made of, no change to what is asked, saved or scheduled.

## 0.11.0 — 2026-10-12

From the audit of 2026-10-11 (`docs/learning-upgrades-run/`), built on the branch `learning-upgrades` and merged on the owner's "Merge and publish" of 2026-10-12. No database change, no upload, and no new dependency.

**A card saves what it is about to show before it shows it.**

- Until now a card's feedback, hints and "show me" lived only on the screen until Continue. Reloading in between threw them away: the card came back blank, the answer just read could be typed in, and it was saved as an unaided first try. Reproduced on 0.10.0 before any change.
- Now the first answer, each hint and each reveal are written to the session row first (`saveCheckpoint`), and the card is drawn from that record. After a reload, a reopening or in another tab it comes back exactly as it was, with a note saying so, and with no way to answer it afresh. This holds for every exercise: typed, flashcard, in an ayah, multiple choice, matching, tiles, find the word, shared spellings, written Arabic and the two-language cards.
- What is saved for a card can never be cleaner than what it had shown, whatever the screen sends (`settleAnswer`). A right first answer stays right. "My answer meant the same" still works, and is saved as a correction.
- If that first save fails, nothing is shown and the card says so: "Not saved, so not checked yet".
- Ending a session, or starting another over it, with an answer or a hint already on screen now saves that card as it stood: a checked answer as checked, anything else as not recalled. The dialog says which before it is done. A word that was being shown is saved as shown.
- A word of a card that had shown nothing is still not saved at all.
- Answers carry five new optional fields: `guard`, `restored`, `closed`, `lastSeenAt`, `returned`. Answers saved before carry none, are not changed, and are read as "not known" rather than as clean or as failed. Progress says how many there are.
- Found on the way: a written-Arabic card in an ayah had no way on when the word as the course lists it stood one letter from its form in the ayah. It now settles at once.

**Reports say what the answers support.**

- **Met is not recall started.** Four words read and picked out from choices are 4 met and 0 with recall started, on the summary, the Path, the lesson, the word's page, the Words list (a new stage, "Met") and Progress. No schedule is made from reading or choosing.
- **A first try is not a repeat.** A chosen answer that comes back after a miss was counted with the first tries (5 of 6 where the first tries were 3 of 4). First tries and repeats are now counted apart, for every exercise, and a card with several words on it is counted once for each word.
- **A day before the learner started was not missed.** A profile started on a Sunday showed the six days before it as missed and 30 planned days. Days before the plan began (or before the first recorded study day, if that is earlier) are now "before you started" and are not planned.
- **The first day's milestone says what was done.** Earned from reading and choosing alone, it said "your first recall attempt". It now says practice, unless a recall was made.
- **Recall after a gap keeps its evidence apart**: answers the app checked, answers the learner marked (flashcards), and answers the learner corrected by hand, which are counted and are in neither figure. An answer given with the word on screen the same day or within twelve hours, in any session, is left out and counted apart. The panel says that a "later study date" is a date and not 24 hours, and gives the actual hours.
- **"A week on" says what it rests on**: how many of those words were practised in between, and how long before the answer the last card about each was.
- **Words in ayahs no longer says "You know".** It says how many words are forms of words started, counts words with only an attached particle apart, and offers a narrower view: words recalled after a gap and not since lapsed. A new section states the whole course's reach over the whole text under one stated count: 50,527 of 77,433 words (65%) are themselves a form of a usable entry; 57,737 (75%) counting words with only an attached particle. Neither is a share understood.
- `course/ayah-links.json` now states those counts over the whole text. It was remade by `scripts/link-ayahs.mjs`; its links, entries and sources are unchanged.
- The set-up screen no longer promises seven new words at a time: Path steps hold at most five.
- The attempts CSV has twelve more columns at its end: who marked the answer, hours since the last card about the word, whether the card was interrupted, and so on.

**Failures end, and say what is known.**

- A call to the database is given up after 20 seconds, and a download after 30 seconds with nothing arriving. Before, a request that was accepted and never answered held sync's one-at-a-time guard until the app was closed. It is reported as "did not answer in time", nothing from it is counted as confirmed, and the next sync sends everything once.
- Settings, Your profile shows four things apart: saved on this device, confirmed in your profile, waiting to be sent, and only ever on this device.

**One thing to do next.**

- Today has one button drawn as the next action in each state: start, resume, or the next stage of the Path. The week moves below it.
- Progress opens with where you stand, recall after a gap, and words that need attention. Eight sections of detail are folded away and open with a tap or the keyboard. Everything that was there is still there.
- Three places ran off the side of a phone at twice the text size in WebKit (Today's "Change plan", the Path's stage dots, the weekly report's tables). Fixed.

**Prepared, not active.**

- The gate for reviewed teaching content (`src/domain/concepts.ts`), with nothing behind it and no screen that reads it; five review packets in `docs/learning-upgrades-run/`.

Tests: 389 unit tests (65 new) and three new browser specs; numbers in `docs/learning-upgrades-run/validation.md`.

## 0.10.0 — 2026-10-11

A lesson introduced before lessons were worked in steps can now be worked in steps. The owner, 2026-10-11: "I started before the massive update. Why didn't the update backfill from the demonstrative pronouns? ... my version shows the old version only for demonstrative pronoun."

- **"Work this lesson in steps"** on a lesson's page, under the placement check, wherever the lesson has an "Introduced earlier" row. It lays the lesson out as a new learner sees it (twelve words: Step 1 of 3, four words each, six stages each). Nothing is saved by looking, and "Back to the placement check" returns.
- **The first card answered in Step 1 is what makes it so**, on every device: the choice is read from the answers, like the rest of the Path. From then on the lesson has no "Introduced earlier" row and no placement check; its step checks stand in its place. It cannot be undone, because answers are never deleted.
- **Nothing the words had is lost or reset.** Their answers, review dates, the day each was introduced and their recalls after a gap stay. Meet shows each word again and asks by choosing, which moves no review date. The typed recalls of the later stages are real reviews: at most one a day moves a word's schedule, as everywhere.
- **Nothing is locked by it.** Later lessons that were open stay open while the lesson is worked, and no limit on new words (words a day, words waiting for a first later-day recall, reviews due) stands in front of a step whose words were all met before. "Continue" and Today go to that lesson until its steps are ready, because it comes first in the course.
- The reading card says "A word you have met. Read it again" for a word already on a schedule, instead of "New word".
- A lesson only partly introduced earlier can be worked the same way; a step that holds a word never met is an ordinary step and locks and waits as one.
- Tests: 9 new unit tests in `tests/unit/path.test.ts` (old-style answers, the choice, each stage, a second device, holds, a placement check already taken); one browser test in `tests/e2e/layout.spec.ts` that stands on the choice, the lesson laid out, the lesson before each stage and the first card of each exercise in each stage, with the fit, finger-size and accessibility checks.

## 0.9.0 — 2026-10-11

A profile. The owner: "I need to start my own profile so that way whenever I leave and come back then it's saved for me. Can we do that through supabase. That way any update that happens then it'll remember my data", and, asked how to get back into it on a device that does not know them yet, chose a passphrase over an email sign-in and over keeping the long sync code. Published 2026-10-11: the database change was applied at the owner's "Yes, apply and publish" and read back (`supabase/README.md` has the state and the checks).

- **A passphrase opens the profile on any device.** The device turns the passphrase into a key (PBKDF2, 600,000 rounds, on the device) and the database keeps only a SHA-256 of that key, beside the sync code's. Neither the passphrase nor the key is stored anywhere but on the device that typed it. The sync code registered on 2026-10-10 keeps working, on the builds already published too. Capitals, quote marks and spacing do not count; a new passphrase must be at least four words, or twenty characters without spaces.
- **The first screen of a device that does not know the owner offers the profile first.** "Already studying on another device?": type the passphrase and the history, plan, settings and notes are there, with nothing to set up. Until now that screen offered only a fresh set-up, and the way back in was a 43-character code to paste in Settings.
- **Settings → Your profile** replaces "Sync between your devices": open it, start it, choose or change the passphrase, see when it was last saved and what is waiting. A device that came in with the sync code is asked to choose a passphrase. Changing the passphrase stops the old one at once; a device that came in by the old one is told, and asked for the new one.
- **The rest of the owner's own data travels:** settings, the choices made at set-up, lessons opened ahead, notes, favourites, reminders, transliterations and accepted answers, and milestones. For one of them the newest version stands on every device. Defaults that nobody chose never replace what the profile holds. Where the Words list was left stays with the device. They wait under an open study session, like answers.
- **What a device already had is added to the profile, never replaced by it**, when it opens the profile: answers and plans are added together.
- **Today** tells a device that is outside the profile so, with a link, in place of the reminder to make a backup; a device inside the profile gets no reminder. "Your data" in Settings says what the profile holds and what only a backup file carries.
- **The browser is asked to keep the site's storage** when a device opens the profile, so that it is not cleared when the device runs short of space. It may say no.
- A milestone reached on two devices keeps the earlier time and is announced once.
- A new migration, `20261011150000_profile.sql`, adds two tables (`passphrase_keys`, `profile_docs`) and five functions, and widens `is_owner()` to accept the passphrase's key. Nothing is removed. No function runs with more rights than its caller. With a database that does not have it yet, answers sync as before and the Profile panel says passphrases are not there yet.
- What still stays on each device: answers as they were typed, a session in progress, corrections made in Owner tools, and PDFs added to the library by hand.
- Tests: 315 unit tests (40 new: the rules of the two tables on the in-process database, the key, two devices and a third). `tests/e2e/profile.spec.ts` replaces `sync.spec.ts`: a profile started on one device and opened from a new device's first screen; a profile that began with a sync code; a stranger; the database out of reach. Each new screen is checked at phone size for fit, finger size and accessibility.

## 0.8.1 — 2026-10-11

Two things from the owner on 2026-10-11: a line on the cards that was not wanted, and a copy on the phone's Home Screen that had not moved to the new exercises.

- **The source citation line is gone from study cards and from a word's own page.** It named the lesson, the workbook, the PDF page and the printed page under every answer. A lesson's page keeps one link, worded as what it does: "Open this lesson in the workbook". The Path's reading section keeps "Read it in the Library", without the page numbers. Owner tools and the Library still name pages, where the page is the point.
- **A copy installed under 0.5.0 or earlier moves to the current version by itself.** The owner's Home Screen copy was still 0.5.0 a day and four versions later. The worker that retires the old offline shell had waited, as an update did in 0.5.0, for a tap on "Update now" or for every open copy to be closed, and an app on a Home Screen is rarely closed. It now takes control the first time the old copy is loaded, and the old copy then loads itself again from the server, once. The course, the answers and the library files are not touched. A browser in which the earlier worker is still waiting gets this one as its update the same way.
- `scripts/check-updates.mjs` checks that move with nothing tapped, with a real build of 0.5.0 and two of this version: loaded again on Today, loaded again in a session (the same card is on screen afterwards), loaded again with the earlier worker waiting, and closed and opened again. 37 of 37 in WebKit and in Chromium.
- Tests: the browser tests that followed a word's citation to the workbook now follow the lesson's link, and check that a word's page names no page.

## 0.8.0 — 2026-10-11

The owner's own files on every device. The verse translation and the course PDFs were on the Mac only; they now reach any device that has the sync code, from private storage, and stay out of Git and out of the hosted app. Published 2026-10-11: the migration is applied and the files are uploaded, each at the owner's yes (`supabase/README.md` has the state and the checks).

- **Private storage, opened by the sync code.** A new migration adds a private bucket and one rule that lets a caller read its files when they present the sync code, the same header that guards the study history. The app asks the database what is there, downloads what the device lacks, checks every file against its SHA-256, and keeps the translation in the browser's database and the PDFs in the Library. Nothing is asked of the storage on a device with no code.
- **The verse translation is no longer built in anywhere that is published.** Every build names the one version it accepts, by checksum; a device uses the text from storage only if it is that file. `QCM_BUNDLE_TRANSLATION=1` still builds it into a copy for the Mac, and is refused on a host. `npm run scan:hosted` now fails if a published copy has the translation or its proposals.
- **Course PDFs arrive in the Library by themselves** on a device with sync on: the workbook and the two word lists. The 158 MB scanned mushaf is listed and fetched only when asked for. A PDF the owner removes is not fetched again by itself.
- **Decisions about translation links travel with sync.** For one link the newest decision stands on every device; a decision taken back is taken back everywhere. They wait under an open study session like answers do. Owner tools → Translation says how many are waiting to be sent.
- **The proposals travel without the word-by-word gloss's words.** Only the places that gloss points at go to storage; the review screen on other devices says a second source agrees with a place, or marks where it points, and credits the corpus.
- **Owner tools → Translation says what brings the translation** when it is not on the device, for each case: sync off, arriving, nothing uploaded, a code the storage does not accept, another version than the build names, no connection.
- **Settings → Sync** says what the code now opens, and where the translation and PDFs stand on the device.
- **A files-only code for the live-site tests**, which can download the files and nothing else, so the tests for the translation and the reference PDFs run against the live site without holding the sync code.
- `npm run files:prepare`, `files:upload`, `files:check`, `files:reader` (`scripts/private-files.mjs`). An upload can be stopped and run again; the database is told what is there only after every piece is up.
- Fixed: in WebKit the Library could not show a stored PDF at all, because the app's own security header refused the frame. `frame-ancestors` is now `'self'`.
- Fixed while building: a status role on a definition in Settings → Sync that the accessibility check refuses.
- The browser database is version 4 (one new table, `privateFiles`). A backup made by this version cannot be restored into an older copy of the app.
- Tests: 275 unit tests (44 new: the schema's rules, the download path, decisions between two devices). Browser tests: `files.spec.ts` and `own-files.spec.ts` are new; the translation test in `exercises.spec.ts` and the reference-PDF test in `real-pack.spec.ts` now run against private storage, and fail rather than skip against the live site if the files-only code is missing.

## 0.7.1 — 2026-10-11

The last four details of the plan in `docs/path-audit-and-spec.md`, and two faults found while finishing them.

- **An independent word-by-word gloss supports proposed links** (plan 6.6, step 4). `npm run wbw:fetch` fetches the Quranic Arabic Corpus's word-by-word English, pinned to one commit, one gloss for each of the 77,429 words the grammar file counts. It is never tracked and never an answer. `npm run translation:align` now says, for each proposal, whether a word of that gloss stands where the course meaning was found (2,125 of 2,554), and, where the course meaning is not in the verse, where a word of the gloss stands (1,067 of 1,631). The review screen shows the gloss, offers the agreed place first, and offers the suggested place for the reviewer to judge as "same meaning" or "a different wording".
- **Every entry the course lists in more than one word is built from word tiles** in the word bank: all 66 usable ones, where 41 were before. The frame is the entry as the course writes it (a slash between alternatives, brackets round a second form, an arrow, a gap) with its words left out.
- **After a check under 60%, the first three stages open again for the missed words from the next study day** (Meet, Recall, Arabic from meaning), and the re-check waits for them. On the day itself the short look is still there.
- **At its milestone a word is recalled in an ayah wherever a person has reviewed the link:** a confirmed link into the translation, or an ayah whose link to the entry the owner has approved. A miss brings the word back on its own. A word with no reviewed link is met in an ayah first and then recalled on its own, because nothing unreviewed is ever scored.
- Fixed: that recall "in the ayah" was not drawing the ayah or the verse (the card showed the bare word). Found by reading the card's code; now checked in the browser.
- **Before loading itself again for a newer build, an open copy checks that the page the server sends is a different build** from the one running, and waits a few seconds if it is not. On the live site one copy of five watched through two deployments had loaded twice (log, 2026-10-11).
- Under an ayah on a card built from a link the owner confirmed, the credit line says so instead of "not checked by a person".
- Tests: 226 unit tests; the browser tests cover the frame for multi-part entries on desktop and both phones.

## 0.7.0 — 2026-10-10

The Path is worked in steps, with thorough practice between each batch of new words. Built from `docs/path-audit-and-spec.md`.

- **Steps and stages.** A lesson is split into steps of up to five words (fewer where the words are easily confused). Each step has six short stages: Meet, Recall, Arabic from meaning, In the Qur'an, Mixed practice, Step check. Passing the check opens the next step; a lesson opens when every step of the one before is ready. "Ready" means able to go on today. Holding the words over days is still shown separately.
- **The Path is read from the answers.** No new table and no cloud change. It follows the answers to another device through sync, and survives a rebuild. Words introduced before steps existed stay as they are and lock nothing.
- **New exercises:** choose the Arabic, word bank, "tap every one" for entries that share a spelling or a meaning, matching, find the word in an ayah, Arabic gap-fill, a look-alike drill, and, optionally, writing the Arabic from letter tiles or the keyboard (letters are checked; vowel marks never are).
- **Earlier words are mixed in** to every stage from four pools: weak, due, recent and older.
- **Practice no longer stretches schedules.** At most one schedule-moving answer per card per study day; later answers that day are saved as practice. A later miss still counts, once. "Easy" on the day a word is introduced is saved as Good. Rebuilding applies the same rule to answers saved under it and replays older answers exactly as before.
- **One right answer.** Choices leave out any meaning the course lists for the target's spelling, and any word written like an entry that carries the target's meaning. Entries spelled the same are one card per session.
- **A missed card returns with other cards in front of it**, first in an easier form, then as it was, then once more to confirm. Near the end of a session review cards are borrowed to keep the distance.
- **Reviews follow how well a word is held:** typed recall first; then also met in an ayah or asked for from the meaning; at the milestone the ayah comes first and hints are no longer offered.
- **When a word will not stick:** another look and a re-check after a missed check; after three runs the step goes forward with the word carried; a word missed again and again is flagged for another approach and no longer holds a step back.
- **Checks across more than a step:** a lesson check on a later day (80% to pass; more than two waiting holds the next lesson), a larger part checkpoint drawn from every lesson, and a weekly mix.
- **A new step waits** for due reviews, for words not yet recalled on a later day (15 by default), after an absence, and for the daily new-word limit, which now applies on the Path. A lesson opened for class is never held.
- **Meaning-in-ayah questions on links nobody has confirmed are practice only** and no longer move a schedule.
- **A verse translation, behind reviewed links.** `npm run translation:fetch` fetches QuranEnc's `english_saheeh` (the text known as Saheeh International), pinned by version and SHA-256. It stays out of Git and out of hosted builds; a build carries it only with `QCM_BUNDLE_TRANSLATION=1`. Owner tools → Translation proposes links where the course meaning stands in the verse; the owner confirms, marks other words or rejects. Confirmed links give gap-fills in both directions, with the verse shown unchanged and credited.
- **Answers record more:** the exercise, the step and stage, whether it was practice, and how many cards had passed since the answer was on screen. All optional fields; the six task types are unchanged, so older copies, backups and the sync database read them as they are. Backups and sync now keep an answer whose kind of exercise a copy does not know.
- **Honest summary and points:** an answer given right after reading a word is reported apart from recall and earns the repeat rate.
- Settings: typed or self-graded recall, how Arabic is supplied, practice per step, and how many words may wait for a later-day recall.
- Progress: first recall on a later day (words learned in steps beside words introduced earlier), and first-try accuracy per exercise.
- The Tanzil credit now shows on every session card that shows an ayah.
- **Placement check for words introduced before steps.** Each lesson that has such words offers one: every word once, typed, no hints, results at the end. The ones recalled are confirmed in one go and none is taught again; only the ones missed get another look and a re-check. It is offered on the lesson, the Path and Today, and nothing ever waits on it.
- **One module compares Arabic** for the app and for the script that links the course to the Qur'an text (`src/lib/arabic-forms.mjs`). A written answer is now held to the same writing conventions as the links, so the standard spelling of a word the text writes in its own way is accepted. `course/ayah-links.json` is unchanged, byte for byte.
- **A link may be marked as a different wording.** Where the words marked in the translation are not ones the course lists for the word, the reviewer says which it is: the same meaning in other words (used like any confirmed link), or a different wording. The second kind is never asked or scored. It is shown as a "notice the wording" card at the end of the In the Qur'an stage, at most two a stage, saved as a card that was shown.
- **The step check passes on two things**, as the plan set out: every word of the step typed correctly, and the check as a whole at the pass mark (80%; Settings → Pass mark for checks). Under the mark, the step's words missed from the meaning are missed words too, and the re-check asks them from the meaning. Within it, one such slip is let go.
- **A word missed twice in a stage no longer holds it.** The stage is done, and the next stage opens with that word, asked the way it was missed and credited to the stage it is still owed in.
- **In the Qur'an stage:** the gap-fill is in a different ayah from the one the word was just found in, and names the missing word by its course meaning (with only one ayah, it is the ayah just read). Shorter ayahs come first, and the longer of a word's short ayahs once it has been recalled on a later day. Where the links show a particle joined onto the word, the card names it afterwards.
- **Choices get harder after a first success:** the word bank, and any choice for a word already recalled on a later day, puts words written nearly like the target first, and a choice of meaning for such a word has six options, not four. The gap-fill grows from four to six the same way.
- **Two cards about one word stand at least four cards apart** in stages 3 to 5.
- **Entries listed in parts are built from tiles in the word bank:** a phrase from its words in order, a word with a second form in brackets from the two forms, with a couple of tiles that do not belong. (The course has 3 plain phrases and 38 word-plus-bracketed-form entries of this kind; entries written with alternatives, arrows or gaps are still chosen whole.)
- **Feedback says more:** a wrong choice names the word that was picked and what it means; a card for a meaning that other entries share lists them; a look-alike card sets the choices side by side; matching lists the pairs that took a wrong try.
- **Reviews, by how well a word is held, now follow the plan in full:** a word that needs a refresh is shown again, chosen, then recalled last; a strengthening word is also found in an ayah or filled into a gap in turn; at the milestone, where a link is confirmed, the recall itself is asked in the ayah and the bare prompt comes back only after a miss. Hints are one tap further away ("I am stuck") once a word has been recalled on a later day.
- **"Easy" is not offered** on the day a word is introduced or right after its answer was shown, instead of being offered and saved as Good.
- **After a check under 60%**, and for any word missed from its meaning, the look at what was missed also asks for the Arabic from the meaning.
- **With writing Arabic switched on**, the English-to-Arabic gap-fill is written or built from letters instead of chosen, and is saved as production. The word as listed is accepted as well as the form in the ayah.
- **Steps show Holding** (four in five of their words recalled on a later day) and how many words need a refresh, apart from Ready. An open stage shows how far it is, and a stage finished today says so.
- **Progress → "Is the practice working?"**: recall a week on, misses at later-day reviews, time spent per word before its first later-day recall and before its milestone, each for words learned in steps beside words introduced earlier; step checks passed at the first sitting; words carried and flagged; step checks beside lesson checks. "By exercise" also counts answers corrected by hand.
- **Proposals are made by script.** `npm run translation:align` writes the proposed links for the whole course to `work/translation-candidates.json` (positions only, ignored by Git) with the same code the review screen runs. A build that carries the translation carries the proposals too, and the review screen uses them.
- **A newer version of the translation** keeps each confirmed link whose verse reads as it did, and sends back to review only those whose verse changed. The version replaced is kept beside the new one, untracked, for that comparison.
- **`npm run translation:compare`** counts how the fetched text differs from Tanzil's 2011 copy of Saheeh International, ayah by ayah, and records the counts with the source record. No text is stored. Result: the same words in 82% of ayahs, and in 90% once bracketed additions are set aside.
- The translation is credited on the sources line (Words in ayahs, Settings) as well as on every card that shows it.
- Fixed: the area that shows a word being built from tiles had a label and no role, which screen readers may not announce (in the letter tiles since the first cut of 0.7.0). A footnote mark in a verse was a 29 by 24 pixel tap target; it is now 44 by 44 with the line unchanged. Both were found by browser tests added in this round.
- Tests: 222 unit tests (was 150), two of which need the translation on the machine and are skipped without it; browser specs rewritten for the new flow, 77 tests in three configurations (was 53), three of which run only against a build that carries the translation.

## 0.6.1 — 2026-10-10

- Fixed, on the hosted site only: with the connection dropped, no tab and no session would open from a copy that was already open. Vercel builds with a deployment id, which stops the router fetching screens ahead of time when the export is served as plain files. `scripts/build-app.mjs` now builds without it, and fails the build if the export carries no build id. Found by `npm run e2e:hosted` right after 0.6.0 was published; local builds were never affected.
- `vercel.json`: the entry that kept Vercel from building the `load-from-server` branch is removed.

## 0.6.0 — 2026-10-10

By the owner's decision: every opening loads from the server.

- **No offline shell.** Nothing of the app is kept in the browser; the service worker that served it is gone. The app needs a connection to open.
- **A copy that stays open stays current.** Each build has a name (`out/version.json`). When the app comes to the front it asks which build is published and loads itself again, once, if it is not the one running. It waits while a session is on screen, a sync is under way, a dialog is open or something typed is unsaved. The "An app update is ready / Update now" notice is gone.
- A browser that still holds the shell of 0.4.0 to 0.5.0 drops it (`scripts/sw-retire.js`). The course, answers and library are in IndexedDB and are not touched.
- The session screen is fetched ahead of time, so a copy that is already open can still start studying if the connection drops.
- `scripts/build-app.mjs` replaces `scripts/build-sw.mjs`; `scripts/scan-hosted.mjs` reads the file list from `build-info.json` and fails if the host still serves a caching service worker; new `scripts/check-updates.mjs`.
- Browser tests: `offline.spec` is replaced by `updates.spec`.

## 0.5.0 — 2026-10-10

- The whole Qur'an is linked to the course: 50,608 of 77,433 words are forms of course entries, across 6,081 ayahs. Tanzil's Uthmani text ships with the app, unchanged and credited.
- Words in ayahs, each word's page and words-in-ayahs practice now use those links.
- New: `scripts/link-ayahs.mjs`, `course/link-rules.json`, `course/ayah-links.json`, `docs/ayah-links.md`.
- Course 2026.10.10-1: eleven of the pack's own example links, shown by the grammar file to mark a different word, are held back for review.
- 150 unit tests.

## 0.4.0 — 2026-10-10

- Sync between devices with a one-time sync code and no account (Settings → Sync). Live on the hosted app and this Mac; off on each device until turned on there.
- New migration `20261010130000_sync_code.sql` replacing the unused account-based tables. Applied to "Personal Projects".
- Local database schema 3: adds the list of events confirmed by the sync database.
- Plans that start on the same date are now chosen the same way on every device.
- In-app privacy text now says what sync sends.
- 133 unit tests; browser tests add three two-device sync tests in Chromium and WebKit.

## 0.3.0 — 2026-10-10

- The course is fixed into the app. `course/pack.json` is committed and built into every copy, including the hosted one; nothing is imported on any device.
- `npm run deploy` checks that the hosted course is identical to the tracked file.
- The scanners now treat the course files as the only allowed place for course text.

## 0.2.1 — 2026-10-10

- Published at https://quran-class-mastery.vercel.app as a static build without the course text.
- Cloud schema `quran_mastery` applied to the Supabase project "Personal Projects". The app does not use it yet.
- The schema is now tested on every run against an in-process Postgres (16 tests). Its allowlist function no longer runs with its owner's rights.
- New scripts: `npm run deploy`, `npm run scan:hosted`, `npm run e2e:hosted`.
- Browser tests: a wait that did not actually wait for the offline shell is fixed; it only showed against a real network.

## 0.2.0 — 2026-10-10

- Flashcards are two-sided cards that turn over and back.
- New "Words in ayahs" screen that opens ayahs and lights up words as they are learned.
- The audited course is built into local builds and installs itself; no pack import. Reference PDFs under 60 MB are added to the Library automatically on this Mac.
- `npm run build:public` builds without the course. The repository still contains no course text.
- 104 unit tests, 57 passing browser tests (1 skipped in WebKit).

## 0.1.0 — 2026-10-10 — First local release

- Built the local platform: setup, staged course import, daily sessions, practice modes, exam mode, course path, words, progress, weekly report, study plan, library, settings, backup and restore, owner tools.
- Scheduler: FSRS-6 through ts-fsrs 5.4.2, per word and skill; mastery judged from recorded evidence.
- Storage: versioned IndexedDB with a tested upgrade; every answer saved atomically and idempotently.
- Offline app shell with a learner-controlled update; local launcher and `start.sh` on port 3036.
- Content audit of the private pack with per-record evidence; derived pack kept outside Git.
- 100 unit tests and 53 passing browser tests (1 skipped in WebKit); private-content scans on the build and the repository.
- Prepared but not applied: hosting config, cloud schema, Forge Portal entries.
- Not included: deployment, physical-iPhone validation, cloud sync, audio.

## 0.0.1 — 2026-10-09 — Build handoff

- Created an isolated Quran Class Mastery project at the requested apps location.
- Copied original study PDFs, content pack, and private reference implementation.
- Specified the adaptive learning engine, daily motivation, study planning, navigation, admin, search, storage and release gates.
- Prepared a real Claude Code /goal prompt and local-first overnight workflow.
- No new app functionality, deployment, physical-device validation, or live cloud integration is claimed.
