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
