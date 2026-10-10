import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFakeCloud, type FakeCloud } from '../shared/fake-cloud';

// Applies supabase/migrations to an in-process Postgres and checks who can do
// what. See tests/shared/fake-cloud.ts for what is real and what is stubbed.

const CODE = 'A'.repeat(20) + 'b1-_'.repeat(6); // 44 characters, shaped like a real code
const OTHER_CODE = 'Z'.repeat(43);
const DENIED = '42501'; // insufficient privilege, including a failed row level security check
const DUPLICATE = '23505';
const CHECK_FAILED = '23514';
const BAD_REQUEST = '22023';

let cloud: FakeCloud;

async function codeOf(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
  return 'no error';
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

function event(n: number, extra: Record<string, unknown> = {}) {
  return {
    id: `event-${n}`,
    commandId: `session-1:item-${n}`,
    cardId: 'word-1|recall',
    vocabId: 'word-1',
    skill: 'recall',
    taskType: 'flashcard',
    outcome: 'correct',
    rating: 'good',
    scored: true,
    unaided: true,
    happenedAt: `2026-10-10T12:00:${String(n % 60).padStart(2, '0')}.000Z`,
    studyDate: '2026-10-10',
    timezone: 'America/New_York',
    activeMs: 4000,
    ...extra,
  };
}

beforeAll(async () => {
  cloud = await createFakeCloud();
});

afterAll(async () => {
  await cloud.close();
});

describe('cloud schema: structure', () => {
  it('turns row level security on, and forces it, for every table', async () => {
    const rows = await cloud.admin<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname like 'quran_mastery%' and c.relkind = 'r' order by 1`,
    );
    expect(rows.map((r) => r.relname)).toEqual(['owner_key', 'plans', 'review_events']);
    for (const row of rows) expect(row, row.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('has no function that runs with more rights than its caller', async () => {
    const rows = await cloud.admin<{ name: string; definer: boolean }>(
      `select p.proname as name, p.prosecdef as definer
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname like 'quran_mastery%' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual(['caller_key_hash', 'claim', 'is_owner', 'pull_events', 'pull_plans', 'push_events', 'push_plans', 'summary']);
    expect(rows.filter((r) => r.definer)).toEqual([]);
  });

  it('grants only reading and adding, and only to the role the app uses', async () => {
    const rows = await cloud.admin<{ grantee: string; table_name: string; privilege_type: string }>(
      `select grantee, table_name, privilege_type from information_schema.role_table_grants
        where table_schema = 'quran_mastery' and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1, 2, 3`,
    );
    expect(rows.map((r) => `${r.grantee} ${r.table_name}:${r.privilege_type}`)).toEqual([
      'anon owner_key:INSERT', 'anon owner_key:SELECT',
      'anon plans:INSERT', 'anon plans:SELECT',
      'anon review_events:INSERT', 'anon review_events:SELECT',
    ]);
  });
});

describe('cloud schema: before any device has turned sync on', () => {
  it('shows and accepts nothing without a code', async () => {
    expect(await cloud.call('summary', {}, null)).toEqual({ owner: false, events: 0, plans: 0, lastSeq: 0 });
    expect(await cloud.call('pull_events', { after_seq: 0, max_rows: 100 }, null)).toEqual([]);
    expect(await codeOf(cloud.call('push_events', { events: [event(1)] }, null))).toBe(DENIED);
    expect(await codeOf(cloud.call('claim', {}, null))).toBe(BAD_REQUEST);
    expect(await codeOf(cloud.call('claim', {}, 'too-short'))).toBe(BAD_REQUEST);
  });

  it('does not let a caller register a code they did not present', async () => {
    expect(await codeOf(cloud.asAnon(OTHER_CODE, 'insert into quran_mastery.owner_key (key_hash) values ($1)', [sha256(CODE)]))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(null, 'insert into quran_mastery.owner_key (key_hash) values ($1)', [sha256(CODE)]))).toBe(DENIED);
  });

  it('refuses writes that go around the functions too', async () => {
    const e = event(900);
    const direct = `insert into quran_mastery.review_events (id, command_id, happened_at, body) values ($1, $2, $3, $4)`;
    expect(await codeOf(cloud.asAnon(CODE, direct, [e.id, e.commandId, e.happenedAt, JSON.stringify(e)]))).toBe(DENIED);
  });
});

