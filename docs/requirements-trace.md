# Requirements trace

Each requirement from [requirements.md](requirements.md), where it lives, and the check that exercises it. `unit:` names a file in `tests/unit`, `e2e:` a file in `tests/e2e`. Status is for this Mac only.

| ID | Requirement (short) | Where | Evidence | Status |
|---|---|---|---|---|
| FR01 | Onboarding: comfort, skills, minutes, timezone; skip uses defaults; editable later | `features/welcome`, `services/bootstrap`, Settings, Plan | unit: backup.test "applies onboarding choices…"; e2e: core "first launch…" | Met |
| FR02 | Today builds a bounded session; 0 due, no content, backlog, early exit | `domain/planner` `buildDailyPlan`, `features/today` | unit: study.test session planning (11 tests); e2e: core, features "practice…" (early exit) | Met |
| FR03 | Path by source units; short lessons; checkpoints; completion vs retention; class jump | `features/path`, `domain/planner` `lessonAccess`, `domain/reports` `lessonProgress` | unit: study.test "gates later lessons…"; e2e: features "path and lesson…" | Met |
| FR04 | Real imported course; available and quarantined counts; no synthetic progress | `domain/content`, `services/content-admin`, `features/shared/ImportPanel` | e2e: real-pack (both tests); core "first launch…" asserts zero records before import | Met |
| FR05 | Flashcards hide the answer; Again/Hard/Good/Easy recorded faithfully; hints prevent unassisted success | `features/session/tasks`, `domain/grading` | unit: grading.test rating policy; e2e: core session test | Met |
| FR06 | Recognition, free recall with self-grade, context; exam delays feedback, no hints | `features/session`, `services/study` exam functions | unit: study.test exam mode; e2e: features "practice…", "context practice…" | Met |
| FR07 | One scheduler, per-skill state; retries cannot duplicate events, credit, XP or schedule changes | `domain/scheduler`, `services/study` `submitAnswer` | unit: scheduler.test, study.test "a double tap or retry…"; e2e: core "double taps…" | Met |
| FR08 | Resume sessions; save after each answer; reload, offline, tab close preserve work | `services/study`, `features/session` | e2e: core reload; offline (reload and new page); features "a failed save…" | Met |
| FR09 | Plans: 5/10/15/20/30/custom, days, targets, class date; replan without erasing history | `features/plan`, `services/plans` `savePlan` | unit: study.test plan tests; e2e: features "study plan…" | Met |
| FR10 | Daily tracker, streaks, calendar, weekly consistency; active time only; midnight, timezone, retroactive edits | `domain/streaks`, `domain/active-timer`, `lib/time`, Today, Progress | unit: time.test, scheduler.test streaks, study.test dates, grading.test timer | Met (fixed clocks) |
| FR11 | Words: Arabic/English global and local search, filters, sorting, clear-all, counts, no-results recovery | `features/words`, `features/search`, `components/AppShell` | e2e: features "words…", "global search…", "search and filtering stay fast…" | Met |
| FR12 | Progress separates introduced, delayed-tested, stable, overdue; per-skill; small samples labelled; weak-item next steps | `domain/reports`, `features/progress` | unit: backup.test progress report (3 tests); e2e: core "due reviews return…" | Met |
| FR13 | Local repositories, atomic writes, migrations, backup, validated restore, reset confirmation, rollback | `storage/db`, `services/backup` | unit: backup.test (backup, migration, rollback); e2e: features "backup, reset and restore…" | Met |
| FR14 | Responsive PWA shell, manifest, install help, update handling, cached content, offline status | `app/manifest.ts`, `scripts/build-app.mjs`, `src/lib/keep-current.ts`, `components/AppShell`, Settings | e2e: updates (2 tests × 3 configurations), layout; `scripts/check-updates.mjs` | Met on localhost; install on a phone untested |
| FR15 | Library imports PDFs, opens source-page references, tracks originals, handles corrupt and large files | `features/library`, `services/library` | unit: backup.test "rejects corrupt, empty and non-PDF…"; e2e: features "library…", core "a reference PDF…", real-pack (hash match, page 19) | Met in Chromium. WebKit: stores files up to 100 MB, inline view blank (L1, L2) |
| FR16 | Settings: theme, Arabic size, transliteration, diacritics, audio, goals, timezone, reminder, scheduling, data | `features/settings`, `features/plan` | e2e: features "settings persist…", "context practice…" (diacritics), "study plan…" | Met. Audio is disabled with its reason (no audio in the pack) |
| FR17 | Owner admin: import preview, provenance, validation, version edits, verification evidence, diagnostics, storage health, redacted log | `features/admin`, `services/content-admin`, `services/logs` | unit: backup.test course packs (6 tests); e2e: features "owner tools…", real-pack | Met |
| FR18 | Notes, favourites, weak-word repair with comparison, class preparation | Word page, `domain/planner` `buildRepair`, Practice | e2e: features "global search…" (note, favourite), "study plan…" (assignment); unit: planner tests | Met; repair: e2e features "multiple choice… weak words can be repaired" |
| FR19 | Light XP and milestones; capped repeats; no hearts or punishment | `domain/xp`, `services/plans` `refreshMilestones` | unit: scheduler.test XP (3 tests), backup.test "awards no retention milestone on day one" | Met |
| FR20 | Weekly report printable and exportable; CSV formula protection; JSON backup with optional library | `features/progress/ReportScreen`, `lib/csv`, `services/backup` | unit: grading.test CSV; backup.test "can carry the course and library…"; e2e: features "weekly report…" | Met |
| FR21 | GitHub checkpoints, `start.sh`, deployment plan, Forge snippets; no live cloud setup | repository, `start.sh`, `vercel.json`, `supabase/`, `docs/forge/` | 4 commits pushed; launch check; clean-clone build | Met. Forge wiring itself is pending approval |

