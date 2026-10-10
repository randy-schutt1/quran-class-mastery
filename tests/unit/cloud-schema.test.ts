import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Applies supabase/migrations to an in-process Postgres and runs the access
// checks from supabase/README.md. Supabase's own pieces (the anon and
// authenticated roles, auth.users, auth.uid()) are stubbed below; everything
// under test comes from the migration files unchanged.
//
// The migration runs as a role that is NOT a superuser but can bypass row
// level security, which is how Supabase's `postgres` role is set up.

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations');

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role project_owner nologin bypassrls;
  grant create on database postgres to project_owner;

  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, project_owner;
  grant references on auth.users to project_owner;
`;

const OWNER = '11111111-1111-4111-8111-111111111111';
const SECOND_OWNER = '22222222-2222-4222-8222-222222222222';
const STRANGER = '33333333-3333-4333-8333-333333333333';

const DENIED = '42501'; // insufficient privilege, including a failed row level security check
const DUPLICATE = '23505';
const CHECK_FAILED = '23514';

let db: PGlite;

type Who = { role: 'anon' } | { role: 'authenticated'; uid: string };

/** Run one statement the way the API would: as a role, with the caller's id in the request settings. */
async function as<T = Record<string, unknown>>(who: Who, sql: string, params: unknown[] = []): Promise<T[]> {
  const uid = who.role === 'authenticated' ? who.uid : '';
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
  await db.exec(`set role ${who.role}`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

async function codeOf(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
  return 'no error';
}

const user = (uid: string): Who => ({ role: 'authenticated', uid });

interface EventOverrides {
  id?: string;
  commandId?: string;
  ownerId?: string;
  rating?: string | null;
  unaided?: boolean;
  scored?: boolean;
}

function insertEvent(who: Who, o: EventOverrides = {}) {
  const columns = [
    'id', 'command_id', 'card_id', 'vocab_id', 'skill', 'task_type', 'outcome', 'rating',
    'unaided', 'scored', 'happened_at', 'study_date', 'timezone', 'active_ms', 'retention', 'pack_id',
  ];
  const values: unknown[] = [
    o.id ?? crypto.randomUUID(),
    o.commandId ?? `session-1:${crypto.randomUUID()}`,
    'word-1|recall', 'word-1', 'recall', 'flashcard', 'correct',
    o.rating === undefined ? 'good' : o.rating,
    o.unaided ?? true,
    o.scored ?? true,
    '2026-10-10T12:00:00Z', '2026-10-10', 'America/New_York', 4000, 0.9, 'synthetic-pack',
  ];
  if (o.ownerId) {
    columns.push('owner_id');
    values.push(o.ownerId);
  }
  const marks = values.map((_, i) => `$${i + 1}`).join(', ');
  return as(who, `insert into quran_mastery.review_events (${columns.join(', ')}) values (${marks}) returning owner_id`, values);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);

  const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort();
  expect(files.length).toBeGreaterThan(0);
  await db.exec('set role project_owner');
  for (const file of files) await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
  await db.exec('reset role');

  // What the project owner does by hand in the dashboard.
  await db.query('insert into auth.users (id) values ($1), ($2), ($3)', [OWNER, SECOND_OWNER, STRANGER]);
  await db.exec('set role project_owner');
  await db.query('insert into quran_mastery.owners (user_id) values ($1), ($2)', [OWNER, SECOND_OWNER]);
  await db.exec('reset role');
});

afterAll(async () => {
  await db.close();
});

describe('cloud schema: structure', () => {
  it('turns row level security on, and forces it, for every table', async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname like 'quran_mastery%' and c.relkind = 'r' order by 1`,
    );
    expect(rows.map((r) => r.relname)).toEqual(['owners', 'plans', 'review_events', 'study_days']);
    for (const row of rows) expect(row, row.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('has no function that runs with more rights than its caller', async () => {
    const { rows } = await db.query<{ name: string; definer: boolean }>(
      `select p.proname as name, p.prosecdef as definer
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname like 'quran_mastery%' order by 1`,
    );
    expect(rows).toEqual([
      { name: 'is_owner', definer: false },
      { name: 'keep_goal_met', definer: false },
    ]);
  });

  it('gives the anonymous role nothing at all', async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from information_schema.role_table_grants
        where table_schema like 'quran_mastery%' and grantee in ('anon', 'PUBLIC')`,
    );
    expect(rows[0].n).toBe(0);
    const { rows: schemas } = await db.query<{ name: string; usable: boolean }>(
      `select nspname as name, has_schema_privilege('anon', oid, 'usage') as usable
         from pg_namespace where nspname like 'quran_mastery%'`,
    );
    expect(schemas).toEqual([{ name: 'quran_mastery', usable: false }]);
  });

  it('never lets a signed-in user delete, or change a review event or plan', async () => {
    const { rows } = await db.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
        where table_schema = 'quran_mastery' and grantee = 'authenticated' order by 1, 2`,
    );
    expect(rows.map((r) => `${r.table_name}:${r.privilege_type}`)).toEqual([
      'owners:SELECT',
      'plans:INSERT', 'plans:SELECT',
      'review_events:INSERT', 'review_events:SELECT',
      'study_days:INSERT', 'study_days:SELECT', 'study_days:UPDATE',
    ]);
  });
});

