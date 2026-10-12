# Control audit

Every interactive control in release 0.1.0, what it does, and whether a browser test presses it. "Test" names the spec in `tests/e2e`; "manual" means it was exercised in a scripted walkthrough or by code review only. Disabled controls are listed with the reason shown to the user. There are no decorative buttons.

## Shell (every screen)

| Control | Outcome | Test |
|---|---|---|
| App name | Goes to Today | manual |
| Tabs: Today, Path, Practice, Words, Progress | Navigate | offline, layout |
| Search button, ⌘K / Ctrl+K | Opens the search dialog; disabled content during an exam with the reason | features (global search) |
| More (mobile) | Opens a sheet with Study plan, Library, Weekly report, Settings, Owner tools | layout (keyboard) |
| Rail links (desktop) | Same five destinations | features (direct routes) |
| Skip to content | Moves focus to the main region | layout |

## Setup

| Control | Outcome | Test |
|---|---|---|
| Reading comfort, practice toggles, minutes, timezone | Saved to profile, settings and plan on continue | core; unit |
| Choose a course pack file / Use the pack found on this Mac | Stages a preview; changes nothing yet | core, real-pack |
| Install this course / Cancel | Activates atomically / discards the preview | core |
| Save and continue / Skip and use the defaults | Saves choices / saves defaults; both go to Today | core |

## Today

| Control | Outcome | Test |
|---|---|---|
| Start today's session / Start another session | Builds and opens a session | core |
| Resume session / End it (with confirmation) | Opens the open session / closes it keeping answers | manual; unit (endSession) |
| Length today 5–30 | Re-plans this one session; plan unchanged | features (multiple choice…) |
| Change plan, Open this lesson, Review the plan, Back up now | Navigate | manual |
| Practise early anyway / Open the Path | Extra session labelled as early / navigate | manual |
| Dismiss (milestone) | Marks milestones seen | manual |

## Session

| Control | Outcome | Test |
|---|---|---|
| I have read it | Records the word as viewed (no schedule) | core |
| Give me a hint / Another hint | Shows a hint; the answer becomes assisted | core |
| Flashcard (tap, Space or Enter) | Turns the card over and back; saves nothing | core (flashcard…) |
| Show answer / I don't know (ayah and typed cards) | Reveals; the second records "shown the answer" | features (context) |
| Missed it, Hard, Good, Easy | One saved answer and schedule step | core |
| Still missed it / Got it with the hint | Both saved as assisted or missed, rated Again | core |
| Check, Continue, My answer meant the same, Always accept… | Typed checking, save, manual correction, personal accepted answer | features (practice) |
| Multiple-choice options, Continue | Records recognition only | features (multiple choice…) |
| Save answer and go on / Leave blank (exam) | Stores the raw answer, no feedback | features (practice) |
| Count it as correct (exam results) / Save results | Correction, then one event per answered item | features (practice) |
| Pause / Resume | Hides the card and stops the clock | features (multiple choice…) |
| Leave → Keep going, End it now or Finish and see results, Leave and resume later | As labelled | features (practice) |
| Continue in this tab | Takes over the session from another tab | features (two tabs) |
| Try saving again / Download a backup now | Retries the same command / exports a backup | features (failed save) |
| Why this card? | Shows the reason, stage and schedule | manual |
| Summary links | Navigate | core |

## Words in ayahs

| Control | Outcome | Test |
|---|---|---|
| Highlighted word in an ayah | Shows that word's meaning, linked to its page; tap again to hide | features (words in ayahs grow…) |
| Practise words in these ayahs | Context practice on learned words only | features (words in ayahs grow…) |
| Show more | Lists further open ayahs | manual |
| Read your ayahs / See how it works (on Practice) | Navigate | manual |

## Path, Lesson, Practice

| Control | Outcome | Test |
|---|---|---|
| Lesson rows, reference row | Open the lesson / the Library at the page | features (path), real-pack |
| Take the checkpoint | Starts a part exam; unavailable under 10 introduced words, with the count shown | manual |
| Open it now for class | Records a jump; grants nothing | features (path) |
| Learn the next N words, Review N due, Extra practice | Start the matching session | features (path) |
| Typed quiz, Multiple choice, Lesson exam | Start quizzes on introduced words | manual |
| Practice form: how, on what, how many, include new, exam mode, Start | Builds that practice; Start is disabled when nothing qualifies, with the reason | features (practice, context) |
| Repair N weak words | Starts repair; disabled at zero with the rule stated | features (multiple choice…) |
| Take the class preparation exam | Exam over the assignment | manual |

## Words and Word

