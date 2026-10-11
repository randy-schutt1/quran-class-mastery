-- Quran Class Mastery: a profile the owner opens with a passphrase, and the
-- rest of the owner's own data.
--
-- Until now a device joined by being given a 43-character sync code copied
-- from another device, and only answers, plans and link decisions travelled.
-- The owner asked for a profile: "whenever I leave and come back then it's
-- saved for me", and chose a passphrase to open it with.
--
-- What this adds:
--  * quran_mastery.passphrase_keys: the hash of one more key that opens the
--    owner's rows. A device makes that key from the passphrase (a slow
--    one-way function, on the device), so the passphrase itself never comes
--    here and neither does the key: only its SHA-256, as for the sync code.
--    Whoever already opens the rows can set it or replace it. Replacing it
--    stops the old passphrase working at once.
--  * is_owner() now says yes for the sync code, as before, or for the key made
--    from the passphrase. Everything that asked is_owner() (answers, plans,
--    link decisions, the private files) is opened by either, with no other
--    change.
--  * quran_mastery.profile_docs: the small things that are the owner's own
--    and did not travel: settings, the choices made at set-up, lessons opened
--    ahead, notes and favourites on words, milestones. One row each, and for
--    one row the newest version stands. No course text is in them unless the
--    owner typed it into a note.
--
-- Nothing that exists is removed. The sync code registered on 2026-10-10
-- keeps working, on the builds that are already published too.
--
-- What it does not do: slow down someone guessing passphrases. A guess costs
-- one request and the device's work to make the key; nothing here counts
-- failures. The passphrase is the whole lock, so the app refuses short ones.

create table quran_mastery.passphrase_keys (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  set_at timestamptz not null default now()
);

alter table quran_mastery.passphrase_keys enable row level security;
alter table quran_mastery.passphrase_keys force row level security;

revoke all on quran_mastery.passphrase_keys from public, anon, authenticated;
grant select, insert, delete on quran_mastery.passphrase_keys to anon;

-- Does the caller hold the sync code itself (the one in owner_key)?
create function quran_mastery.holds_code()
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

-- The owner: whoever presents the sync code, or the key made from the
-- passphrase. Same name and same meaning for every rule that already asks.
create or replace function quran_mastery.is_owner()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select (select quran_mastery.holds_code())
    or exists (
      select 1 from quran_mastery.passphrase_keys p where p.key_hash = (select quran_mastery.caller_key_hash())
    );
$$;

-- A caller sees a passphrase key only when it is the one they presented, or
-- when they hold the sync code. Nobody else can read the hash, so nobody can
-- take it away to try passphrases against it.
-- (This rule must not ask is_owner(): is_owner() reads this table.)
create policy passphrase_keys_read on quran_mastery.passphrase_keys
  for select to anon
  using (key_hash = (select quran_mastery.caller_key_hash()) or (select quran_mastery.holds_code()));

create policy passphrase_keys_add on quran_mastery.passphrase_keys
  for insert to anon
  with check ((select quran_mastery.is_owner()));

create policy passphrase_keys_remove on quran_mastery.passphrase_keys
  for delete to anon
  using ((select quran_mastery.is_owner()));

-- Set the passphrase, or replace it. The caller sends the SHA-256 of the key
-- their device made from the new passphrase. The new key goes in first and the
-- old one out second, so a caller who came in by the old passphrase is still
-- the owner while the old one is removed.
create function quran_mastery.set_passphrase(new_hash text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not quran_mastery.is_owner() then
    raise exception 'This device has not opened the profile.' using errcode = '42501';
  end if;
  if new_hash is null or new_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Send the SHA-256 of the new key, in hex.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('quran_mastery.passphrase_keys'));
  insert into quran_mastery.passphrase_keys (key_hash) values (new_hash) on conflict do nothing;
  delete from quran_mastery.passphrase_keys where key_hash <> new_hash;
  return true;
end;
$$;

create sequence quran_mastery.profile_docs_seq;

create table quran_mastery.profile_docs (
  id text primary key check (char_length(id) between 1 and 200),
  -- Order of arrival, renewed each time a row is replaced. Devices ask for "everything after seq N".
  seq bigint not null unique default nextval('quran_mastery.profile_docs_seq'),
  -- When the owner made this version, by the device's clock. The newest stands.
  updated_at timestamptz not null,
  body jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 16384),
  received_at timestamptz not null default now()
);

alter table quran_mastery.profile_docs enable row level security;
alter table quran_mastery.profile_docs force row level security;

revoke all on quran_mastery.profile_docs from public, anon, authenticated;
revoke all on sequence quran_mastery.profile_docs_seq from public, anon, authenticated;
grant select, insert, update on quran_mastery.profile_docs to anon;
grant usage on sequence quran_mastery.profile_docs_seq to anon;

create policy profile_docs_read on quran_mastery.profile_docs
  for select to anon
  using ((select quran_mastery.is_owner()));

create policy profile_docs_add on quran_mastery.profile_docs
  for insert to anon
  with check ((select quran_mastery.is_owner()));

create policy profile_docs_replace on quran_mastery.profile_docs
  for update to anon
  using ((select quran_mastery.is_owner()))
  with check ((select quran_mastery.is_owner()));

-- Store versions that are newer than what is here; returns how many stood.
-- Each element: { "id": text, "updatedAt": timestamp, "body": object }.
-- A device whose clock runs ahead cannot hold a row for longer than a minute:
-- no version is dated later than that from now.
create function quran_mastery.push_docs(docs jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  stood integer;
begin
  if not quran_mastery.is_owner() then
    raise exception 'This device has not opened the profile.' using errcode = '42501';
  end if;
  if jsonb_typeof(docs) <> 'array' or jsonb_array_length(docs) > 500 then
    raise exception 'Send an array of at most 500 records.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('quran_mastery.profile_docs'));
  with rows as (
    insert into quran_mastery.profile_docs as p (id, updated_at, body)
    select d ->> 'id', least((d ->> 'updatedAt')::timestamptz, now() + interval '1 minute'), d -> 'body'
    from jsonb_array_elements(docs) d
    on conflict (id) do update
      set body = excluded.body,
          updated_at = excluded.updated_at,
          seq = nextval('quran_mastery.profile_docs_seq'),
          received_at = now()
      where p.updated_at < excluded.updated_at
    returning 1
  )
  select count(*) into stood from rows;
  return stood;
end;
$$;

create function quran_mastery.pull_docs(after_seq bigint, max_rows integer)
returns table (seq bigint, id text, updated_at timestamptz, body jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.seq, p.id, p.updated_at, p.body
  from quran_mastery.profile_docs p
  where p.seq > after_seq
  order by p.seq
  limit least(greatest(max_rows, 1), 1000);
$$;

-- What the Profile panel asks: has this device opened the profile, by which
-- key, and is a passphrase set? All false for anyone else.
create function quran_mastery.profile_state()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  select json_build_object(
    'owner', (select quran_mastery.is_owner()),
    'holdsCode', (select quran_mastery.holds_code()),
    'passphrase', exists (select 1 from quran_mastery.passphrase_keys)
  );
$$;

revoke all on function quran_mastery.holds_code(), quran_mastery.set_passphrase(text), quran_mastery.push_docs(jsonb), quran_mastery.pull_docs(bigint, integer), quran_mastery.profile_state() from public, anon, authenticated;
grant execute on function quran_mastery.holds_code(), quran_mastery.set_passphrase(text), quran_mastery.push_docs(jsonb), quran_mastery.pull_docs(bigint, integer), quran_mastery.profile_state() to anon;
