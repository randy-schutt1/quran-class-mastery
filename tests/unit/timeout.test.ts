import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SessionItem, SessionRow } from '@/domain/types';
import { CLOUD_TIMEOUT_MS, CloudError, cloudTimeout, deadline, DOWNLOAD_IDLE_MS, httpTransport, setCloudTimeoutForTest, setCloudTransportForTest } from '@/services/cloud';
import { httpFilesTransport } from '@/services/private-files';
import { startSession, submitAnswer } from '@/services/study';
import { syncIsRunning, syncNow, syncQuietly, syncStatus, turnOnSync } from '@/services/sync';
import { type AppDb, setDbForTest } from '@/storage/db';
import { CloudCallError, createFakeCloud, type FakeCloud } from '../shared/fake-cloud';
import { at, freshDb } from './fixtures';

// A request that is sent and never answered. Until 0.11.0 nothing gave it up,
// and the one-at-a-time guard on sync stayed held for as long as the page was
// open. These tests use the real HTTP transport with `fetch` replaced: it
// either passes the call to the stand-in database, or accepts it and never
// answers, the way a stalled connection does.

const CONFIG = { url: 'http://cloud.test', key: 'test-publishable-key' };
const LIMIT = 60;

let cloud: FakeCloud;
let device: AppDb;
/** 'ok': answer. 'stall': never answer. 'stall-after-storing': act on the call, then never answer. */
let mode: 'ok' | 'stall' | 'stall-after-storing' = 'ok';
let calls: { fn: string; aborted: () => boolean }[] = [];
const realFetch = globalThis.fetch;

/** Rejects when the request is cancelled, as fetch does; otherwise never settles. */
const never = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
  });

const fakeFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const fn = url.pathname.split('/').pop() as string;
  const signal = init?.signal;
  calls.push({ fn, aborted: () => !!signal?.aborted });
  if (mode === 'stall') return never(signal);
  const headers = new Headers(init?.headers);
  let body: unknown;
  let status = 200;
  try {
    body = await cloud.call(fn, JSON.parse(String(init?.body ?? '{}')), headers.get('x-qcm-key'));
  } catch (error) {
    if (!(error instanceof CloudCallError)) throw error;
    status = error.code === '42501' ? 401 : 400;
    body = { code: error.code, message: error.message };
  }
  if (mode === 'stall-after-storing' && fn === 'push_events') return never(signal);
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
};