describe('cloud schema: one sync code', () => {
  it('lets the first device claim the single slot, and stores only a hash of the code', async () => {
    expect(await cloud.call('claim', {}, CODE)).toBe(true);
    expect(await cloud.call('claim', {}, CODE)).toBe(true);
    const rows = await cloud.admin<{ slot: number; key_hash: string }>('select slot, key_hash from quran_mastery.owner_key');
    expect(rows).toEqual([{ slot: 1, key_hash: sha256(CODE) }]);
    expect(JSON.stringify(rows)).not.toContain(CODE);
  });

  it('turns every other code away for good', async () => {
    expect(await cloud.call('claim', {}, OTHER_CODE)).toBe(false);
    expect(await codeOf(cloud.asAnon(OTHER_CODE, 'insert into quran_mastery.owner_key (key_hash) values ($1)', [sha256(OTHER_CODE)]))).toBe(DUPLICATE);
    expect(await codeOf(cloud.asAnon(OTHER_CODE, 'insert into quran_mastery.owner_key (slot, key_hash) values (2, $1)', [sha256(OTHER_CODE)]))).toBe(DENIED);
    expect(await cloud.call('summary', {}, OTHER_CODE)).toMatchObject({ owner: false });
    expect(await cloud.asAnon(OTHER_CODE, 'select * from quran_mastery.owner_key')).toEqual([]);
    expect(await cloud.asAnon(null, 'select * from quran_mastery.owner_key')).toEqual([]);
  });

  it('does not let the code be replaced or removed through the API', async () => {
    expect(await codeOf(cloud.asAnon(CODE, 'update quran_mastery.owner_key set key_hash = $1', [sha256(OTHER_CODE)]))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'delete from quran_mastery.owner_key'))).toBe(DENIED);
  });
});

describe('cloud schema: review events and plans', () => {
  it('stores each event once and hands them back in arrival order', async () => {
    expect(await cloud.call('push_events', { events: [event(1), event(2), event(3)] }, CODE)).toBe(3);
    expect(await cloud.call('push_events', { events: [event(2), event(3), event(4)] }, CODE)).toBe(1);
    // Same answer under a new id (a retried command) is still the same answer.
    expect(await cloud.call('push_events', { events: [{ ...event(4), id: 'event-4-again' }] }, CODE)).toBe(0);
    const all = (await cloud.call('pull_events', { after_seq: 0, max_rows: 100 }, CODE)) as { seq: number; body: { id: string; rating: string } }[];
    expect(all.map((r) => r.body.id)).toEqual(['event-1', 'event-2', 'event-3', 'event-4']);
    expect(all.map((r) => Number(r.seq))).toEqual([...all.map((r) => Number(r.seq))].sort((a, b) => a - b));
    expect(all[0].body.rating).toBe('good');
    const later = (await cloud.call('pull_events', { after_seq: Number(all[1].seq), max_rows: 1 }, CODE)) as { body: { id: string } }[];
    expect(later.map((r) => r.body.id)).toEqual(['event-3']);
    expect(await cloud.call('summary', {}, CODE)).toMatchObject({ owner: true, events: 4, plans: 0 });
  });

  it('shows the events to nobody else', async () => {
    expect(await cloud.call('pull_events', { after_seq: 0, max_rows: 100 }, OTHER_CODE)).toEqual([]);
    expect(await cloud.call('pull_events', { after_seq: 0, max_rows: 100 }, null)).toEqual([]);
    expect(await cloud.asAnon(OTHER_CODE, 'select * from quran_mastery.review_events')).toEqual([]);
    expect(await cloud.call('summary', {}, OTHER_CODE)).toEqual({ owner: false, events: 0, plans: 0, lastSeq: 0 });
    expect(await codeOf(cloud.call('push_events', { events: [event(50)] }, OTHER_CODE))).toBe(DENIED);
  });

  it('never changes or deletes a stored event, even for the owner', async () => {
    expect(await codeOf(cloud.asAnon(CODE, `update quran_mastery.review_events set body = body || '{"rating":"easy"}'`))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'delete from quran_mastery.review_events'))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'truncate quran_mastery.review_events'))).toBe(DENIED);
  });

  it('refuses a record whose label does not match its contents, and oversized batches', async () => {
    const e = event(60);
    const direct = `insert into quran_mastery.review_events (id, command_id, happened_at, body) values ($1, $2, $3, $4)`;
    expect(await codeOf(cloud.asAnon(CODE, direct, ['some-other-id', e.commandId, e.happenedAt, JSON.stringify(e)]))).toBe(CHECK_FAILED);
    expect(await codeOf(cloud.call('push_events', { events: [event(61, { padding: 'x'.repeat(20_000) })] }, CODE))).toBe(CHECK_FAILED);
    expect(await codeOf(cloud.call('push_events', { events: Array.from({ length: 501 }, (_, i) => event(1000 + i)) }, CODE))).toBe(BAD_REQUEST);
    expect(await codeOf(cloud.call('push_events', { events: { not: 'an array' } }, CODE))).toBe(BAD_REQUEST);
    expect(await cloud.call('summary', {}, CODE)).toMatchObject({ events: 4 });
  });

  it('keeps plan versions append-only and private', async () => {
    const plan = { id: 'plan-1', version: 1, effectiveDate: '2026-10-10', dailyMinutes: 10 };
    expect(await cloud.call('push_plans', { plans: [plan] }, CODE)).toBe(1);
    expect(await cloud.call('push_plans', { plans: [{ ...plan, dailyMinutes: 30 }] }, CODE)).toBe(0);
    expect(await cloud.call('pull_plans', {}, CODE)).toEqual([plan]);
    expect(await cloud.call('pull_plans', {}, OTHER_CODE)).toEqual([]);
    expect(await codeOf(cloud.call('push_plans', { plans: [plan] }, OTHER_CODE))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'delete from quran_mastery.plans'))).toBe(DENIED);
  });
});
