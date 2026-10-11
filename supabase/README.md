# The owner's database: the profile and the private files

The owner's study history and choices on every device (the profile), and, since 0.8.0, the owner's own files on every device. There is no account. A device opens the profile by presenting a key: the long random **sync code** that the first device registered on 2026-10-10, or, from 0.9.0, the key the device makes from the owner's **passphrase**.

## State of the profile (0.9.0): live since 2026-10-11

Done at the owner's "Yes, apply and publish" on 2026-10-11.

| Piece | State |
|---|---|
| `migrations/20261011150000_profile.sql` (the passphrase's key, and settings, notes and the other small records) | **Applied** in one transaction and recorded in the migration history as `20261011150000`. Read back afterwards: eight tables in `quran_mastery`, every one with row level security on and forced; seventeen functions, none running with more rights than its caller, callable by the API's anonymous role only; the 44 answers, the plan, the sync code's hash, the file list, the files-only code, the 9 stored files, the one storage rule and the exposed-schema list all exactly as before |
| A passphrase | **Not set yet.** `passphrase_keys` is empty until the owner chooses one in Settings → Your profile, on a device that has the profile open |
| The app that uses it | Published as 0.9.0 |

Through the public API, right after applying, as three callers (no code, a code never registered, the files-only code): `profile_state` answers all false; `pull_docs` hands back nothing; `push_docs` and `set_passphrase` are refused (42501); reading `passphrase_keys` and `profile_docs` directly gives no rows and adding to either is refused (42501). Afterwards the two tables were still empty. `npm run files:check`: every line ok, so the files-only code still reads the files and nothing else.

**Not seen on the real service:** the sync code or a passphrase's key opening the new tables. No test holds either, on purpose. It is covered by the same migration on the in-process database, and is first seen when the owner's device syncs under 0.9.0 (`profile_docs` then gains rows) and when the owner sets a passphrase (`passphrase_keys` gains one).

## State on 2026-10-10: live

| Piece | State |
|---|---|
| `migrations/20261010000000_quran_mastery_progress.sql` (account-based draft) | Applied earlier the same day; replaced by the next one, never used |
| `migrations/20261010130000_sync_code.sql` (sync code) | **Applied** to the Supabase project "Personal Projects" (`brriajiqqbzyqjkxtotq`) and recorded in its migration history |
| `quran_mastery` exposed through the API | **Done**, see "How this project lists exposed schemas" below |
| Builds know the database address | **Done**: `.env.local` on this Mac (ignored by Git) and two production variables in the Vercel project. Both values are public ones |
| The single sync-code slot | Empty until the owner turns sync on in Settings on the first device |
| `migrations/20261011120000_private_files.sql` (link decisions, the private bucket and its rule, the list of files, the files-only code slot) | See "State of the private files" below |

Nothing else in the project was changed: no auth setting, no other schema, no other app's exposure.

## State of the private files (0.8.0): live since 2026-10-11

Each step was done at the owner's "Yes, all of it" on 2026-10-11.

| Piece | State |
|---|---|
| The migration | **Applied** in one transaction and recorded in the migration history as `20261011120000`. Afterwards: six tables in `quran_mastery`, every one with row level security on and forced; twelve functions, none running with more rights than its caller; the 30 answers, the plan and the sync code that were there, untouched; the exposed-schema list unchanged |
| The bucket `quran-mastery` | **Exists, private.** It is the project's only bucket. One rule on `storage.objects`: `quran_mastery_files_read`, for reading, for the API's anonymous role |
| The files-only code for the browser tests | **Registered** (its SHA-256 only). The code is in `.env.local` on this Mac. **Replaced on 2026-10-11** at the owner's yes, after the first one appeared in a session's output: the old code now reads nothing, and `npm run files:check` passed with the new one |
| The files | **Uploaded:** 9 objects, 186.6 MB. The verse translation version 1.1.2 (1.1 MB), the proposals without gloss text (757 KB), the workbook and two word lists (27 MB), the scanned mushaf in four pieces (158 MB) |

What `npm run files:check` printed, through the public API with the files-only code, on 2026-10-11:

```
ok   the code on this Mac may read the files
ok   the database lists what the storage holds
ok   that list is the one prepared on this Mac
ok   with no code, the database says nothing about the files
ok   with a code that was never registered, the database says nothing about the files
ok   9 of 9 objects read back whole with the code, each with the size and SHA-256 the list gives (186.6 MB)
ok   with no code, the storage hands over nothing (400)
ok   with a code that was never registered, the storage hands over nothing (400)
ok   the bucket has no public address (400)
ok   with no code, the storage lists nothing (200)
```

That is Supabase's own storage service applying the rule: the code reached it in the request header and opened the files, and nothing opened without one. It was seen with the files-only code. The sync code goes through the same function (`can_read_files()` asks `is_owner()` first), which the tests cover on the in-process database; on the real service it is first seen when a device that holds the code opens the app.

## How access works

- The first device to turn sync on made a code (32 random bytes) and registered it. The database stores only a SHA-256 of it, in a table with a single slot, so no second code can ever be registered.
- Every request carries the device's key in the `x-qcm-key` header. Every row policy asks `is_owner()`: does the caller's key match a stored hash? Without a key that does, a caller sees and changes nothing.
- **From 0.9.0 a second key is accepted: the one made from the owner's passphrase.** The device runs the passphrase through PBKDF2-SHA-256 (600,000 rounds, `src/lib/passphrase.ts`) and gets 32 bytes, written as 43 characters like a sync code. The database is given the SHA-256 of that key (`set_passphrase`), by a caller who is already the owner, and keeps it in `passphrase_keys`. The passphrase never reaches the database and neither does the key until a device presents it. Setting a new passphrase puts the new hash in and takes the old one out, so the old passphrase stops at once; the sync code is not affected.
- A caller can read a row of `passphrase_keys` only if it is the key they presented, or if they hold the sync code. So nobody without a key can fetch the hash and try passphrases against it at leisure.
- **The database does not count wrong guesses.** A guess costs the guesser the 600,000 rounds and one request. The passphrase is the whole lock, which is why the app refuses a new one under four words.
- The project's public ("publishable") key only identifies the project. It is in the app bundle and grants nothing here.
- Review events and plan versions are append-only: no update or delete is possible through the API, even with the code.
- No function runs with more rights than its caller.
- The code is a password. Anyone who has it can read the study history and add to it. If every device loses it, the cloud copy has to be reset by hand (below).

## What is stored

Review events and plan versions, as the app's own JSON records. What the learner typed is removed before upload. Up to 0.8.x: no course text, notes, favourites or settings.

From 0.9.0 also, in `quran_mastery.profile_docs`, one row each, replaced by its newer version and never deleted:

- `settings`: the settings that are the same on every device.
- `profile`: timezone, reading comfort, what to practise, when set-up was done.
- `unlock:<lesson>`: a lesson opened ahead of the ones before it.
- `note:<word>`: favourite, the owner's note, reminder, transliteration and accepted answers for a word. **This is the owner's own text**, and the only place course wording could appear, if the owner typed it.
- `milestone:<id>`: when a milestone was reached and whether it has been shown. It carries the milestone's title, which for a lesson's milestone includes the lesson's title.

Since 0.8.0 also:

- **Decisions about translation links** (`quran_mastery.link_decisions`): which word of which ayah, which positions in the verse, confirmed, rejected or taken back, and when. Ids and numbers only; none of the translation's words. Append-only like review events: nothing is changed or deleted through the API, and for one link each device keeps the newest decision.
- **The owner's own files**, in the private storage bucket `quran-mastery`: the English verse translation exactly as fetched from QuranEnc.com; the proposals for reviewing links, as positions only and without the words of the word-by-word gloss; and the course's reference PDFs, each in pieces of at most 40 MB (the smallest per-file limit a storage plan sets is 50 MB). These are for the owner's personal use.
- **The list of those files** (`quran_mastery.file_list`, one row): paths, sizes and SHA-256 checksums. The app asks for it first and downloads only what is listed and it lacks, so it never asks for a file that is not there.

## How the private files are protected

- The bucket is private: there is no public address for anything in it.
- One rule on `storage.objects` lets the API's anonymous role read a file when the file is in this bucket **and** `quran_mastery.can_read_files()` is true for the caller. That function is true for the sync code, sent in the `x-qcm-key` header as for everything else, and for the files-only code below. The rule names this bucket, so it changes nothing for any other app's bucket. The storage service passes the request's headers to the database the same way the REST API does (`set_config('request.headers', …)` in its source), which is what lets one code open both.
- There is no rule for adding, changing or removing files, the list or either code through the API. Files and the list are written from this Mac with the project owner's own login (`npm run files:upload`).
- `quran_mastery.file_reader` has room for one more code, **which can read the files and nothing else**: not the history, not the plans, not the decisions, and it cannot claim the sync slot. It exists so that the browser tests that check the live site never hold the code that guards the study history, which is append-only: a test with the sync code could add to it for good. Only the project owner can register it; only its SHA-256 is stored. It lives in `.env.local` on this Mac as `QCM_FILES_CODE` and is not a public value.
- Every file is checked against its checksum on the device before it is kept.
- **What this does not protect against:** anyone who has the sync code (or the files-only code) can download the files. Keep both private. See "Resetting".

## How it was checked

- `tests/unit/cloud-schema.test.ts` (14 tests): both migrations run on an in-process Postgres 17 with Supabase's roles stubbed, as a role that bypasses row level security but is not a superuser. Five deliberately weakened copies of the schema were tried; four made the suite fail and the fifth turned out not to be a weakening (another rule already covered it).
- `tests/unit/sync.test.ts` (15 tests): the app's sync engine against that database, as two devices.
- `tests/e2e/profile.spec.ts` (3 tests, desktop Chromium and phone-sized WebKit; it replaced `sync.spec.ts` in 0.9.0): browser contexts as devices, through a stand-in for the API (`tests/e2e/global-setup.ts`). A profile started with a passphrase and opened from a new device's first screen; a profile that began with a sync code and is given a passphrase; a stranger; the database out of reach.
- `tests/unit/profile.test.ts` (26 tests, 0.9.0): the key, and the app's sync engine with settings, notes and milestones between two devices and a third. `tests/unit/cloud-schema.test.ts` has 40 tests with the profile's rules.
- A preflight request to the real project confirmed that its API accepts the `x-qcm-key` header from another origin.

- On the real database, after applying: 15 access checks as the API's anonymous role inside one statement that rolls itself back (no code, the registered code, a second code). All as intended; 0 rows left in all three tables.
- Through the real API with the project's public key: `summary` with no code answers `owner: false` with zero counts; an unregistered code reads nothing and its upload is refused with code 42501, which is the answer the app expects; every schema the project already exposed still answers.
- End to end on the hosted app: see `log.md`, 2026-10-10, for what was run and the result.

## Putting the profile in place

Each step that changes the cloud project is the owner's to approve at the time. Order matters only in that the migration goes first: the builds already published do not use it and keep working with it applied, and the new build works without it but cannot offer a passphrase.

```bash
npm test                                                   # schema, sync and profile tests must pass

# 1. The migration (once). One transaction, then record it. Same way as the two before it.
{ echo 'begin;'; cat supabase/migrations/20261011150000_profile.sql; echo 'commit;'; } > /tmp/apply.sql
supabase db query --linked -f /tmp/apply.sql
supabase migration repair --status applied 20261011150000 --linked

# 2. Read back: eight tables, all with row level security forced; no function with more rights than its caller;
#    the answers, plans and sync code as they were; the exposed-schema list unchanged.
supabase db query --linked "select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'quran_mastery' and c.relkind = 'r' order by 1"
supabase db query --linked "select count(*) filter (where p.prosecdef) as definers, count(*) as functions from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'quran_mastery'"
supabase db query --linked "select (select count(*) from quran_mastery.owner_key) as codes, (select count(*) from quran_mastery.review_events) as answers, (select count(*) from quran_mastery.plans) as plans, (select count(*) from quran_mastery.passphrase_keys) as passphrases, (select count(*) from quran_mastery.profile_docs) as records"
```

Then merge the branch, and after the host has built it: `npm run scan:hosted`, `npm run e2e:hosted`, `npm run files:check` (the files-only code must still read the files and nothing else).

The migration changes one thing that exists: `is_owner()` is replaced by a version that also says yes for the passphrase's key. Until a passphrase is set there is no such key, so it answers exactly as before. Nothing in `storage`, no other schema and no exposure setting is touched; the new functions are in a schema the API already exposes.

## Putting the private files in place

Each step that changes the cloud project is the owner's to approve at the time.

```bash
npm test                                                   # schema, sync and private-files tests must pass
npm run files:prepare                                      # lays the files out in work/private-files/ and prints them; changes nothing in the cloud

# 1. The migration (once). Same way as the sync migration: one transaction, then record it.
{ echo 'begin;'; cat supabase/migrations/20261011120000_private_files.sql; echo 'commit;'; } > /tmp/apply.sql
supabase db query --linked -f /tmp/apply.sql
supabase migration repair --status applied 20261011120000 --linked

# 2. The files-only code for the tests (once). Makes it in .env.local and prints one insert statement to run.
npm run files:reader

# 3. The files. Can be stopped and run again; the database is told what is there only after every piece is up.
npm run files:upload

# 4. Read everything back through the public API, and confirm nothing is readable without a code.
npm run files:check
```

`npm run files:upload` uses `supabase storage cp` with the project owner's login for the files and one `insert … on conflict` into `quran_mastery.file_list` for the list. It never deletes anything. Every path is named for the SHA-256 of what is at it, so a changed file goes up beside the old one; old objects can be removed by hand in the dashboard (Storage → `quran-mastery`) once no build names them.

To upload a newer translation: `npm run translation:fetch`, `npm run translation:align`, `npm run files:upload`, then publish the build that names the new version.

## How this project lists exposed schemas

The API's list of exposed schemas lives in two places in this project, and they differ. The project setting (dashboard → Data API) held `public, graphql_public, hifdh`. The database itself holds the list that is actually in force, as a setting on the `authenticator` role: `public, graphql_public, amanah_ledger, quran_ht, amanah, brightwave, tcthh, hifdh`. That is how the other apps' schemas were added, and the database's list wins.

`quran_mastery` was appended to both: to the database's list (so it works) and to the project setting (so it stays exposed if the role setting is ever removed). Nothing was removed from either. **If you ever change exposed schemas in the dashboard and an app stops answering, compare the two lists**: `select rolconfig from pg_roles where rolname = 'authenticator';`

## How it was switched on (2026-10-10, at the owner's request)

```bash
npm test                                                   # schema and sync tests must pass
supabase link --project-ref brriajiqqbzyqjkxtotq
{ echo 'begin;'; cat supabase/migrations/20261010130000_sync_code.sql; echo 'commit;'; } > /tmp/apply.sql
supabase db query --linked -f /tmp/apply.sql
supabase migration repair --status applied 20261010130000 --linked
```

Then `quran_mastery` was appended to the exposed schemas (previous section), the project address and publishable key were put in `.env.local` and in the Vercel project's production variables (names in `.env.example`), and the app was rebuilt and deployed.

`supabase db push` is not used: the project is shared with other apps and its migration history holds their versions too.

## Resetting

- **Forgot the passphrase.** On any device that still has the profile open: Settings → Your profile → Change the passphrase. No device has it open, but one still has the history: as the project owner run `delete from quran_mastery.passphrase_keys; delete from quran_mastery.owner_key;`, then on that device Settings → Your profile → "No profile yet? Start one". The history already in the database stays, and what the device has is added to it.
- **Someone has the passphrase who should not:** change it (above). The old one stops at once. If they may also have the sync code, see below.
- Lost the code on every device, or want to start over: as the project owner run `delete from quran_mastery.owner_key; delete from quran_mastery.passphrase_keys;` (and, to clear the history too, `truncate quran_mastery.review_events, quran_mastery.plans, quran_mastery.profile_docs;`). The next device to start a profile registers its key.
- Stop the tests' files-only code from working: `delete from quran_mastery.file_reader;`. To replace it, delete `QCM_FILES_CODE` from `.env.local`, run `npm run files:reader` and run the statement it prints.
- Someone has the sync code who should not: `delete from quran_mastery.owner_key;` stops it opening the files and the history at once. Devices that came in by the passphrase carry on; a device that held the code opens the profile again with the passphrase.
- Remove the files: in the dashboard, Storage → `quran-mastery` → delete the objects, then `delete from quran_mastery.file_list;`. Devices keep what they already downloaded until they are reset.
- Remove everything this app added: `drop policy quran_mastery_files_read on storage.objects;`, empty and delete the bucket `quran-mastery` in the dashboard, then `drop schema quran_mastery cascade;` and delete its versions from the migration history (four once the profile migration is applied). No other app refers to any of it.