async function study(date: string, tag: string, count = 3): Promise<SessionRow> {
  const vocab = await device.vocab.orderBy('courseOrder').toArray();
  const items: SessionItem[] = vocab.slice(0, count).map((v, i) => ({ key: `k${i}`, cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'typed', reason: 'due', state: 'pending' }));
  let s = await startSession({ kind: 'daily', title: 'T', exam: false, items, budgetMinutes: 10, scope: null }, 'tab', at(date));
  for (let n = 0; s.status === 'active'; n += 1) {
    const now = at(date, `12:${String(n + 1).padStart(2, '0')}:00`);
    s = (await submitAnswer({ commandId: `${tag}-${date}-${n}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: 'tab', now, startedAt: new Date(now.getTime() - 9000), activeMs: 9000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good' })).session;
  }
  return s;
}

const cloudEvents = async () => (await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.review_events'))[0].n;

beforeAll(() => {
  globalThis.fetch = fakeFetch;
  setCloudTransportForTest(httpTransport(CONFIG));
  setCloudTimeoutForTest(LIMIT);
});

afterAll(() => {
  globalThis.fetch = realFetch;
  setCloudTransportForTest(null);
  setCloudTimeoutForTest(null);
});

beforeEach(async () => {
  cloud = await createFakeCloud();
  mode = 'ok';
  calls = [];
  ({ db: device } = await freshDb({ lessons: 2, wordsPerLesson: 5 }));
  setDbForTest(device);
});

afterEach(async () => {
  await cloud.close();
});

describe('the limit itself', () => {
  it('is twenty seconds for a call and thirty of silence for a download, unless a test says otherwise', () => {
    setCloudTimeoutForTest(null);
    expect(cloudTimeout()).toBe(CLOUD_TIMEOUT_MS);
    expect(CLOUD_TIMEOUT_MS).toBe(20_000);
    expect(cloudTimeout(DOWNLOAD_IDLE_MS)).toBe(30_000);
    setCloudTimeoutForTest(LIMIT);
    expect(cloudTimeout()).toBe(LIMIT);
  });

  it('cancels when the time is up, not before, and not at all once cleared', async () => {
    const a = deadline(30);
    expect(a.signal.aborted).toBe(false);
    await new Promise((r) => setTimeout(r, 60));
    expect(a.signal.aborted).toBe(true);
    expect(a.expired()).toBe(true);

    const b = deadline(30);
    b.clear();
    await new Promise((r) => setTimeout(r, 60));
    expect(b.signal.aborted).toBe(false);
    expect(b.expired()).toBe(false);

    // Each sign of life starts the wait again.
    const c = deadline(50);
    for (let i = 0; i < 4; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
      c.touch();
    }
    expect(c.signal.aborted).toBe(false);
    c.clear();
  });
});

describe('a call that is never answered', () => {
  it('is given up as "not answered", and the request itself is cancelled', async () => {
    mode = 'stall';
    const started = Date.now();
    const error = await httpTransport(CONFIG)('summary', {}, 'x'.repeat(43)).catch((e) => e);
    expect(error).toBeInstanceOf(CloudError);
    expect(error).toMatchObject({ problem: 'timeout' });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(calls).toHaveLength(1);
    expect(calls[0].aborted()).toBe(true);
    // Nothing of the code is in what went wrong.
    expect(String((error as Error).message)).not.toContain('x'.repeat(10));
  });

  it('headers that arrive with a body that never does are given up too', async () => {
    globalThis.fetch = (async (_input, init) => new Response(new ReadableStream({ start(controller) { init?.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError'))); } }), { status: 200 })) as typeof fetch;
    try {
      await expect(httpTransport(CONFIG)('summary', {}, 'x'.repeat(43))).rejects.toMatchObject({ problem: 'timeout' });
    } finally {
      globalThis.fetch = fakeFetch;
    }
  });

  it('a connection that fails outright is still "could not be reached", not a timeout', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    try {
      await expect(httpTransport(CONFIG)('summary', {}, 'x'.repeat(43))).rejects.toMatchObject({ problem: 'offline' });
    } finally {
      globalThis.fetch = fakeFetch;
    }
  });
});

describe('sync with a database that stops answering', () => {
  it('lets go of its guard, says nothing is confirmed, and a later sync sends everything once', async () => {
    await study('2026-10-01', 'a');
    await turnOnSync(at('2026-10-01', '13:00:00'));
    expect(await cloudEvents()).toBe(3);
    await study('2026-10-02', 'b');

    mode = 'stall';
    const attempt = syncNow(at('2026-10-02', '13:00:00'));
    expect(syncIsRunning()).toBe(true);
    // Study goes on while the request hangs: saving an answer never waits for the database.
    await study('2026-10-02', 'c', 2);
    await expect(attempt).rejects.toMatchObject({ problem: 'timeout' });
    expect(syncIsRunning()).toBe(false);

    const stalled = await syncStatus();
    // Eight answers on the device. Three were confirmed yesterday; nothing since.
    expect(stalled).toMatchObject({ on: true, local: 8, pending: 5, lastOkAt: at('2026-10-01', '13:00:00').toISOString() });
    expect(stalled.lastError).toMatchObject({ problem: 'timeout', at: at('2026-10-02', '13:00:00').toISOString() });
    expect(await device.syncedEvents.count()).toBe(3);
    expect(await cloudEvents()).toBe(3);

    // The background sync fails the same way without throwing, and holds nothing either.
    expect(await syncQuietly()).toBeNull();
    expect(syncIsRunning()).toBe(false);

    mode = 'ok';
    expect(await syncNow(at('2026-10-02', '14:00:00'))).toMatchObject({ ran: true, pushed: 5, pending: 0 });
    expect(await syncStatus()).toMatchObject({ local: 8, pending: 0, lastError: null, lastOkAt: at('2026-10-02', '14:00:00').toISOString() });
    expect(await cloudEvents()).toBe(8);
    expect(await device.events.count()).toBe(8);
  });

  it('if the database stored the answers and the reply never came, they are still not called confirmed, and sending again stores nothing twice', async () => {
    await study('2026-10-01', 'a');
    await turnOnSync(at('2026-10-01', '13:00:00'));
    await study('2026-10-02', 'b');

    mode = 'stall-after-storing';
    await expect(syncNow(at('2026-10-02', '13:00:00'))).rejects.toMatchObject({ problem: 'timeout' });
    // They are in the database. This device was never told so, and does not claim it.
    expect(await cloudEvents()).toBe(6);
    expect(await syncStatus()).toMatchObject({ pending: 3, lastOkAt: at('2026-10-01', '13:00:00').toISOString() });
    expect(syncIsRunning()).toBe(false);

    mode = 'ok';
    expect(await syncNow(at('2026-10-02', '14:00:00'))).toMatchObject({ pushed: 3, pending: 0 });
    expect(await cloudEvents()).toBe(6);
    const ids = (await cloud.admin<{ id: string }>('select id from quran_mastery.review_events')).map((r) => r.id);
    expect(new Set(ids).size).toBe(6);
    expect(ids.sort()).toEqual((await device.events.toCollection().primaryKeys()).map(String).sort());
  });
});

describe('a download that stops arriving', () => {
  const code = 'c'.repeat(43);

  it('is given up after the silence limit, with what had arrived thrown away rather than kept as a file', async () => {
    let sent = 0;
    globalThis.fetch = (async (_input, init) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3]));
            sent = 3;
            init?.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
          },
        }),
        { status: 200 },
      )) as typeof fetch;
    try {
      const seen: number[] = [];
      const error = await httpFilesTransport(CONFIG)('files/a.bin', code, (n) => seen.push(n)).catch((e) => e);
      expect(error).toMatchObject({ problem: 'timeout' });
      expect(sent).toBe(3);
      expect(seen).toEqual([3]);
    } finally {
      globalThis.fetch = fakeFetch;
    }
  });

  it('a slow download that keeps arriving is not cut off, however long it takes in all', async () => {
    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream({
          async start(controller) {
            // Six pieces, each well inside the limit, together well over it.
            for (let i = 0; i < 6; i += 1) {
              await new Promise((r) => setTimeout(r, LIMIT / 2));
              controller.enqueue(new Uint8Array(4));
            }
            controller.close();
          },
        }),
        { status: 200 },
      )) as typeof fetch;
    try {
      const blob = await httpFilesTransport(CONFIG)('files/a.bin', code);
      expect(blob?.size).toBe(24);
    } finally {
      globalThis.fetch = fakeFetch;
    }
  });

  it('a storage that never answers at all is given up too', async () => {
    globalThis.fetch = ((_input, init) => never(init?.signal)) as typeof fetch;
    try {
      await expect(httpFilesTransport(CONFIG)('files/a.bin', code)).rejects.toMatchObject({ problem: 'timeout' });
    } finally {
      globalThis.fetch = fakeFetch;
    }
  });
});
