# Requirements

## Summary

One learner, one private course, one durable progress record. Help the owner retain class vocabulary efficiently and remain consistent. Outcome: accurate no-hint recall after delays, recognition in verified contexts, and useful class preparation. Professional quality means dependable saves, clear states, recovery, accessibility, restrained design and tested flows; it does not mean unnecessary enterprise infrastructure.

## User stories

- As the learner, I choose a daily time budget so practice fits my life.
- As the learner, I follow my class/course path while older words stay in review.
- As the learner, I practice recall and understand specific errors so I retain words.
- As the learner, I see consistency and retention separately so motivation is honest.
- As the owner, I import/inspect/correct sourced content and recover my data.

## Scope and acceptance

| ID | Priority | Requirement and observable acceptance |
|---|---|---|
| FR01 | P0 | Onboarding chooses reading comfort, primary skills, daily minutes and timezone; skip uses documented defaults; editable later. |
| FR02 | P0 | Today builds a bounded session from due reviews, weak words, class targets and new words; handles 0 due, no content, backlog and early exit. |
| FR03 | P0 | Course path follows source units; short lessons, cumulative checkpoints, completion/retention separate; optional class jump never fabricates prerequisite mastery. |
| FR04 | P0 | Real locally imported course; available and quarantined counts visible; no synthetic data presented as owner progress. |
| FR05 | P0 | Flashcards hide answer until attempt; record Again/Hard/Good/Easy faithfully; hints prevent unassisted success. |
| FR06 | P0 | Quizzes include introductory recognition, free recall/self-grade and context; exam mode delays feedback and does not show hints. |
| FR07 | P0 | One spaced scheduler with per-skill state; retries cannot duplicate events, streak credit, XP or schedule changes. |
| FR08 | P0 | Resume sessions and save after each answer; reload/offline/tab-close preserve completed work. |
| FR09 | P0 | Study plans support 5/10/15/20/30/custom minutes, days/week, course targets and optional class date; replan without erasing history. |
| FR10 | P0 | Daily tracker, current/best streak, calendar, weekly consistency; count active learning only; midnight/timezone and retroactive edits covered. |
| FR11 | P0 | Words support Arabic/English global and local search, meaningful filters, sorting, clear-all, counts and no-results recovery. |
| FR12 | P0 | Progress separates introduced, delayed-tested, stable and overdue; direction/context metrics; small samples labeled; concrete weak-item next steps. |
| FR13 | P0 | Local repositories, atomic writes, schema migrations, backup/export/validated restore, destructive reset confirmation and rollback. |
| FR14 | P0 | Responsive PWA shell, manifest/install help, service-worker update handling, cached local content and offline status. *Amended by the owner on 2026-10-10: no offline shell and no cached app; every opening loads from the server and an open copy updates itself. Manifest, install help and the offline notice remain.* |
| FR15 | P1 | Library locally imports PDFs, opens source-page references, tracks originals, handles corrupt/large files without data loss. |
| FR16 | P1 | Settings: theme/system, Arabic size, transliteration, diacritics display policy, audio preference, goals, timezone, reminder preference, scheduling options, data controls. |
| FR17 | P1 | Owner admin: import preview, provenance, validation/quarantine, content-version edits, verification evidence, diagnostics, storage/health and redacted error log. |
| FR18 | P1 | Notes/favorites, weak-word repair/comparison and class preparation with assignment ranges; cards remain linked to canonical concepts. |
| FR19 | P1 | Lightweight XP and milestones reward honest learning, cap immediate-repeat rewards, no hearts or punishment that limits studying. |
| FR20 | P1 | Weekly report printable and exportable; CSV protects formula injection; full versioned JSON backup includes library optionally. |
| FR21 | P1 | GitHub safe checkpoints, start.sh, deployment plan and Forge snippets; no live cloud setup required. |

P0 and P1 form the first local release, ordered to protect the learning core. P2: automatic speech grading, widgets, advanced audio packs, cloud activation and push delivery. Out of scope: social network, leaderboards, payments, multi-tenant roles, AI-generated Quran/tafsir, broad LMS, unrelated CRM.

