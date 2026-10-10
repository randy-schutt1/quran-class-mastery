-- Quran Class Mastery: optional cloud copy of study progress.
--
-- Checked before use by tests/unit/cloud-schema.test.ts, which applies this
-- file to an in-process Postgres 17 with Supabase's roles stubbed and runs the
-- access checks listed in supabase/README.md. Whether it has been applied to a
-- real project is recorded in supabase/README.md, not here.
--
-- Design:
--  * Own schema, so nothing here touches other apps in the same project.
--  * Progress only. No course text, no ayah text, no typed answers, no notes.
--  * Every row belongs to one owner. Access needs BOTH a signed-in user and
--    that user being on the owners allowlist. "Signed in" alone is not enough,
--    so it is safe in a project whose sign-up is open for other apps.
--  * Review events are append-only: there is no update or delete policy.
--  * (owner_id, command_id) is unique, so a retried upload cannot duplicate
--    an attempt. Schedules are rebuilt on each device from events.
--  * No security-definer functions, so the schema is safe to add to the API's
--    exposed schemas: every statement runs with the caller's own rights.

create schema quran_mastery;

revoke all on schema quran_mastery from public, anon;
grant usage on schema quran_mastery to authenticated;

-- Allowlist of people allowed to use the cloud copy. Rows are added by the
-- project owner through the dashboard or service role only; no client policy
-- can insert here.
create table quran_mastery.owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- Policies call this to ask "is the caller on the allowlist?". It runs with
-- the caller's rights; the allowlist policy below lets a signed-in user see
-- their own row and no other, which is all this needs.
create function quran_mastery.is_owner()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (select 1 from quran_mastery.owners o where o.user_id = (select auth.uid()));
$$;

revoke all on function quran_mastery.is_owner() from public, anon;
grant execute on function quran_mastery.is_owner() to authenticated;

create table quran_mastery.review_events (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  command_id text not null check (char_length(command_id) between 1 and 200),
  card_id text not null check (char_length(card_id) between 1 and 200),
  vocab_id text not null check (char_length(vocab_id) between 1 and 160),
  skill text not null check (skill in ('recall', 'produce', 'context')),
  task_type text not null check (task_type in ('teach', 'flashcard', 'typed', 'recognition', 'production', 'context')),
  outcome text not null check (outcome in ('correct', 'incorrect', 'revealed', 'viewed')),
  rating text check (rating in ('again', 'hard', 'good', 'easy')),
  hint_count smallint not null default 0 check (hint_count >= 0),
  revealed boolean not null default false,
  unaided boolean not null,
  scored boolean not null,
  repeat_in_session boolean not null default false,
  after_teach boolean not null default false,
  exam boolean not null default false,
  manual_override boolean not null default false,
  happened_at timestamptz not null,
  study_date date not null,
  timezone text not null check (char_length(timezone) between 1 and 64),
  active_ms integer not null check (active_ms between 0 and 120000),
  gap_days integer check (gap_days >= 0),
  content_rev integer not null default 1 check (content_rev >= 1),
  retention numeric(3, 2) not null check (retention between 0.80 and 0.95),
  pack_id text not null check (char_length(pack_id) between 1 and 160),
  received_at timestamptz not null default now(),
  primary key (owner_id, id),
  unique (owner_id, command_id),
  -- A rating exists exactly when the attempt moved a schedule.
  check ((scored and rating is not null) or (not scored and rating is null)),
  -- A wrong, revealed or hinted answer can only be rated "again".
  check (unaided or rating is null or rating = 'again')
);

create index review_events_owner_time on quran_mastery.review_events (owner_id, happened_at);
create index review_events_owner_card on quran_mastery.review_events (owner_id, card_id, happened_at);

create table quran_mastery.plans (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  version integer not null check (version >= 1),
  effective_date date not null,
  daily_minutes smallint not null check (daily_minutes between 1 and 120),
  weekdays smallint[] not null check (weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[] and cardinality(weekdays) between 1 and 7),
  new_per_day smallint not null check (new_per_day between 0 and 50),
  class_date date,
  created_at timestamptz not null default now(),
  primary key (owner_id, id),
  unique (owner_id, version)
);

create table quran_mastery.study_days (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  study_date date not null,
  timezone text not null,
  goal_minutes smallint not null check (goal_minutes between 1 and 120),
  planned_day boolean not null,
  goal_met_at timestamptz,
  primary key (owner_id, study_date)
);

alter table quran_mastery.owners enable row level security;
alter table quran_mastery.review_events enable row level security;
alter table quran_mastery.plans enable row level security;
alter table quran_mastery.study_days enable row level security;
alter table quran_mastery.owners force row level security;
alter table quran_mastery.review_events force row level security;
alter table quran_mastery.plans force row level security;
alter table quran_mastery.study_days force row level security;

-- Table privileges are granted narrowly; RLS then limits rows.
revoke all on all tables in schema quran_mastery from public, anon, authenticated;
grant select on quran_mastery.owners to authenticated;
grant select, insert on quran_mastery.review_events to authenticated;
grant select, insert on quran_mastery.plans to authenticated;
grant select, insert, update on quran_mastery.study_days to authenticated;

create policy owners_read_self on quran_mastery.owners
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy events_read_own on quran_mastery.review_events
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()));

create policy events_insert_own on quran_mastery.review_events
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()));

create policy plans_read_own on quran_mastery.plans
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()));

create policy plans_insert_own on quran_mastery.plans
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()));

create policy days_read_own on quran_mastery.study_days
  for select to authenticated
  using (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()));

create policy days_insert_own on quran_mastery.study_days
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()));

-- The goal can be marked met once; it cannot be cleared or moved to another owner.
create policy days_update_own on quran_mastery.study_days
  for update to authenticated
  using (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()))
  with check (owner_id = (select auth.uid()) and (select quran_mastery.is_owner()));

create function quran_mastery.keep_goal_met()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.goal_met_at is not null then
    new.goal_met_at := old.goal_met_at;
    new.goal_minutes := old.goal_minutes;
  end if;
  return new;
end;
$$;

create trigger study_days_keep_goal_met
  before update on quran_mastery.study_days
  for each row execute function quran_mastery.keep_goal_met();