| Control | Outcome | Test |
|---|---|---|
| Search, Filters, seven filters, Favourites only, Sort, Clear all, Show more | Filter, sort, reset and page the list; state is remembered | features (words) |
| Sort: Frequency | Disabled: the pack has no frequency data | features (words) |
| Add favourite / Favourite | Toggles | features (global search) |
| Save notes, Add / remove accepted answer | Persist personal annotations | features (global search); manual |
| Source link, look-alike links, Review it in Owner tools | Navigate | real-pack; manual |

## Progress, Report, Plan

| Control | Outcome | Test |
|---|---|---|
| Weekly report, month arrows, weak-word links, Repair these, Prepare for class | Navigate, change month, start repair | manual |
| This week / Last week, Print, three CSV exports, Full backup | Switch week, print, download, navigate | features (weekly report) |
| Minutes, days, scope, new-word limit, class date, assignment, preferred time | Edit the draft with a live preview | features (study plan) |
| Download calendar reminder | Downloads an `.ics`; disabled until a time is set, with the reason | manual |
| Save plan / Discard changes | New plan version / reset the form; Save is disabled when invalid, with the reasons listed | features (study plan) |

## Library, Settings, Owner tools

| Control | Outcome | Test |
|---|---|---|
| Choose PDF files, Add (found on this Mac) | Store the file or explain why not | core, features (library), real-pack |
| Open, Go, Open in a new tab, Save a copy, Close | View at a page, fallbacks, close | features (library), real-pack |
| Course source select, Remove (with confirmation) | Link to a source / delete from this browser | features (library) |
| Display, study and scheduling settings | Saved at once with visible effect | features (settings) |
| Play word audio | Disabled: the course has no audio | features (settings) |
| Download backup, Choose a backup file, Replace or Merge, Restore this (snapshot) | Export, dry run, apply, undo | features (backup); unit |
| Rebuild from attempt history | Recomputes schedules and day totals | unit |
| Reset this device → Erase and reset | Disabled until RESET is typed; snapshots first | features (backup) |
| Owner tools sections, queue selector, filter | Navigate and filter | features (owner tools), real-pack |
| Checked against source, Hold back, Reject, Save correction | Disabled until a note or reason is given; each writes evidence and history | features (owner tools) |
| The link is right / Not this entry | Decision on an ayah link | manual |
| Check again, Ask the browser to keep this data, Download diagnostics, Clear (error log) | As labelled | features (owner tools); manual |

Controls marked "manual" have no dedicated browser assertion. Their handlers call the same tested services as their neighbours, but that is weaker evidence than a test.

## Added with 0.7.0

