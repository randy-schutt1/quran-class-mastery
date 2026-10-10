# Cloud copy of progress (schema applied; sync not built)

The app is still local-only: no Supabase client is bundled, no key is read, and no request leaves the device. What exists is the database side, ready for a sync feature.

## State on 2026-10-10

- `migrations/20261010000000_quran_mastery_progress.sql` is **applied** to the Supabase project "Personal Projects" (ref `brriajiqqbzyqjkxtotq`, Postgres 17.6), as its own schema `quran_mastery` next to the other apps' schemas. It is recorded in that project's migration history.
- The allowlist (`quran_mastery.owners`) is **empty**, so nobody can read or write anything yet. That is deliberate until sign-in exists.
- `quran_mastery` is **not** in the API's exposed schemas, so it is not reachable through the REST API at all yet.
- Nothing else in the project was changed: no auth setting, no other schema, no API setting.

## What it stores

Progress only: review events, plan versions and study-day goals. No course text, no ayah text, no typed answers, no personal notes. Words are referred to by id.

## How it was checked

1. **Locally, on every test run.** `tests/unit/cloud-schema.test.ts` applies the migration files to an in-process Postgres 17 (PGlite) with Supabase's roles and `auth.uid()` stubbed, as a role that can bypass row level security but is not a superuser, which is how Supabase's `postgres` role is set up. 16 tests. Each of five deliberately weakened copies of the schema made the suite fail.
2. **On the live database, once, rolled back.** After applying, the same checks ran inside one statement that ends by raising an error, so every row it wrote was undone. Result:

| Who | Action | Result |
|---|---|---|
| no session | select review events | refused |
| owner | `is_owner()` | true |
| owner | insert an event | allowed |
| owner | insert the same `command_id` again | refused |
| owner | insert under another owner's id | refused |
| owner | update or delete an event | refused |
| owner | add someone to the allowlist | refused |
| owner | clear or lower a met daily goal | value kept |
| signed in, not on the allowlist | `is_owner()` | false |
| signed in, not on the allowlist | select events, select allowlist | 0 rows |
| signed in, not on the allowlist | insert an event | refused |

   Afterwards all four tables held 0 rows. Supabase's security advisor reported nothing for this schema.
3. **Against the current Supabase guidance** (row level security and custom schemas pages, read 2026-10-10). One change came from it: the allowlist function no longer runs with its owner's rights, because the guidance says never to put such a function in a schema the API exposes.

Not checked: real requests through the REST API with a real signed-in user, since the schema is not exposed and there is no sign-in yet.

## Applying a later migration

The project is shared with other apps, so its migration history holds their versions too and `supabase db push` from this folder refuses to run. Use:

```bash
npm test                                   # the schema tests must pass first
supabase link --project-ref brriajiqqbzyqjkxtotq
{ echo 'begin;'; cat supabase/migrations/<file>.sql; echo 'commit;'; } > /tmp/apply.sql
supabase db query --linked -f /tmp/apply.sql
supabase migration repair --status applied <version> --linked
```

To remove everything this app added: `drop schema quran_mastery cascade;` and delete version `20261010000000` from the migration history. No other app refers to it.

## Before sync can be switched on

1. Decide the sign-in method. Sign-up in this project is shared with the other apps, so access is controlled by the allowlist, not by closing sign-up.
2. Add the owner's user id to `quran_mastery.owners` from the dashboard.
3. Add `quran_mastery` to the API's exposed schemas (Project settings → Data API), keeping the existing entries.
4. Build the client side: account-bound sign-in, an outbox that uploads events by `command_id`, a download path that merges by `command_id` and rebuilds schedules (the merge and rebuild already exist and are tested for backup files), visible states for local, pending and confirmed, and a two-device test. Allow the project's URL in `connect-src` in `vercel.json`.

Use backup and restore to move between devices until then.
