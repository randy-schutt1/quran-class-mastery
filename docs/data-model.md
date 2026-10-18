# Data model

All durable IDs stable UUIDs or imported stable IDs. Schema/version fields required. Dates ISO UTC plus event-local studyDate/timezone. No mixed sample/real datasets.

| Entity | Main fields | Relationship/purpose |
|---|---|---|
| Profile | id, locale, timezone, readingComfort, enabledSkills, createdAt | One local learner; optional cloud owner mapping later |
| StudyPlan | id, profileId, version, dailyMinutes, weekdays, scope, classDate?, assignmentIds, effectiveAt | Historical plans retained |
| ContentPack | id, version, title, sourceHashes, schemaVersion, activatedAt | Course ownership/version |
| Source | id, title, fileHash, localLibraryId?, rightsNote | References exact materials |
| Lesson | id, packVersion, partId, order, title, prerequisites, vocabularyIds | Path structure; missing data explicit |
| Vocabulary | id, packVersion, arabicDisplay, meanings[], category, root?, forms?, frequency?, sourceRefs[], status | Concept/form mapping; unknown values stay null |
| QuranExample | id, exactText, surah, ayah, attributedTranslation, targetSegments, evidence, status | Context only after check |
| LearningCard | id, vocabularyId, skill, promptVariant, contentVersion | Per-skill scheduling; avoid redundant card explosion |
| ReviewEvent | id, commandId, profileId, cardId, sessionId, contentVersion, happenedAt, studyDate, timezone, outcome, hintCount, rating, activeMs, confidence? | Immutable actual attempt |
| Schedule | cardId, profileId, algorithm/version, dueAt, memoryState, lapseCount, lastEventId, revision | Rebuildable scheduler projection |
| Session | id, planVersion, queueIds, position, completedEventIds, startedAt, status, activeSegments, revision | Safe resumable session |
| DailySummary | profileId, studyDate, timezone, activeMs, qualifyingAttempts, goalSnapshot, achieved | Derived from event/segment history |
| Note/Favorite | id, profileId, vocabularyId, text/value, updatedAt | Personal annotations |
| LibraryFile | id, name, mime, bytes, hash, blob, sourceId | Local reference PDF |
| AuditEvent | id, action, entityId, timestamp, result | Import/edit/export/reset errors without private payload |
| Settings | profileId, theme, arabicSize, transliteration, reminderPreference, retentionTarget, idlePolicy | Versioned validated settings |
| Outbox (later) | commandId, ownerId, payloadRef, state, attempts, nextAttemptAt | Optional account-bound cloud sync |

Storage: one versioned IndexedDB named quran-class-mastery, with explicit table/store indexes for dueAt, lesson/category, session status and study dates. localStorage may hold minimal theme preference only; not authoritative learning history. Write migrations, test fixture upgrades, retain a restore/export path before destructive migration.

Backup envelope: format/schemaVersion, appVersion, createdAt, source/pack manifest, profile/plans/settings/events/schedules/sessions/notes, checksums and optional library payload. Validate dry run before replace/merge; IDs unique, dangling references and unsupported versions reported. Preserve current dataset until transaction commits. Demo events never merge into real profile.

Future Supabase model: dedicated quran_mastery schema or equivalently isolated project namespace; owner_id references authenticated owner on each personal table, explicit grants/RLS per operation, FK/indexes and migration version. Source content is not uploaded automatically. Use immutable events and stable command IDs for dedupe. Add column constraints; do not use arbitrary unvalidated JSON as the whole domain.

## As built — 0.1.0 (2026-10-10)

Database `quran-class-mastery`, schema version 2 (`src/storage/db.ts`). Types are in `src/domain/types.ts`.

