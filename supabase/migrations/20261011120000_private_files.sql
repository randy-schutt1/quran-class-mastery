-- Quran Class Mastery: the owner's own files on every device, and link
-- decisions that travel.
--
-- The owner has permission to use the verse translation and the course PDFs
-- for personal study only. So they are not put in the hosted app, which has
-- no login. They are kept in a private storage bucket here and handed only to
-- a caller that presents the sync code, the same way review events are.
--
-- What this adds:
--  * quran_mastery.link_decisions: the owner's decisions about links between
--    a word of an ayah and its words in the verse translation (Owner tools →
--    Translation). Append-only like review events; the newest decision for a
--    link wins on each device. Positions and ids only, no translation text.
--  * A private storage bucket, "quran-mastery", and one rule on
--    storage.objects that lets a caller read that bucket's files when
--    can_read_files() says so. The rule names this bucket only, so no other
--    bucket's access changes. Nothing can be written through the API: files
--    are put there by the project owner from the Mac.
--  * quran_mastery.file_list: one row saying what the bucket holds (names,
--    sizes and checksums), written by the project owner after an upload. A
--    device asks for it through files() and then downloads only what is
--    listed and it lacks. No file text is in it.
--  * quran_mastery.file_reader: room for one more code that can read the
--    files and nothing else. It is for the browser tests that check the live
--    site, so that they never hold the code that guards the study history.
--    Only the project owner can fill it (there is no insert rule), and it
--    can be left empty.
--
-- Nothing that exists is changed: no table, function, rule or grant of the
-- earlier migration is touched.

create table quran_mastery.link_decisions (
  -- Order of arrival. Devices ask for "everything after seq N".
  seq bigint generated always as identity unique,
  -- One row per decision: the link it is about and the moment it was made.
  id text primary key check (char_length(id) between 1 and 260),
  mapping_id text not null check (char_length(mapping_id) between 1 and 200),
  decided_at timestamptz not null,
  body jsonb not null check (
    jsonb_typeof(body) = 'object'
    and body ->> 'id' = mapping_id
    and id = mapping_id || '@' || (body ->> 'reviewedAt')
    and body ->> 'status' in ('reviewed', 'rejected', 'cleared')
    and pg_column_size(body) <= 4096
  ),
  received_at timestamptz not null default now()
);

create table quran_mastery.file_reader (
  -- One slot, as for the sync code.
  slot smallint primary key default 1 check (slot = 1),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  added_at timestamptz not null default now()
);

create table quran_mastery.file_list (
  -- One row: the current list.
  slot smallint primary key default 1 check (slot = 1),
  body jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 65536),
  updated_at timestamptz not null default now()
);

alter table quran_mastery.link_decisions enable row level security;
alter table quran_mastery.file_reader enable row level security;
alter table quran_mastery.file_list enable row level security;
alter table quran_mastery.link_decisions force row level security;
alter table quran_mastery.file_reader force row level security;
alter table quran_mastery.file_list force row level security;

revoke all on quran_mastery.link_decisions, quran_mastery.file_reader, quran_mastery.file_list from public, anon, authenticated;
grant select, insert on quran_mastery.link_decisions to anon;
grant select on quran_mastery.file_reader to anon;
grant select on quran_mastery.file_list to anon;

create policy decisions_read on quran_mastery.link_decisions
  for select to anon
  using ((select quran_mastery.is_owner()));

create policy decisions_add on quran_mastery.link_decisions
  for insert to anon
  with check ((select quran_mastery.is_owner()));

-- A caller sees the reader slot only when it holds their own code. There is
-- no rule for adding, changing or removing it through the API.
create policy file_reader_read_own on quran_mastery.file_reader
  for select to anon
  using (key_hash = (select quran_mastery.caller_key_hash()));

-- May this caller download the owner's files? Yes with the sync code, and yes
-- with the files-only code if one has been registered.
create function quran_mastery.can_read_files()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select (select quran_mastery.is_owner())
    or exists (
      select 1 from quran_mastery.file_reader r where r.key_hash = (select quran_mastery.caller_key_hash())
    );
$$;

-- The list is readable by whoever may read the files, and written by nobody
-- through the API.
create policy file_list_read on quran_mastery.file_list
  for select to anon
  using ((select quran_mastery.can_read_files()));

-- What the app asks first: may this caller read the files, and what is there?
-- The list is null for a caller who may not, and when nothing is uploaded yet.
create function quran_mastery.files()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  select json_build_object(
    'allowed', (select quran_mastery.can_read_files()),
    'list', (select l.body from quran_mastery.file_list l)
  );
$$;

-- Store decisions that are not here yet; returns how many were new.
create function quran_mastery.push_decisions(decisions jsonb)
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
  if jsonb_typeof(decisions) <> 'array' or jsonb_array_length(decisions) > 500 then
    raise exception 'Send an array of at most 500 decisions.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('quran_mastery.link_decisions'));
  with rows as (
    insert into quran_mastery.link_decisions (id, mapping_id, decided_at, body)
    select (d ->> 'id') || '@' || (d ->> 'reviewedAt'), d ->> 'id', (d ->> 'reviewedAt')::timestamptz, d
    from jsonb_array_elements(decisions) d
    on conflict do nothing
    returning 1
  )
  select count(*) into added from rows;
  return added;
end;
$$;

create function quran_mastery.pull_decisions(after_seq bigint, max_rows integer)
returns table (seq bigint, body jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.seq, d.body
  from quran_mastery.link_decisions d
  where d.seq > after_seq
  order by d.seq
  limit least(greatest(max_rows, 1), 1000);
$$;

revoke all on function quran_mastery.can_read_files(), quran_mastery.files(), quran_mastery.push_decisions(jsonb), quran_mastery.pull_decisions(bigint, integer) from public, anon, authenticated;
grant execute on function quran_mastery.can_read_files(), quran_mastery.files(), quran_mastery.push_decisions(jsonb), quran_mastery.pull_decisions(bigint, integer) to anon;

-- The bucket, and who may read from it. Private: there is no public address
-- for anything in it. Supabase keeps buckets and their files in its own
-- storage schema, which every app in the project shares; this adds one bucket
-- row and one rule, both named for this app, and changes nothing else there.
insert into storage.buckets (id, name, public)
values ('quran-mastery', 'quran-mastery', false)
on conflict (id) do nothing;

create policy quran_mastery_files_read on storage.objects
  for select to anon
  using (bucket_id = 'quran-mastery' and (select quran_mastery.can_read_files()));
