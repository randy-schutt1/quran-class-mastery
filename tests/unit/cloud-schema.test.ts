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
    expect(rows.map((r) => r.relname)).toEqual(['file_list', 'file_reader', 'link_decisions', 'owner_key', 'plans', 'review_events']);
    for (const row of rows) expect(row, row.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('has no function that runs with more rights than its caller', async () => {
    const rows = await cloud.admin<{ name: string; definer: boolean }>(
      `select p.proname as name, p.prosecdef as definer
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname like 'quran_mastery%' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual(['caller_key_hash', 'can_read_files', 'claim', 'files', 'is_owner', 'pull_decisions', 'pull_events', 'pull_plans', 'push_decisions', 'push_events', 'push_plans', 'summary']);
    expect(rows.filter((r) => r.definer)).toEqual([]);
  });

  it('grants only reading and adding, and only to the role the app uses', async () => {
    const rows = await cloud.admin<{ grantee: string; table_name: string; privilege_type: string }>(
      `select grantee, table_name, privilege_type from information_schema.role_table_grants
        where table_schema = 'quran_mastery' and grantee in ('anon', 'authenticated', 'PUBLIC') order by 1, 2, 3`,
    );
    expect(rows.map((r) => `${r.grantee} ${r.table_name}:${r.privilege_type}`)).toEqual([
      'anon file_list:SELECT',
      'anon file_reader:SELECT',
      'anon link_decisions:INSERT', 'anon link_decisions:SELECT',
      'anon owner_key:INSERT', 'anon owner_key:SELECT',
      'anon plans:INSERT', 'anon plans:SELECT',
      'anon review_events:INSERT', 'anon review_events:SELECT',
    ]);
  });

  it('lets nobody but the role the app uses call a function, the new ones included', async () => {
    const rows = await cloud.admin<{ name: string; grantee: string }>(
      `select p.proname as name, coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC') as grantee
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace, aclexplode(p.proacl) a
        where n.nspname = 'quran_mastery' and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner order by 1, 2`,
    );
    expect([...new Set(rows.map((r) => r.grantee))]).toEqual(['anon']);
    expect(rows.map((r) => r.name)).toEqual(['caller_key_hash', 'can_read_files', 'claim', 'files', 'is_owner', 'pull_decisions', 'pull_events', 'pull_plans', 'push_decisions', 'push_events', 'push_plans', 'summary']);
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

const decision = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `2:255:${n}:word-${n}`,
  vocabId: `word-${n}`,
  exampleId: 'quran:2:255',
  segmentIndex: 0,
  token: n,
  status: 'reviewed',
  english: { start: 4, end: 9 },
  reviewedBy: 'owner',
  reviewedAt: `2026-10-11T12:00:${String(n % 60).padStart(2, '0')}.000Z`,
  translationVersion: '1.1.2',
  translationSha256: 'f'.repeat(64),
  ...extra,
});

describe('cloud schema: decisions about translation links', () => {
  it('stores each decision once, keeps a later decision about the same link beside the first, and hands them back in arrival order', async () => {
    expect(await cloud.call('push_decisions', { decisions: [decision(1), decision(2)] }, CODE)).toBe(2);
    expect(await cloud.call('push_decisions', { decisions: [decision(2), decision(3)] }, CODE)).toBe(1);
    // The same link decided again later, and then undone: both are new rows.
    const again = decision(1, { status: 'rejected', english: null, reviewedAt: '2026-10-11T13:00:00.000Z' });
    const undone = { id: decision(2).id, status: 'cleared', reviewedAt: '2026-10-11T13:05:00.000Z' };
    expect(await cloud.call('push_decisions', { decisions: [again, undone] }, CODE)).toBe(2);
    const all = (await cloud.call('pull_decisions', { after_seq: 0, max_rows: 100 }, CODE)) as { seq: number; body: { id: string; status: string } }[];
    expect(all.map((r) => `${r.body.id} ${r.body.status}`)).toEqual(['2:255:1:word-1 reviewed', '2:255:2:word-2 reviewed', '2:255:3:word-3 reviewed', '2:255:1:word-1 rejected', '2:255:2:word-2 cleared']);
    const later = (await cloud.call('pull_decisions', { after_seq: Number(all[2].seq), max_rows: 1 }, CODE)) as { body: { status: string } }[];
    expect(later.map((r) => r.body.status)).toEqual(['rejected']);
  });

  it('shows them to nobody else and takes them from nobody else', async () => {
    expect(await cloud.call('pull_decisions', { after_seq: 0, max_rows: 100 }, OTHER_CODE)).toEqual([]);
    expect(await cloud.call('pull_decisions', { after_seq: 0, max_rows: 100 }, null)).toEqual([]);
    expect(await cloud.asAnon(OTHER_CODE, 'select * from quran_mastery.link_decisions')).toEqual([]);
    expect(await codeOf(cloud.call('push_decisions', { decisions: [decision(40)] }, OTHER_CODE))).toBe(DENIED);
    expect(await codeOf(cloud.call('push_decisions', { decisions: [decision(40)] }, null))).toBe(DENIED);
    const d = decision(41);
    const direct = `insert into quran_mastery.link_decisions (id, mapping_id, decided_at, body) values ($1, $2, $3, $4)`;
    expect(await codeOf(cloud.asAnon(OTHER_CODE, direct, [`${d.id}@${d.reviewedAt}`, d.id, d.reviewedAt, JSON.stringify(d)]))).toBe(DENIED);
  });

  it('never changes or deletes a stored decision, even for the owner', async () => {
    expect(await codeOf(cloud.asAnon(CODE, `update quran_mastery.link_decisions set body = body || '{"status":"rejected"}'`))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'delete from quran_mastery.link_decisions'))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'truncate quran_mastery.link_decisions'))).toBe(DENIED);
  });

  it('refuses a decision whose label does not match its contents, an unknown status, and oversized batches', async () => {
    const d = decision(50);
    const direct = `insert into quran_mastery.link_decisions (id, mapping_id, decided_at, body) values ($1, $2, $3, $4)`;
    expect(await codeOf(cloud.asAnon(CODE, direct, [`${d.id}@${d.reviewedAt}`, 'another-link', d.reviewedAt, JSON.stringify(d)]))).toBe(CHECK_FAILED);
    expect(await codeOf(cloud.asAnon(CODE, direct, ['made-up-id', d.id, d.reviewedAt, JSON.stringify(d)]))).toBe(CHECK_FAILED);
    expect(await codeOf(cloud.call('push_decisions', { decisions: [decision(51, { status: 'approved' })] }, CODE))).toBe(CHECK_FAILED);
    expect(await codeOf(cloud.call('push_decisions', { decisions: [decision(52, { note: 'x'.repeat(20_000) })] }, CODE))).toBe(CHECK_FAILED);
    expect(await codeOf(cloud.call('push_decisions', { decisions: Array.from({ length: 501 }, (_, i) => decision(1000 + i)) }, CODE))).toBe(BAD_REQUEST);
    expect(await codeOf(cloud.call('push_decisions', { decisions: { not: 'an array' } }, CODE))).toBe(BAD_REQUEST);
    expect((await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.link_decisions'))[0].n).toBe(5);
  });
});

describe('cloud schema: the private files', () => {
  const READER = 'R'.repeat(43);
  const BUCKET = 'quran-mastery';
  const files = (code: string | null, bucket = BUCKET) => cloud.asAnon<{ name: string }>(code, 'select name from storage.objects where bucket_id = $1 order by name', [bucket]);

  it('makes one private bucket and leaves the others alone', async () => {
    expect(await cloud.admin('select id, public from storage.buckets')).toEqual([{ id: BUCKET, public: false }]);
    // Another app's bucket, with a file in it, as the project owner would have made it.
    await cloud.admin(`insert into storage.buckets (id, name) values ('another-app', 'another-app')`);
    await cloud.admin(`insert into storage.objects (bucket_id, name) values ('another-app', 'theirs.pdf'), ($1, 'v1/manifest.json'), ($1, 'v1/pdf/workbook')`, [BUCKET]);
    const rules = await cloud.admin<{ policyname: string; cmd: string; roles: string }>(`select policyname, cmd, roles::text from pg_policies where schemaname = 'storage'`);
    expect(rules).toEqual([{ policyname: 'quran_mastery_files_read', cmd: 'SELECT', roles: '{anon}' }]);
  });

  it('hands the files to the sync code and to nobody else', async () => {
    expect((await files(CODE)).map((f) => f.name)).toEqual(['v1/manifest.json', 'v1/pdf/workbook']);
    expect(await files(OTHER_CODE)).toEqual([]);
    expect(await files(null)).toEqual([]);
    expect(await files('too-short')).toEqual([]);
    expect(await cloud.call('can_read_files', {}, CODE)).toBe(true);
    expect(await cloud.call('can_read_files', {}, OTHER_CODE)).toBe(false);
    expect(await cloud.call('can_read_files', {}, null)).toBe(false);
  });

  it('says what is there only to a caller who may read it, and takes the list from nobody through the API', async () => {
    expect(await cloud.call('files', {}, CODE)).toEqual({ allowed: true, list: null });
    const list = { format: 'qcm-private-files', version: 1, pdfs: [] };
    expect(await codeOf(cloud.asAnon(CODE, 'insert into quran_mastery.file_list (body) values ($1)', [JSON.stringify(list)]))).toBe(DENIED);
    await cloud.admin('insert into quran_mastery.file_list (body) values ($1)', [JSON.stringify(list)]);
    expect(await cloud.call('files', {}, CODE)).toEqual({ allowed: true, list });
    expect(await cloud.call('files', {}, OTHER_CODE)).toEqual({ allowed: false, list: null });
    expect(await cloud.call('files', {}, null)).toEqual({ allowed: false, list: null });
    expect(await cloud.asAnon(OTHER_CODE, 'select * from quran_mastery.file_list')).toEqual([]);
    expect(await codeOf(cloud.asAnon(CODE, `update quran_mastery.file_list set body = '{}'`))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'delete from quran_mastery.file_list'))).toBe(DENIED);
    expect(await codeOf(cloud.admin(`insert into quran_mastery.file_list (slot, body) values (2, '{}')`))).toBe(CHECK_FAILED);
  });

  it('gives the sync code nothing in another app’s bucket', async () => {
    expect(await files(CODE, 'another-app')).toEqual([]);
    expect(await cloud.asAnon(CODE, 'select name from storage.objects')).toHaveLength(2);
  });

  it('lets nothing be added, changed or removed through the API, with or without the code', async () => {
    expect(await codeOf(cloud.asAnon(CODE, `insert into storage.objects (bucket_id, name) values ($1, 'v1/extra')`, [BUCKET]))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, `update storage.objects set name = 'gone'`))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'delete from storage.objects'))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(null, `insert into storage.buckets (id, name) values ('mine', 'mine')`))).toBe(DENIED);
  });

  it('has room for one files-only code, which only the project owner can register', async () => {
    expect(await codeOf(cloud.asAnon(READER, 'insert into quran_mastery.file_reader (key_hash) values ($1)', [sha256(READER)]))).toBe(DENIED);
    expect(await codeOf(cloud.asAnon(CODE, 'insert into quran_mastery.file_reader (key_hash) values ($1)', [sha256(READER)]))).toBe(DENIED);
    expect(await files(READER)).toEqual([]);
    await cloud.admin('insert into quran_mastery.file_reader (key_hash) values ($1)', [sha256(READER)]);
    expect(await codeOf(cloud.admin('insert into quran_mastery.file_reader (slot, key_hash) values (2, $1)', [sha256(OTHER_CODE)]))).toBe(CHECK_FAILED);
    expect((await files(READER)).map((f) => f.name)).toEqual(['v1/manifest.json', 'v1/pdf/workbook']);
    expect(await cloud.call('can_read_files', {}, READER)).toBe(true);
    expect(await cloud.call('files', {}, READER)).toMatchObject({ allowed: true, list: { format: 'qcm-private-files' } });
  });

  it('gives the files-only code the files and nothing else', async () => {
    expect(await cloud.call('summary', {}, READER)).toEqual({ owner: false, events: 0, plans: 0, lastSeq: 0 });
    expect(await cloud.call('pull_events', { after_seq: 0, max_rows: 100 }, READER)).toEqual([]);
    expect(await cloud.call('pull_plans', {}, READER)).toEqual([]);
    expect(await cloud.call('pull_decisions', { after_seq: 0, max_rows: 100 }, READER)).toEqual([]);
    expect(await codeOf(cloud.call('push_events', { events: [event(70)] }, READER))).toBe(DENIED);
    expect(await codeOf(cloud.call('push_decisions', { decisions: [decision(70)] }, READER))).toBe(DENIED);
    expect(await cloud.call('claim', {}, READER)).toBe(false);
    expect(await files(READER, 'another-app')).toEqual([]);
    // It cannot be read back, replaced or removed through the API; its hash is all that is stored.
    expect(await cloud.asAnon(CODE, 'select * from quran_mastery.file_reader')).toEqual([]);
    expect(await codeOf(cloud.asAnon(READER, 'delete from quran_mastery.file_reader'))).toBe(DENIED);
    expect(JSON.stringify(await cloud.admin('select * from quran_mastery.file_reader'))).not.toContain(READER);
  });
});