| Where | Control | Outcome |
|---|---|---|
| Today, Path, lesson, end of a session | The button for the next stage ("Meet 4 new words", "Recall", "Take the step check", "Take another look at N words", "Re-check N words") | Starts that stage of that step as a session. When a new step is held, the button is replaced by the reason |
| Lesson → Steps | "Start · N min" beside each open stage | Starts that stage. Stages not yet open show "Not yet" and have no button |
| Lesson → Lesson check | "Take the lesson check" | Starts the check across the lesson. Shown only once every step is ready and a day has passed; otherwise the page says when it opens |
| Path → part checkpoint | "Take the checkpoint" | Starts a 25-question exam drawn from every lesson of the part |
| Practice → Weekly mix | "Start the weekly mix" | Starts 20 mixed cards. Disabled, with the reason, until 20 words have been started |
| Session: choose the Arabic, word bank, gap-fill | Each choice | Locks the card, marks the right one, shows the word and its source; "Continue" saves the answer |
| Session: "tap every one" | Each choice toggles; "Check" | Marks every right one, picked or missed; "Continue" saves one answer for each entry asked about |
| Session: matching | A word, then a meaning (or the other way round) | A pair locks; a wrong try flashes and is remembered. "Continue" appears when all are matched and saves one answer per pair |
| Session: find the word | Any word of the ayah | Locks the card and marks the right word; "Continue" saves |
| Session: write the Arabic | Letter tiles, "Undo", "Clear", "Check"; or the text box and "Check" | Compares letters only. One letter out offers "Try once more" and is not a miss |
| Session: typed, several meanings | One box per meaning, "Check", "My answers meant the same" | Each answer may satisfy one entry in any order; saves one answer per entry |
| Session: verse of the translation | A footnote number | Opens or closes that footnote under the verse |
| Owner tools → Translation | "Confirm", "Mark other words" / "Mark the words", "Reject", "Undo", occurrence numbers, word buttons, "Confirm these words", "Cancel" | Saves, changes or clears the decision for that link on this device |
| Owner tools → Translation | "Download decisions" | Downloads the decisions as a file. Disabled when there are none |
| Owner tools → Translation, after marking words the course does not list | "Same meaning, other words", "A different wording here" | Saves the link with that judgement. The first is used in exercises; the second is only ever shown as a note |
| Lesson → Steps → Introduced earlier; end of a placement session | "Take the placement check · N words", "Take another look at N words", "Re-check N words" | Starts the check (typed, no hints, results at the end), the look at what it missed, or the re-check of those words. Absent once every word is confirmed |
| End of a placement session | "Back to the lesson", "Back to Today" | Go there |
| Today → Worth doing soon; Path | "Placement check: <lesson>" link; "Placement check offered" mark | The link opens the lesson. The mark is a label, not a control |
| Session: notice the wording | "Continue"; a footnote number | Saves the card as shown, with nothing scored; the footnote opens under the verse |
| Session: word bank, an entry listed in parts | Each tile, "Undo", "Clear", "Check", "Continue" | Builds the entry from its parts in order; "Check" marks it right or wrong and shows the entry; "Continue" saves the answer |
| Session: typed or self-graded card for a word already recalled on a later day | "I am stuck" | Shows the hint button. Absent for a word still being learned (the hint is one tap away) and for a word at its milestone (no hints) |
| Session: self-graded card | "Missed it", "Hard", "Good", and "Easy" from the day after a word is introduced | "Easy" is not drawn on the introduction day or right after the answer was shown |
| Session: English to Arabic, written | Letter tiles or the text box, "Undo", "Clear", "Check", "Try once more", "I don't know, show me", "Continue" | As "write the Arabic", against the word as it stands in the ayah; the word as listed is accepted too |
| Owner tools → Translation, a proposal where the course meaning is not in the verse but a word of the word-by-word gloss is | "Same meaning, other words", "A different wording here", "Mark other words", "Reject"; numbered buttons when the gloss's words stand in more than one place | Saves the decision for the place marked, with that judgement; or opens word marking; or rejects |
| Lesson → Steps, the day after a check under 60% | "Start" on Meet, Recall and Arabic from meaning, each marked "Open again after the check" | Starts that stage for the missed words only. The re-check is locked until all three are done |
| Settings → Study | "Pass mark for checks" (70%, 80%, 90%) | Saved at once; applies the next time a check is read |
| Settings → Study | "How you give a meaning", "How you give the Arabic", "Practice in each Path step", "Words waiting for a later-day recall" | Saved at once; apply to the next session built |

## Added on the branch `learning-upgrades` (2026-10-11)

| Where | Control | Outcome | Test |
|---|---|---|---|
| Any exercise | "Check", a choice, a tile, a pair, "Give me a hint", "I don't know, show me", turning a flashcard | First saves what is about to be shown, then shows it. While that save is under way nothing else on the card responds | `evidence.spec.ts`, every test |
| Session, when that save fails | Notice "Not saved, so not checked yet", "Download a backup now" | Nothing is checked or shown; the card is as it was and can be tried again | `evidence.spec.ts` "if the first answer cannot be saved…" |
| Session, a word to read that could not be recorded as shown | "Try again" | Records it as shown, then draws it | Not pressed by a test: the failure is the same storage failure as above |
| Session → Leave | "End it now", with a card that has shown its answer or a hint | Saves that card as it stood, then ends the session. The dialog says which of three things that is | `evidence.spec.ts` "an answer seen in one session…", "a choice that was made…" |
| Today → "End it"; any "End it and start this one" | The same | The same; both dialogs say so | Unit: `evidence.test.ts` "starting another session over an open one…" |
| Progress | Eight folded sections, each a heading that opens and closes | Shows or hides that section. Tap, Enter or Space | `reports.spec.ts`, `layout.spec.ts` (keyboard, twice the text size, accessibility with all open) |
| Progress → Where you stand | "Go to today's session" / "Go to Today" | Opens Today | Visible in `reports.spec.ts`; not pressed |
| Words in ayahs | "Light up": Words started / Recalled after a gap | Changes which words are highlighted and every count on the screen | `reports.spec.ts`, built-in course |
| Words in ayahs | "How far the course's words reach" | Opens the whole-course count with its denominator | `reports.spec.ts`, built-in course |
| Words in ayahs, second view with nothing lit | "Show words started" | Returns to the first view | Visible in `reports.spec.ts`; not pressed |
| Words | Stage filter, new value "Met" | Lists words shown as new and not yet asked from memory | `reports.spec.ts` "four words met…" |
| Weekly report | Each table | Scrolls sideways inside its own frame when wider than the screen; focusable | `layout.spec.ts` "at twice the text size…" |