| Store | Key and indexes | Notes |
|---|---|---|
| `meta` | `key` | created date, last backup, active pack |
| `profile`, `settings` | `id` (`local`) | one learner |
| `plans` | `id`; `version`, `effectiveDate` | every version kept |
| `packs`, `lessons`, `vocab`, `examples` | ids | installed course; `vocab.rev` is the content revision; removed records are marked `retired`, not deleted |
| `contentHistory` | auto; `[entityType+entityId]` | previous text and status for every edit, decision and re-import |
| `schedules` | `cardId` (`vocabId|skill`); `due`, `[skill+due]` | FSRS state plus evidence counters (`stats`) |
| `events` | `id`; unique `commandId`; `cardId`, `sessionId`, `studyDate`, `happenedAt`, `[cardId+happenedAt]` | immutable attempts |
| `sessions` | `id`; `status`, `startedAt` | queue, position, owner tab, revision; exam answers before grading |
| `days` | `studyDate` | goal snapshot, active time, attempts, `goalMetAt` (never revoked) |
| `annotations` | `vocabId` | favourite, note, reminder, transliteration, accepted answers |
| `milestones` | `id` | fixed ids, recorded once |
| `libraryFiles`, `libraryBlobs` | `id`; `sha256` | file record and bytes (Blob, or ArrayBuffer where the browser refuses Blobs) |
| `audit`, `errors` | auto | bounded to 300 rows, no course text |
| `syncedEvents` | `id` | since schema v3: ids of review events the sync database has confirmed. Ids only; rebuilt by syncing from the start |
| `snapshots` | auto | up to 3 progress snapshots taken before restore or reset |

Skills: `recall` (Arabic to meaning), `produce` (meaning to Arabic), `context` (word in an ayah). Card id = `vocabId|skill`.

Backup envelope (`services/backup.ts`): `format: qcm-backup`, `schemaVersion: 1`, app and database versions, what is included, the pack id and version, a SHA-256 of the data, then the data. `localStorage` holds only the theme name; `sessionStorage` holds a tab id.

The Supabase model in `supabase/` mirrors `events`, `plans` and `days` only, and is unapplied.

## Sync database — 0.4.0 (2026-10-10)

Local schema version 3 adds `syncedEvents` and these `meta` keys: `sync.code`, `sync.cursor` (last arrival number read), `sync.lastOkAt`, `sync.lastError`, `sync.linkedAt`, `sync.rebuildNeeded`.

In the database (schema `quran_mastery`, `supabase/migrations/`):

| Table | Key | Holds |
|---|---|---|
| `owner_key` | `slot` (always 1) | SHA-256 of the one sync code |
| `review_events` | `id`; unique `command_id`; `seq` in arrival order | the app's event record as JSON, typed answer removed |
| `plans` | `id` | the app's plan version as JSON |

Functions the app calls: `claim`, `push_events`, `pull_events`, `push_plans`, `pull_plans`, `summary`.

## The Path — 0.7.0 (2026-10-10)

No new table and no database version change (still 3). No change in the sync database.

**Answers (`events`) gained optional fields.** Older answers lack them and are read as before.

| Field | Meaning |
|---|---|
| `format` | The exercise shown (`domain/formats.ts`). `taskType` stays one of the six kinds; several formats share one |
| `unitId`, `stage` | The Path step (`lessonId#n`) and stage the answer belongs to. Checks across steps use `lessonId#check`, `partId#check`, `weekly#mix`. Words introduced before steps use `lessonId#earlier`, with the stage `placement` for their check and `repair` for another look |
| `unitWords` | On the cards that introduce a step: the words of that step. This is what fixes a step's membership |
| `rules` | 2 = saved under "one schedule-moving answer per card per study day" |
| `practice` | A recall exercise that did not move the schedule because the day's answer had been used |
| `sinceExposure` | Cards answered since this word's answer was last on screen in the session |
| `runSize` | For a check: how many questions it had, so an unfinished sitting can be told from a finished one |
| `mappingId`, `spelling` | The translation link a two-language card used; how close written Arabic was |

**Session items** gained optional fields for the new exercises (`format`, `options`, `group`, `ask`, `stepDown`, `returnKind`, `practiceOnly`, `mappingId`, `missed`). Sessions stay on the device.

**Settings** gained `pathDepth`, `arabicInput`, `recallInput`, `maxUnconfirmed`, `checkPassPct` (80); missing keys are filled with defaults on launch.

**Formats added after the first cut of 0.7.0:** `notice` (above) and `cloze-en-ar-typed` (the English-to-Arabic gap written instead of chosen: task type `production`, scored). A recall asked in an ayah at the milestone is saved with task type `typed`, skill `recall` and `format: context-typed`, against the word's recall card. Session items also gained `cue` (a gap-fill that names the missing word) and `stepDown.bare` (a missed in-ayah card returns as the word on its own).

