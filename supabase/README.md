# Sync database

Optional sync of progress between the owner's devices. There is no account: a device holds a long random **sync code**, and the database accepts exactly one code.

## State on 2026-10-10: live

| Piece | State |
|---|---|
| `migrations/20261010000000_quran_mastery_progress.sql` (account-based draft) | Applied earlier the same day; replaced by the next one, never used |
| `migrations/20261010130000_sync_code.sql` (sync code) | **Applied** to the Supabase project "Personal Projects" (`brriajiqqbzyqjkxtotq`) and recorded in its migration history |
| `quran_mastery` exposed through the API | **Done**, see "How this project lists exposed schemas" below |
| Builds know the database address | **Done**: `.env.local` on this Mac (ignored by Git) and two production variables in the Vercel project. Both values are public ones |
| The single sync-code slot | Empty until the owner turns sync on in Settings on the first device |

Nothing else in the project was changed: no auth setting, no other schema, no other app's exposure.

## How access works

- The first device to turn sync on makes a code (32 random bytes) and registers it. The database stores only a SHA-256 of it, in a table with a single slot, so no second code can ever be registered.
- Every request carries the code in the `x-qcm-key` header. Every row policy asks whether the caller's code matches the stored hash. Without the code a caller sees and changes nothing.
- The project's public ("publishable") key only identifies the project. It is in the app bundle and grants nothing here.
- Review events and plan versions are append-only: no update or delete is possible through the API, even with the code.
- No function runs with more rights than its caller.
- The code is a password. Anyone who has it can read the study history and add to it. If every device loses it, the cloud copy has to be reset by hand (below).

## What is stored

Review events and plan versions, as the app's own JSON records. What the learner typed is removed before upload. No course text, notes, favourites, settings or library files.

## How it was checked

- `tests/unit/cloud-schema.test.ts` (14 tests): both migrations run on an in-process Postgres 17 with Supabase's roles stubbed, as a role that bypasses row level security but is not a superuser. Five deliberately weakened copies of the schema were tried; four made the suite fail and the fifth turned out not to be a weakening (another rule already covered it).
- `tests/unit/sync.test.ts` (15 tests): the app's sync engine against that database, as two devices.
- `tests/e2e/sync.spec.ts` (3 tests, desktop Chromium and phone-sized WebKit): two browser contexts linked by a code, through a stand-in for the API (`tests/e2e/global-setup.ts`).
- A preflight request to the real project confirmed that its API accepts the `x-qcm-key` header from another origin.

- On the real database, after applying: 15 access checks as the API's anonymous role inside one statement that rolls itself back (no code, the registered code, a second code). All as intended; 0 rows left in all three tables.
- Through the real API with the project's public key: `summary` with no code answers `owner: false` with zero counts; an unregistered code reads nothing and its upload is refused with code 42501, which is the answer the app expects; every schema the project already exposed still answers.
- End to end on the hosted app: see `log.md`, 2026-10-10, for what was run and the result.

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

- Lost the code on every device, or want to start over: as the project owner run `delete from quran_mastery.owner_key;` (and, to clear the history too, `truncate quran_mastery.review_events, quran_mastery.plans;`). The next device to turn sync on registers a new code.
- Remove everything this app added: `drop schema quran_mastery cascade;` and delete the two versions from the migration history. No other app refers to it.