## Non-functional acceptance

- No key/env/account required in local mode; no automatic remote data access.
- 360px–desktop readable layouts; 44px touch targets, visible focus, semantic labels, adequate contrast, reduced motion, right-to-left Arabic.
- On production desktop testing, 1,000-word synthetic corpus search/filter response should feel immediate; record measurements and hardware rather than invent universal guarantees.
- Unexpected interruption loses at most the unfinished answer; completed transactions survive.
- Every visible action has a defined outcome; disabled integration controls explain prerequisites and point to setup, without pretending to work.
- Build clean; meaningful scheduler/storage/streak tests and browser flows pass. Evidence clearly distinguishes emulation, secure desktop offline tests, physical iPhone and hosted owner acceptance.

## Added 2026-10-10: the Path (from [path-audit-and-spec.md](path-audit-and-spec.md))

| ID | Priority | Requirement and observable acceptance |
|---|---|---|
| FR22 | P0 | A lesson is worked in steps of a few words. The next step cannot be started until the step's check is passed (every word typed correctly, and the check as a whole at the pass mark), except in a lesson opened for class. Ready and holding are shown separately, for a step as for a lesson. |
| FR23 | P0 | Each step asks for every word in at least five ways before its check: recognition, unaided recall, Arabic from the meaning, in an ayah, and mixed with earlier words. |
| FR24 | P0 | Practice cannot inflate a schedule: any number of answers in a day leaves the schedule where the first put it, apart from one later miss. |
| FR25 | P0 | No question offers two acceptable answers; entries spelled the same are never asked as separate identical prompts. |
| FR26 | P0 | The Path is the same on a second device that has only the answers. Words introduced before steps existed are never locked or taught again. Each lesson that has some offers one placement check, which confirms the ones still held; only the ones it misses are shown again. |
| FR27 | P1 | A missed card returns after at least three other cards; a word missed twice in a stage is carried into the next; a word missed in a check gets another look and a re-check; a step never blocks for ever. Two cards about one word stand at least four apart in a stage. |
| FR28 | P1 | A verse translation is shown unchanged and credited, and used only through links a person confirmed. Without it nothing is presented as a translation of an ayah. A link where the translation words the word differently from the course is shown as a note and never asked or scored. Proposals for review are made by script. |
| FR29 | P1 | Lesson check, part checkpoint and weekly mix look across steps; reviews change form with how well a word is held, and support fades (harder choices, longer ayahs, hints further off, then none). Progress shows whether the practice is working: recall a week on, lapses, time per word, and what the checks say. |
| FR30 | P1 | The owner's own files, for personal use: the English verse translation and the course's reference PDFs are on every device that has the sync code, without being added by hand, and on no other. They are in neither Git nor the hosted app. Each is checked against its checksum before it is kept. Source-page links from words and lessons open the workbook at the page. Owner tools → Translation says what brings the translation when it is not there. |
| FR31 | P1 | Decisions about translation links made on one device are there on the others: the newest decision for a link stands everywhere, and a decision taken back is taken back everywhere. Only confirmed links are ever used in an exercise. |
| FR32 | P1 | The owner's profile (owner, 2026-10-11). A passphrase the owner chooses opens it on any device, from that device's first screen or from Settings; there is no account or email, and the passphrase is stored nowhere as typed. What a device already had is added to the profile, never replaced. A device that came in with the earlier sync code still works and can set the passphrase. Changing the passphrase stops the old one at once. |
| FR33 | P1 | Everything that is the owner's own travels with the profile or is named as staying on the device: answers, plans, link decisions, settings, set-up choices, lesson unlocks, notes and favourites, milestones. For one of them the newest version stands. Defaults nobody chose never replace what the profile holds. A device with the profile open is not asked to make a backup. |
| FR32 | P1 | The word-by-word gloss stays evidence on the Mac. Its words are carried to no other device and no published build; proposals elsewhere keep only the places it points at. |