## Non-functional

| Requirement | Evidence | Status |
|---|---|---|
| No key, env or account in local mode; no automatic remote access | Clean clone with no `.env`; offline test records no failed app request | Met |
| 360px to desktop; 44px targets; focus; labels; contrast; reduced motion; RTL Arabic | e2e: layout (5 tests × 3 configurations, one skipped in WebKit) | Met by automated checks; no human VoiceOver pass |
| 1,000-word search feels immediate; measurement and hardware recorded | 33–111 ms per query, 54–60 ms re-sort over three runs, headless Chromium, Apple M4 | Met on this hardware |
| An interruption loses at most the unfinished answer | Reload, failed-save and offline tests | Met |
| Every visible action has a defined outcome; disabled controls explain why | [button-audit.md](button-audit.md) | Met |
| Evidence distinguishes emulation, desktop offline, physical iPhone and hosted | This table, the QA checklist and the morning report | Met |

## Added with 0.7.0

| ID | Requirement (short) | Where | Evidence | Status |
|---|---|---|---|---|
| FR22 | Steps; check opens the next step; ready apart from holding | `domain/path`, `features/path` | unit: path.test "opens each stage only when…", "starts with the first step…"; e2e: features "path and lesson…", real-pack | Met |
| FR23 | Five or more kinds of practice per word before the check | `domain/stages`, `domain/cards`, `features/session/tasks2` | unit: path.test "every stage of every step of the built-in course can be built"; browser walk of a full step (log.md) | Met |
| FR24 | Practice cannot inflate a schedule | `services/study` `recordAttempt`, `domain/scheduler` | unit: integrity.test "ten correct answers in a day…", "a miss later the same day…", "answers saved before the rule…" | Met |
| FR25 | One right answer; one prompt per spelling | `domain/cards` `pickDistractors`, `cardMaker` | unit: integrity.test "no choice offered for any word of the built-in course…" (both directions, 466 words) | Met |
| FR26 | Same Path on a second device; earlier words never locked | `domain/path` `buildPath` | unit: path.test "is the same on a second device…", "words introduced before steps existed…"; e2e: sync "two devices…" | Met |
| FR27 | Misses return at a distance; repair and re-check; never blocks for ever | `services/study` `planReturn`, `domain/stages` repair, `domain/path` | unit: integrity.test (4 tests), path.test "a word missed in the check…", "after three check runs…" | Met |
| FR28 | Translation unchanged, credited, used only through confirmed links | `domain/alignment`, `domain/bilingual`, `features/admin/TranslationReview`, `features/session/verse` | unit: alignment.test (7 tests), quran-sources.test; browser check in a build carrying the translation (log.md) | Met locally; not in the hosted copy |
| FR29 | Lesson check, part checkpoint, weekly mix; reviews by how well a word is held | `domain/stages`, `domain/planner`, `features/path`, `features/practice` | unit: path.test "today's session is…"; typecheck and build | Built; not exercised across real days |