**`meta`** holds the owner's decisions about translation links under keys `mapping:<surah>:<ayah>:<word>:<entry>`. They are included in backups (`data.mappingReviews`) and, since 0.8.0, travel with sync: a decision taken back is kept as `{ id, status: 'cleared', reviewedAt }` so that the other devices take it back too (it is in no backup and no exercise), and `mappingSent:<id>` records the decision the cloud copy is known to hold. A decision may carry `glossMatch`: `synonym` (other words, the same meaning) or `divergent` (a different wording: shown as a note, never asked). It is left out when the course's own meaning stands in the marked words.

**A "notice the wording" card** is saved with `taskType: 'teach'` and `format: 'notice'`: a card that was shown, never an answer. It introduces nothing and earns no stage.

**Files**

| File | In Git | In a build |
|---|---|---|
| `quran/translation/en-saheeh.json` (the verse translation, unchanged) | No | Never in a published build. Every build names it by checksum (`translationPinned` in `course/manifest.json`); a device fetches the text from the owner's private storage with the sync code. With `QCM_BUNDLE_TRANSLATION=1`, on this Mac only, as `course/translation-en.json` |
| `quran/wbw/word-by-word.txt` (an independent word-by-word English gloss, one line a word, fetched by `npm run wbw:fetch` as evidence for reviewing links) | No | Never as a file, and its words never leave this Mac. The proposals in private storage keep only the places it points at. A `QCM_BUNDLE_TRANSLATION=1` build, on this Mac only, carries its glosses for the words that have proposals inside `course/translation-candidates.json` |
| `quran/translation/tanzil-en-sahih.txt` (Tanzil's copy of the translation, fetched by `npm run translation:compare` only to count how the two differ) | No | Never |
| `quran/translation/en-saheeh.previous.json` (the version a newer one replaced, kept so that links on unchanged verses can be carried over) | No | Never |
| `work/translation-candidates.json` (proposed links for the whole course, positions only; made by `npm run translation:align`) | No | Never in a published build. `npm run files:upload` puts it in private storage without the gloss's words; a device keeps it beside the translation. With `QCM_BUNDLE_TRANSLATION=1`, on this Mac only, as `course/translation-candidates.json` |
| `course/translation-links.json` (confirmed links: positions only) | Yes, once made | In every build, when made for the translation the build names |
| `private-materials/*.pdf` (the course's reference PDFs) | No | Never. `npm run files:upload` puts them in private storage in pieces of at most 40 MB; a device with the sync code fetches those up to 60 MB into the Library by itself and the larger one when asked |
| `work/private-files/` (what `npm run files:prepare` lays out for upload, the list that describes it, and the record of what has been uploaded) | No | Never |
| `quran/sources.json` | Yes | No |

**`privateFiles`** (browser database version 4) holds what reached the device from private storage as text: `translation` and `translation-candidates`, each with the SHA-256 it was checked against. It is in no backup, is fetched again when missing, and is removed when the device is reset. `meta` keeps the storage's list (`files.manifest`) and the checksums of PDFs already taken from it once (`files.fetched`), so that a PDF the owner removed is not fetched again by itself.

The Path itself is not stored. `domain/path.ts` `buildPath` reads it from the step-tagged answers and the schedules each time.

## The profile — 0.9.0 (2026-10-11)

No change to the browser database's version (still 4). Three rows gain an optional `updatedAt`: `settings` and `profile` (when the owner last changed something that travels; absent while nothing was chosen) and `milestones` (set when a row was put together from two devices' versions).

New `meta` keys: `sync.docsCursor` (last arrival number of the small records read), `sync.profile` (what the database last said: is a passphrase set, does this device hold the sync code), `sync.via` (`passphrase` or `code`: how this device came in), and one `docSent:<id>` per small record with the version time the database is known to hold. `sync.code` holds the device's key, which is the sync code or the key made from the passphrase. The passphrase itself is kept nowhere.

In the database (`supabase/migrations/20261011150000_profile.sql`):

| Table | Key | Holds |
|---|---|---|
| `passphrase_keys` | `key_hash` | SHA-256 of the key made from the passphrase. One row once set |
| `profile_docs` | `id`; `seq` renewed on each replacement | one small record as JSON, with `updated_at` |

| Record id | Body | Which version stands |
|---|---|---|
| `settings` | the settings in `PROFILE_SETTINGS` (`src/domain/types.ts`); not the Words list's state | newest |
| `profile` | timezone, reading comfort, what to practise, when set-up was done | newest; set-up done anywhere is done everywhere |
| `unlock:<lesson>` | lesson, time, reason | once open on one device, open on all |
| `note:<word>` | favourite, note, reminder, transliteration, accepted answers | newest |
| `milestone:<id>` | the milestone row | the earlier time reached; shown once it has been shown anywhere |

Functions the app calls: `set_passphrase`, `push_docs`, `pull_docs`, `profile_state`. `is_owner()` now accepts the sync code or the passphrase's key, which widens every rule that asks it, the private files' included.

## First-response protection (0.11.0, built 2026-10-11)

No new table, no new index, no schema version change, no new task type and no new skill.

**On a session item**, while it is the card on screen: `checkpoint` (`ItemCheckpoint` in `src/domain/types.ts`). It holds when the card was first and last touched, the active time so far, hints shown, whether the answer has been on screen, the first answer as it was checked (written once), what to save if the session ends now, and what the screen needs to draw itself again. It is removed when the card is saved. It scores nothing. Like the rest of a session in progress it stays on the device.

**On an answer**, all optional:

| Field | Meaning |
|---|---|
| `guard` | 1: this answer's first response, hints and reveals were saved before anything was shown. Absent on answers saved before, about which nothing is assumed |
| `restored` | The card was drawn again from its checkpoint before it was saved |
| `closed` | Saved because the session ended with the card's answer or a hint on screen |
| `lastSeenAt` | When a card about the word was last saved before this one, by the answers this device held then; null when none was |
| `returned` | The card had come back in its session: `step-down`, `retry` or `confirm` |

An older copy of the app, a backup and the sync database read and keep these without understanding them: an answer is stored whole, and its six task types and `rules` number are unchanged. Replaying the log gives the same schedules on every version, because none of these fields is read when a schedule is rebuilt.

**In `course/ayah-links.json`**, six more counts, stated over the whole text as the app shows it: `textWords`, `textWordsInSkippedAyahs`, `textWordsWholeLinked`, `textWordsAnyLinked`, `ayahsWholeLinked`, `ayahsEveryWordLinked`. The older `words` and `wordsLinked` are kept and now documented: they cover only the ayahs the linker could compare with the grammar file. A unit test holds the new counts to what the app works out from the same files.

## Games, `partial`, and two meaning checks (0.13.0, branch `games-and-fixes`)

No new table, no new index, no schema version change, no new task type, no new skill, and no change to the sync database: answers are stored there whole.

**A game answer** is an ordinary answer:

| Field | Value |
|---|---|
| `format` | `game-meaning` (Word Rush, Arabic to meaning; task type `recognition`, skill `recall`), `game-arabic` (meaning to Arabic; `recognition`, `produce`), `game-find` (Ayah Hunt; `recognition`, `context`) |
| `stage` | `game` |
| `sessionId` | The round's id, `game-…`. A round has no session row |
| `commandId` | `<round id>:g<n>`, n its place in the round |
| `scored`, `rating` | Always `false` and `null`: no copy of the app moves a schedule from it |
| `repeatInSession` | The word came up earlier in the round |
| `exampleId`, `runSize` | Ayah Hunt: the ayah, and how many of the learner's words it holds |

Points for games, the bests and the rounds are worked out from these answers (`gameRounds`, `xpForEvents` in `src/domain/xp.ts`). Nothing about a game is stored anywhere else.

**`partial`** (optional, on an answer): it was given in a check or exam that was finished or ended with questions unanswered. It counts as study and moves schedules like any answer, and never toward passing a step check, a placement check or a part checkpoint. Answers saved before 0.13.0 never carry it.

**Two checks for a shared meaning** (`src/domain/grading.ts`): `meaningsOverlap` keeps an entry out of another's wrong choices; `sameListedMeaning` decides which other entries are also right. Neither is stored.

