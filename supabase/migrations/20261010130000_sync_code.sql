-- Quran Class Mastery: sync by a one-time code instead of an account.
--
-- The owner is the only user and wants no email or password. The first
-- migration tied every row to a signed-in Supabase user; nothing used it and
-- its tables are empty, so this one replaces them.
--
-- How access works now:
--  * A device holds a long random sync code and sends it in the request
--    header "x-qcm-key". Only a SHA-256 of the code is stored here.
--  * There is room for exactly one code (quran_mastery.owner_key has a single
--    slot). The first device to turn sync on claims it; after that no other
--    code can ever be registered, short of the project owner deleting the row.
--  * Every policy asks is_owner(): does the caller's code match the stored
--    hash? Without the code a caller can see and change nothing.
--  * Review events and plan versions are append-only: there is no update or
--    delete policy.
--  * No function runs with more rights than its caller, so the schema is safe
--    to add to the API's exposed schemas.
--
-- What is stored: review events and plan versions, as the app's own records
-- (JSON), with typed answers removed by the app before upload. No course
-- text, no notes.

drop table quran_mastery.review_events;
drop table quran_mastery.plans;
drop table quran_mastery.study_days;
drop function quran_mastery.keep_goal_met();
drop function quran_mastery.is_owner();
drop table quran_mastery.owners;

revoke usage on schema quran_mastery from authenticated;
grant usage on schema quran_mastery to anon;

-- The hash of the sync code the caller presented, or null if none was sent or
-- it is not shaped like one.
create function quran_mastery.caller_key_hash()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when h.k ~ '^[A-Za-z0-9_-]{40,128}$' then encode(sha256(convert_to(h.k, 'UTF8')), 'hex')
  end
  from (
    select nullif(current_setting('request.headers', true), '')::json ->> 'x-qcm-key' as k
  ) h;
$$;

create table quran_mastery.owner_key (
  -- One slot: a second row can never be inserted, whoever tries.
  slot smallint primary key default 1 check (slot = 1),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  claimed_at timestamptz not null default now()
);

create function quran_mastery.is_owner()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from quran_mastery.owner_key o where o.key_hash = (select quran_mastery.caller_key_hash())
  );
$$;

create table quran_mastery.review_events (
  -- Order of arrival. Devices ask for "everything after seq N".
  seq bigint generated always as identity unique,
  id text primary key check (char_length(id) between 1 and 80),
  command_id text not null unique check (char_length(command_id) between 1 and 200),
  happened_at timestamptz not null,
  body jsonb not null check (
    jsonb_typeof(body) = 'object'
    and body ->> 'id' = id
    and body ->> 'commandId' = command_id
    and pg_column_size(body) <= 8192
  ),
  received_at timestamptz not null default now()
);

create table quran_mastery.plans (
  id text primary key check (char_length(id) between 1 and 80),
  body jsonb not null check (jsonb_typeof(body) = 'object' and body ->> 'id' = id and pg_column_size(body) <= 8192),
  received_at timestamptz not null default now()
);

alter table quran_mastery.owner_key enable row level security;
alter table quran_mastery.review_events enable row level security;
alter table quran_mastery.plans enable row level security;
alter table quran_mastery.owner_key force row level security;
alter table quran_mastery.review_events force row level security;
alter table quran_mastery.plans force row level security;

revoke all on all tables in schema quran_mastery from public, anon, authenticated;
grant select, insert on quran_mastery.owner_key to anon;
grant select, insert on quran_mastery.review_events to anon;
grant select, insert on quran_mastery.plans to anon;

-- A caller sees the slot only when it is theirs, and can fill it only with
-- the hash of the code they presented.
create policy owner_key_read_own on quran_mastery.owner_key
  for select to anon
  using (key_hash = (select quran_mastery.caller_key_hash()));

create policy owner_key_claim on quran_mastery.owner_key
  for insert to anon
  with check (slot = 1 and key_hash = (select quran_mastery.caller_key_hash()));

create policy events_read on quran_mastery.review_events
  for select to anon
  using ((select quran_mastery.is_owner()));

create policy events_add on quran_mastery.review_events
  for insert to anon
  with check ((select quran_mastery.is_owner()));

create policy plans_read on quran_mastery.plans
  for select to anon
  using ((select quran_mastery.is_owner()));

create policy plans_add on quran_mastery.plans
  for insert to anon
  with check ((select quran_mastery.is_owner()));

-- What the app calls. Each runs as the caller, under the policies above.

-- Register the caller's code as the one sync code. True when it is (now or
-- already) the registered code; false when a different code holds the slot.
create function quran_mastery.claim()
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  h text := quran_mastery.caller_key_hash();
begin
  if h is null then
    raise exception 'No valid sync code was sent.' using errcode = '22023';
  end if;
  if quran_mastery.is_owner() then
    return true;
  end if;
  begin
    insert into quran_mastery.owner_key (key_hash) values (h);
    return true;
  exception when unique_violation then
    return false;
  end;
end;
$$;

-- Store events that are not here yet; returns how many were new. Uploads are
-- taken one at a time so that seq order matches the order they became visible.
create function quran_mastery.push_events(events jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  added integer;
begin
  if not quran_mastery.is_owner() then
    raise exception 'This sync code is not registered.' using errcode = '42501';
  end if;
  if jsonb_typeof(events) <> 'array' or jsonb_array_length(events) > 500 then
    raise exception 'Send an array of at most 500 events.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('quran_mastery.review_events'));
  with rows as (
    insert into quran_mastery.review_events (id, command_id, happened_at, body)
    select e ->> 'id', e ->> 'commandId', (e ->> 'happenedAt')::timestamptz, e
    from jsonb_array_elements(events) e
    on conflict do nothing
    returning 1
  )
  select count(*) into added from rows;
  return added;
end;
$$;

create function quran_mastery.pull_events(after_seq bigint, max_rows integer)
returns table (seq bigint, body jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.seq, e.body
  from quran_mastery.review_events e
  where e.seq > after_seq
  order by e.seq
  limit least(greatest(max_rows, 1), 1000);
$$;

create function quran_mastery.push_plans(plans jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  added integer;
begin
  if not quran_mastery.is_owner() then
    raise exception 'This sync code is not registered.' using errcode = '42501';
  end if;
  if jsonb_typeof(plans) <> 'array' or jsonb_array_length(plans) > 500 then
    raise exception 'Send an array of at most 500 plans.' using errcode = '22023';
  end if;
  with rows as (
    insert into quran_mastery.plans (id, body)
    select p ->> 'id', p from jsonb_array_elements(plans) p
    on conflict do nothing
    returning 1
  )
  select count(*) into added from rows;
  return added;
end;
$$;

create function quran_mastery.pull_plans()
returns setof jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select p.body from quran_mastery.plans p order by p.received_at, p.id;
$$;

-- Counts for the Sync panel. Zeros for anyone without the code.
create function quran_mastery.summary()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  select json_build_object(
    'owner', (select quran_mastery.is_owner()),
    'events', (select count(*) from quran_mastery.review_events),
    'plans', (select count(*) from quran_mastery.plans),
    'lastSeq', (select coalesce(max(e.seq), 0) from quran_mastery.review_events e)
  );
$$;

revoke all on all functions in schema quran_mastery from public, anon, authenticated;
grant execute on all functions in schema quran_mastery to anon;