describe('cloud schema: who can do what', () => {
  it('refuses a visitor with no session', async () => {
    expect(await codeOf(as({ role: 'anon' }, 'select * from quran_mastery.review_events'))).toBe(DENIED);
    expect(await codeOf(as({ role: 'anon' }, 'select quran_mastery.is_owner()'))).toBe(DENIED);
    expect(await codeOf(insertEvent({ role: 'anon' }))).toBe(DENIED);
  });

  it('answers "am I on the allowlist?" for the caller only', async () => {
    expect(await as(user(OWNER), 'select quran_mastery.is_owner() as ok')).toEqual([{ ok: true }]);
    expect(await as(user(STRANGER), 'select quran_mastery.is_owner() as ok')).toEqual([{ ok: false }]);
  });

  it('lets the owner add an event, stamped with their own id', async () => {
    const rows = await insertEvent(user(OWNER), { commandId: 'session-1:card-a' });
    expect(rows).toEqual([{ owner_id: OWNER }]);
  });

  it('refuses the same answer twice', async () => {
    expect(await codeOf(insertEvent(user(OWNER), { commandId: 'session-1:card-a' }))).toBe(DUPLICATE);
  });

  it("refuses an event filed under someone else's id", async () => {
    expect(await codeOf(insertEvent(user(OWNER), { ownerId: SECOND_OWNER }))).toBe(DENIED);
  });

  it('refuses changing or deleting an event', async () => {
    expect(await codeOf(as(user(OWNER), `update quran_mastery.review_events set rating = 'easy'`))).toBe(DENIED);
    expect(await codeOf(as(user(OWNER), 'delete from quran_mastery.review_events'))).toBe(DENIED);
  });

  it('gives a signed-in user who is not on the allowlist nothing', async () => {
    expect(await as(user(STRANGER), 'select * from quran_mastery.review_events')).toEqual([]);
    expect(await as(user(STRANGER), 'select * from quran_mastery.owners')).toEqual([]);
    expect(await codeOf(insertEvent(user(STRANGER)))).toBe(DENIED);
    expect(await codeOf(insertEvent(user(STRANGER), { ownerId: OWNER }))).toBe(DENIED);
  });

  it('does not let anyone add themselves to the allowlist', async () => {
    expect(await codeOf(as(user(STRANGER), 'insert into quran_mastery.owners (user_id) values ($1)', [STRANGER]))).toBe(DENIED);
    expect(await codeOf(as(user(OWNER), 'delete from quran_mastery.owners'))).toBe(DENIED);
  });

  it("keeps one owner's rows from another owner", async () => {
    expect(await as(user(SECOND_OWNER), 'select * from quran_mastery.review_events')).toEqual([]);
    expect(await as(user(SECOND_OWNER), 'select user_id from quran_mastery.owners')).toEqual([{ user_id: SECOND_OWNER }]);
    expect(await as(user(OWNER), 'select count(*)::int as n from quran_mastery.review_events')).toEqual([{ n: 1 }]);
  });

  it('refuses a rating that the attempt did not earn', async () => {
    expect(await codeOf(insertEvent(user(OWNER), { unaided: false, rating: 'good' }))).toBe(CHECK_FAILED);
    expect(await codeOf(insertEvent(user(OWNER), { scored: true, rating: null }))).toBe(CHECK_FAILED);
    expect(await codeOf(insertEvent(user(OWNER), { scored: false, rating: 'good' }))).toBe(CHECK_FAILED);
    expect(await insertEvent(user(OWNER), { unaided: false, rating: 'again' })).toHaveLength(1);
  });

  it('keeps plan versions append-only and per owner', async () => {
    const plan = `insert into quran_mastery.plans (id, version, effective_date, daily_minutes, weekdays, new_per_day)
                  values ($1, $2, '2026-10-10', 10, '{0,1,2,3,4,5,6}', 8)`;
    await as(user(OWNER), plan, [crypto.randomUUID(), 1]);
    expect(await codeOf(as(user(OWNER), plan, [crypto.randomUUID(), 1]))).toBe(DUPLICATE);
    expect(await codeOf(as(user(OWNER), 'update quran_mastery.plans set daily_minutes = 30'))).toBe(DENIED);
    expect(await as(user(SECOND_OWNER), 'select * from quran_mastery.plans')).toEqual([]);
  });

  it('does not let a met daily goal be cleared or lowered', async () => {
    await as(
      user(OWNER),
      `insert into quran_mastery.study_days (study_date, timezone, goal_minutes, planned_day, goal_met_at)
       values ('2026-10-10', 'America/New_York', 10, true, '2026-10-10T13:00:00Z')`,
    );
    await as(user(OWNER), `update quran_mastery.study_days set goal_met_at = null, goal_minutes = 30`);
    const [day] = await as<{ met: boolean; goal_minutes: number }>(
      user(OWNER),
      'select goal_met_at is not null as met, goal_minutes from quran_mastery.study_days',
    );
    expect(day).toEqual({ met: true, goal_minutes: 10 });
    expect(await as(user(SECOND_OWNER), 'update quran_mastery.study_days set planned_day = false returning study_date')).toEqual([]);
    expect(await codeOf(as(user(OWNER), 'update quran_mastery.study_days set owner_id = $1', [SECOND_OWNER]))).toBe(DENIED);
  });
});
