# Optional cloud copy of progress (prepared, not active)

Nothing in this folder is used by the app today. The app is local-only: no Supabase client is bundled, no key is read, and no request leaves the device.

`migrations/20261010000000_quran_mastery_progress.sql` is a reviewed draft of the schema a later sync feature would need. **It has not been run anywhere.** There was no local Postgres or running Docker daemon to try it on, and applying it to a live project is the owner's decision (see `docs/approval-queue.md`).

## What it would store

Progress only: review events, plan versions and study-day goals. No course text, no ayah text, no typed answers, no personal notes. Words are referred to by id.

## Before applying

1. Re-read the current Supabase documentation on row level security and exposed schemas; this draft was written from memory of it, not checked against today's version.
2. Apply to a local stack or a branch database first: `supabase start`, then `supabase db reset`. Fix anything it reports.
3. Turn off public sign-up in Auth settings. Create the owner's user, then add that user's id to `quran_mastery.owners` from the dashboard.
4. Add `quran_mastery` to the API's exposed schemas only if the app will read it through the REST API.
5. Run these checks and keep the output:

| Who | Action | Must be |
|---|---|---|
| anon key, no session | select from `quran_mastery.review_events` | refused |
| signed-in user **not** in `owners` | select and insert | no rows, insert refused |
| owner | insert an event with their own `owner_id` | allowed |
| owner | insert the same `command_id` again | refused (unique) |
| owner | insert an event with someone else's `owner_id` | refused |
| owner | update or delete a review event | refused |
| second allow-listed user | select the first owner's events | no rows |
| owner | set `goal_met_at` back to null on a met day | value unchanged |

## What the app still needs before sync can be switched on

An account-bound sign-in, an outbox that uploads events by `command_id`, a download path that merges by `command_id` and rebuilds schedules (the merge and rebuild already exist and are tested for backup files), visible states for local, pending and confirmed, and a two-device test. None of that is built. Use backup and restore to move between devices until then.
