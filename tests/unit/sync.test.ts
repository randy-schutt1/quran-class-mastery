import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { planForDate } from '@/domain/streaks';
import { markOnScreen } from '@/lib/on-screen';
import type { SessionItem, SessionRow } from '@/domain/types';
import { exportBackup, inspectBackup, resetData, restoreBackup } from '@/services/backup';
import { CloudError, setCloudTransportForTest, type CloudTransport } from '@/services/cloud';
import { savePlan } from '@/services/plans';
import { startSession, submitAnswer } from '@/services/study';
import { currentSyncCode, linkDevice, looksLikeSyncCode, newSyncCode, SyncCodeRefusedError, syncNow, syncQuietly, syncStatus, turnOffSync, turnOnSync } from '@/services/sync';
import { clearMappingReview, mappingReviews, saveMappingReview, storedDecisions } from '@/services/translation';
import type { MappingReview } from '@/domain/alignment';
import { type AppDb, setDbForTest } from '@/storage/db';
import { CloudCallError, createFakeCloud, type FakeCloud } from '../shared/fake-cloud';
import { at, freshDb } from './fixtures';

// Two devices are two separate browser databases; `switchTo(device)` switches the
// app to one of them. The "cloud" is the real migration running on an
// in-process Postgres (tests/shared/fake-cloud.ts).

let cloud: FakeCloud;
let mac: AppDb;
let phone: AppDb;
let online = true;
let failAfterStoring = false;

const transport: CloudTransport = async (fn, args, code) => {
  if (!online) throw new CloudError('offline', 'The database could not be reached.');
  try {
    const result = await cloud.call(fn, args, code);
    if (failAfterStoring) {
      failAfterStoring = false;
      throw new CloudError('offline', 'The answer was lost on the way back.');
    }
    return result;
  } catch (error) {
    if (error instanceof CloudCallError) throw new CloudError(error.code === '42501' ? 'not-registered' : 'rejected', error.message, error.code);
    throw error;
  }
};

const switchTo = (device: AppDb) => setDbForTest(device);

/** Study `count` words in one session on the current device. */
async function study(device: AppDb, date: string, tag: string, count = 3, opts: { finish?: boolean; response?: string } = {}): Promise<SessionRow> {
  switchTo(device);
  const vocab = await device.vocab.orderBy('courseOrder').toArray();
  const items: SessionItem[] = vocab.slice(0, count).map((v, i) => ({ key: `k${i}`, cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'typed', reason: 'due', state: 'pending' }));
  let s = await startSession({ kind: 'daily', title: 'T', exam: false, items, budgetMinutes: 10, scope: null }, 'tab', at(date));
  const answers = opts.finish === false ? count - 1 : Number.POSITIVE_INFINITY;
  for (let n = 0; s.status === 'active' && n < answers; n += 1) {
    const now = at(date, `12:${String(n + 1).padStart(2, '0')}:00`);
    s = (await submitAnswer({ commandId: `${tag}-${date}-${n}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: 'tab', now, startedAt: new Date(now.getTime() - 9000), activeMs: 9000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good', response: opts.response })).session;
  }
  return s;
}

async function picture(device: AppDb) {
  const sort = <T,>(rows: T[], key: keyof T) => [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
  return {
    events: sort(await device.events.toArray(), 'id').map((e) => ({ ...e, response: null })),
    schedules: sort(await device.schedules.toArray(), 'cardId'),
    days: sort(await device.days.toArray(), 'studyDate').map((d) => ({ studyDate: d.studyDate, activeMs: d.activeMs, attempts: d.attempts, met: !!d.goalMetAt })),
  };
}

const cloudEvents = async () => (await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.review_events'))[0].n;

beforeAll(async () => {
  setCloudTransportForTest(transport);
});

afterAll(async () => {
  setCloudTransportForTest(null);
});

beforeEach(async () => {
  cloud = await createFakeCloud();
  online = true;
  failAfterStoring = false;
  ({ db: mac } = await freshDb({ lessons: 2, wordsPerLesson: 5, plan: { id: 'plan-mac' } }));
  ({ db: phone } = await freshDb({ lessons: 2, wordsPerLesson: 5, plan: { id: 'plan-phone' } }));
});

afterEach(async () => {
  await cloud.close();
});

describe('sync codes', () => {
  it('are long, random and shaped the way the database expects', () => {
    const a = newSyncCode();
    const b = newSyncCode();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(looksLikeSyncCode(` ${a}\n`)).toBe(true);
    expect(looksLikeSyncCode('password123')).toBe(false);
  });
});

describe('sync between two devices', () => {
  it('is off until a device turns it on, and says so', async () => {
    await study(mac, '2026-10-01', 'mac');
    expect(await syncStatus()).toMatchObject({ available: true, on: false, pending: 0, lastOkAt: null });
    expect(await syncNow()).toMatchObject({ ran: false });
    expect(await cloudEvents()).toBe(0);
  });

  it('carries the first device’s history to the second, which ends up with identical schedules', async () => {
    await study(mac, '2026-10-01', 'mac');
    await study(mac, '2026-10-03', 'mac');
    const code = await turnOnSync(at('2026-10-03', '13:00:00'));
    expect(await currentSyncCode()).toBe(code);
    expect(await syncStatus()).toMatchObject({ on: true, pending: 0, lastOkAt: at('2026-10-03', '13:00:00').toISOString(), lastError: null });
    expect(await cloudEvents()).toBe(await mac.events.count());

    switchTo(phone);
    expect(await phone.events.count()).toBe(0);
    const result = await linkDevice(code, at('2026-10-03', '14:00:00'));
    expect(result).toMatchObject({ ran: true, pushed: 0, pulled: 6, pending: 0, pullDeferred: false });
    expect(await picture(phone)).toEqual(await picture(mac));
    expect((await phone.plans.toArray()).map((p) => p.id).sort()).toEqual(['plan-mac', 'plan-phone']);
  });

  it('merges study done on both devices, in either order, without duplicates', async () => {
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    switchTo(phone);
    await linkDevice(code);
    await study(phone, '2026-10-02', 'phone');
    await study(mac, '2026-10-03', 'mac');

    switchTo(phone);
    expect(await syncStatus()).toMatchObject({ pending: 3 });
    expect(await syncNow()).toMatchObject({ pushed: 3, pulled: 0 });
    switchTo(mac);
    expect(await syncNow()).toMatchObject({ pushed: 3, pulled: 3 });
    switchTo(phone);
    expect(await syncNow()).toMatchObject({ pushed: 0, pulled: 3, pending: 0 });

    expect(await mac.events.count()).toBe(9);
    expect(await cloudEvents()).toBe(9);
    expect(await picture(phone)).toEqual(await picture(mac));
    // A second round changes nothing anywhere.
    switchTo(mac);
    expect(await syncNow()).toMatchObject({ pushed: 0, pulled: 0 });
    switchTo(phone);
    expect(await syncNow()).toMatchObject({ pushed: 0, pulled: 0 });
    expect(await cloudEvents()).toBe(9);
  });

  it('does not send what the learner typed', async () => {
    await study(mac, '2026-10-01', 'mac', 2, { response: 'what I typed' });
    expect((await mac.events.toArray()).some((e) => e.response === 'what I typed')).toBe(true);
    await turnOnSync();
    const stored = await cloud.admin<{ body: { response: unknown } }>('select body from quran_mastery.review_events');
    expect(stored).toHaveLength(2);
    expect(stored.every((r) => r.body.response === null)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain('what I typed');
    expect((await mac.events.toArray()).some((e) => e.response === 'what I typed')).toBe(true);
  });

  it('refuses a second, different code and leaves that device untouched', async () => {
    await study(mac, '2026-10-01', 'mac');
    await turnOnSync();
    switchTo(phone);
    await expect(turnOnSync()).rejects.toBeInstanceOf(SyncCodeRefusedError);
    await expect(linkDevice(newSyncCode())).rejects.toBeInstanceOf(SyncCodeRefusedError);
    await expect(linkDevice('not a code')).rejects.toThrow(/does not look like a sync code/);
    expect(await syncStatus()).toMatchObject({ on: false });
    expect(await phone.events.count()).toBe(0);
  });
});

describe('sync when things go wrong', () => {
  it('keeps answers on the device while offline, reports them as waiting, and sends them later', async () => {
    await study(mac, '2026-10-01', 'mac');
    await turnOnSync(at('2026-10-01', '13:00:00'));
    online = false;
    await study(mac, '2026-10-02', 'mac');
    switchTo(mac);
    await expect(syncNow(at('2026-10-02', '13:00:00'))).rejects.toMatchObject({ problem: 'offline' });
    expect(await syncQuietly()).toBeNull();
    const status = await syncStatus();
    expect(status).toMatchObject({ on: true, pending: 3, lastOkAt: at('2026-10-01', '13:00:00').toISOString() });
    expect(status.lastError).toMatchObject({ problem: 'offline' });
    expect(await mac.events.count()).toBe(6);
    expect(await cloudEvents()).toBe(3);

    online = true;
    expect(await syncNow(at('2026-10-02', '14:00:00'))).toMatchObject({ pushed: 3, pending: 0 });
    expect(await syncStatus()).toMatchObject({ pending: 0, lastError: null, lastOkAt: at('2026-10-02', '14:00:00').toISOString() });
    expect(await cloudEvents()).toBe(6);
  });

  it('does not duplicate answers when the reply to an upload is lost', async () => {
    await study(mac, '2026-10-01', 'mac');
    await turnOnSync();
    await study(mac, '2026-10-02', 'mac');
    switchTo(mac);
    failAfterStoring = true;
    await expect(syncNow()).rejects.toMatchObject({ problem: 'offline' });
    expect(await cloudEvents()).toBe(6);
    expect(await syncStatus()).toMatchObject({ pending: 3 });
    expect(await syncNow()).toMatchObject({ pushed: 3, pending: 0 });
    expect(await cloudEvents()).toBe(6);
  });

  it('waits for an open study session to finish before changing schedules under it', async () => {
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    switchTo(phone);
    await linkDevice(code);
    await study(mac, '2026-10-02', 'mac');
    switchTo(mac);
    await syncNow();

    const open = await study(phone, '2026-10-02', 'phone', 3, { finish: false });
    expect(open.status).toBe('active');
    const schedulesBefore = JSON.stringify((await picture(phone)).schedules);
    // A minute after its last answer the session is being worked in.
    expect(await syncNow(at('2026-10-02', '12:03:00'))).toMatchObject({ pushed: 2, pulled: 0, pullDeferred: true });
    expect(JSON.stringify((await picture(phone)).schedules)).toBe(schedulesBefore);

    const now = at('2026-10-02', '12:04:00');
    await submitAnswer({ commandId: 'phone-last', sessionId: open.id, itemKey: open.items[open.position].key, expectedRevision: open.revision, tabId: 'tab', now, startedAt: new Date(now.getTime() - 5000), activeMs: 5000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good' });
    expect(await syncNow(at('2026-10-02', '12:05:00'))).toMatchObject({ pushed: 1, pulled: 3, pullDeferred: false });
    switchTo(mac);
    await syncNow();
    expect(await picture(phone)).toEqual(await picture(mac));
  });

  it('a session left open and not touched for minutes no longer holds back what other devices did; one on screen still does', async () => {
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    switchTo(phone);
    await linkDevice(code);
    await study(mac, '2026-10-02', 'mac');
    switchTo(mac);
    await syncNow();

    const open = await study(phone, '2026-10-02', 'phone', 3, { finish: false });
    expect(open.status).toBe('active');
    // On screen in this page: it waits, however long ago the last heartbeat was.
    markOnScreen('session', true);
    try {
      expect(await syncNow(at('2026-10-03', '09:00:00'))).toMatchObject({ pullDeferred: true, pulled: 0 });
    } finally {
      markOnScreen('session', false);
    }
    // Left open on another screen, last touched the day before: what the Mac did arrives.
    expect(await syncNow(at('2026-10-03', '09:00:00'))).toMatchObject({ pullDeferred: false, pulled: 3 });
    expect((await phone.sessions.get(open.id))?.status).toBe('active');
    // The session can still be finished afterwards, against the schedules as they now stand.
    const now = at('2026-10-03', '09:05:00');
    const s = (await phone.sessions.get(open.id))!;
    await submitAnswer({ commandId: 'phone-later', sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: 'tab', now, startedAt: new Date(now.getTime() - 5000), activeMs: 5000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good' });
    await syncNow(at('2026-10-03', '09:10:00'));
    switchTo(mac);
    await syncNow();
    expect(await picture(phone)).toEqual(await picture(mac));
  });

  it('stops trusting a code the database no longer accepts, without losing local answers', async () => {
    await study(mac, '2026-10-01', 'mac');
    await turnOnSync();
    await cloud.admin('delete from quran_mastery.owner_key');
    await study(mac, '2026-10-02', 'mac');
    switchTo(mac);
    await expect(syncNow()).rejects.toMatchObject({ problem: 'not-registered' });
    expect((await syncStatus()).lastError).toMatchObject({ problem: 'not-registered' });
    expect(await mac.events.count()).toBe(6);
  });
});

describe('sync and the other data tools', () => {
  it('keeps the sync code out of backup files', async () => {
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    const backup = await exportBackup({ content: true, library: false });
    expect(backup.text).not.toContain(code);
    expect(backup.text).not.toContain('sync.code');
  });

  it('turning sync off keeps everything, here and in the cloud copy', async () => {
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    await turnOffSync();
    expect(await syncStatus()).toMatchObject({ on: false, pending: 0, lastOkAt: null });
    expect(await currentSyncCode()).toBeNull();
    expect(await mac.events.count()).toBe(3);
    expect(await cloudEvents()).toBe(3);
    // Linking again with the same code just carries on.
    expect(await linkDevice(code)).toMatchObject({ pushed: 3, pulled: 0, pending: 0 });
    expect(await cloudEvents()).toBe(3);
  });

  it('a reset unlinks the device instead of letting the next sync undo the reset', async () => {
    await study(mac, '2026-10-01', 'mac');
    await turnOnSync();
    await resetData({ progress: true, content: false, library: false });
    expect(await syncStatus()).toMatchObject({ on: false });
    expect(await syncNow()).toMatchObject({ ran: false });
    expect(await mac.events.count()).toBe(0);
    expect(await cloudEvents()).toBe(3);
  });

  it('after a backup restore, the next sync brings back what the restore removed', async () => {
    await study(mac, '2026-10-01', 'mac');
    const backup = await exportBackup({ content: false, library: false });
    const code = await turnOnSync();
    await study(mac, '2026-10-02', 'mac');
    switchTo(mac);
    await syncNow();
    expect(await cloudEvents()).toBe(6);

    await restoreBackup(await inspectBackup(backup.text), 'replace');
    expect(await mac.events.count()).toBe(3);
    // The restore puts back the backup's settings and plans; it does not touch the link.
    expect(await currentSyncCode()).toBe(code);
    expect(await syncNow()).toMatchObject({ pulled: 3 });
    expect(await mac.events.count()).toBe(6);
  });

  it('shares plan versions, and both devices choose the same one', async () => {
    switchTo(mac);
    const code = await turnOnSync();
    const current = (await mac.plans.toArray())[0];
    await savePlan({ ...current, dailyMinutes: 20 }, at('2026-10-05'));
    await syncNow();
    switchTo(phone);
    await linkDevice(code);
    switchTo(mac);
    await syncNow();
    const ids = async (device: AppDb) => (await device.plans.toArray()).map((p) => p.id).sort();
    expect(await ids(phone)).toEqual(await ids(mac));
    expect(await ids(mac)).toHaveLength(3);
    for (const date of ['2026-10-01', '2026-10-05', '2026-12-01']) {
      expect(planForDate(await phone.plans.toArray(), date)?.id, date).toBe(planForDate(await mac.plans.toArray(), date)?.id);
    }
    expect(planForDate(await phone.plans.toArray(), '2026-10-06')?.dailyMinutes).toBe(20);
  });
});

/** A decision about one link, as the review screen saves it. Ids and positions only. */
const decided = (n: number, at: string, extra: Partial<MappingReview> = {}): MappingReview => ({
  id: `2:255:${n}:word-${n}`,
  vocabId: `word-${n}`,
  exampleId: 'quran:2:255',
  segmentIndex: 0,
  token: n,
  status: 'reviewed',
  english: { start: 4, end: 9 },
  reviewedBy: 'owner',
  reviewedAt: at,
  translationVersion: '9.9',
  translationSha256: 'f'.repeat(64),
  ...extra,
});
const cloudDecisions = async () => (await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.link_decisions'))[0].n;
const standing = async (device: AppDb) => {
  switchTo(device);
  return (await mappingReviews()).map((d) => `${d.id} ${d.status}${d.glossMatch ? ` ${d.glossMatch}` : ''}`).sort();
};

describe('decisions about translation links', () => {
  it('stay on a device where sync is off, and are sent once it is turned on', async () => {
    switchTo(mac);
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    expect((await syncStatus()).pendingDecisions).toBe(0);
    expect(await syncQuietly()).toMatchObject({ ran: false });
    expect(await cloudDecisions()).toBe(0);
    await turnOnSync(at('2026-10-11'));
    expect(await cloudDecisions()).toBe(1);
    expect((await syncStatus()).pendingDecisions).toBe(0);
  });

  it('made on one device are there on the other, in both directions', async () => {
    switchTo(mac);
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    await saveMappingReview(decided(2, '2026-10-11T12:01:00.000Z', { glossMatch: 'divergent' }));
    const code = await turnOnSync(at('2026-10-11'));
    switchTo(phone);
    expect(await linkDevice(code, at('2026-10-11'))).toMatchObject({ decisionsPulled: 2, decisionsPushed: 0 });
    expect(await standing(phone)).toEqual(['2:255:1:word-1 reviewed', '2:255:2:word-2 reviewed divergent']);
    // The phone decides a third link; the Mac receives it.
    switchTo(phone);
    await saveMappingReview(decided(3, '2026-10-11T12:05:00.000Z', { status: 'rejected', english: null }));
    expect((await syncStatus()).pendingDecisions).toBe(1);
    expect(await syncNow(at('2026-10-11'))).toMatchObject({ decisionsPushed: 1, decisionsPulled: 0 });
    switchTo(mac);
    expect(await syncNow(at('2026-10-11'))).toMatchObject({ decisionsPulled: 1, decisionsPushed: 0 });
    expect(await standing(mac)).toEqual(await standing(phone));
    expect(await cloudDecisions()).toBe(3);
    // Nothing is sent or fetched twice.
    for (const device of [mac, phone]) {
      switchTo(device);
      expect(await syncNow(at('2026-10-11'))).toMatchObject({ decisionsPushed: 0, decisionsPulled: 0 });
      expect((await syncStatus()).pendingDecisions).toBe(0);
    }
  });

  it('for one link decided on both devices, the later decision stands on both', async () => {
    switchTo(mac);
    const code = await turnOnSync(at('2026-10-11'));
    switchTo(phone);
    await linkDevice(code, at('2026-10-11'));
    // Both decide the same link before either has synced: the phone later.
    switchTo(mac);
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    switchTo(phone);
    await saveMappingReview(decided(1, '2026-10-11T12:30:00.000Z', { status: 'rejected', english: null }));
    await syncNow(at('2026-10-11'));
    switchTo(mac);
    await syncNow(at('2026-10-11'));
    switchTo(phone);
    await syncNow(at('2026-10-11'));
    expect(await standing(mac)).toEqual(['2:255:1:word-1 rejected']);
    expect(await standing(phone)).toEqual(['2:255:1:word-1 rejected']);
    // The database keeps both decisions; nothing was overwritten there.
    expect(await cloudDecisions()).toBe(2);
    for (const device of [mac, phone]) {
      switchTo(device);
      expect((await syncStatus()).pendingDecisions).toBe(0);
    }
  });

  it('a decision taken back on one device is taken back on the other', async () => {
    switchTo(mac);
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    await saveMappingReview(decided(2, '2026-10-11T12:00:30.000Z'));
    const code = await turnOnSync(at('2026-10-11'));
    switchTo(phone);
    await linkDevice(code, at('2026-10-11'));
    expect((await standing(phone)).length).toBe(2);
    switchTo(mac);
    await clearMappingReview('2:255:1:word-1', new Date('2026-10-11T13:00:00.000Z'));
    expect(await standing(mac)).toEqual(['2:255:2:word-2 reviewed']);
    await syncNow(at('2026-10-11'));
    switchTo(phone);
    await syncNow(at('2026-10-11'));
    expect(await standing(phone)).toEqual(['2:255:2:word-2 reviewed']);
    // What was taken back is not in a backup either.
    const { text } = await exportBackup({ content: false, library: false }, at('2026-10-11'));
    expect((JSON.parse(text).data.mappingReviews as { id: string }[]).map((d) => d.id)).toEqual(['2:255:2:word-2']);
    // Decided again later, it stands again everywhere.
    await saveMappingReview(decided(1, '2026-10-11T14:00:00.000Z'));
    await syncNow(at('2026-10-11'));
    switchTo(mac);
    await syncNow(at('2026-10-11'));
    expect(await standing(mac)).toEqual(['2:255:1:word-1 reviewed', '2:255:2:word-2 reviewed']);
  });

  it('waits offline and is sent later; a lost reply does not store it twice', async () => {
    switchTo(mac);
    await turnOnSync(at('2026-10-11'));
    online = false;
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    expect(await syncQuietly()).toBeNull();
    expect((await syncStatus()).pendingDecisions).toBe(1);
    online = true;
    // The database stores it and the answer is lost on the way back.
    const real = transport;
    let lose = true;
    setCloudTransportForTest(async (fn, args, code) => {
      const result = await real(fn, args, code);
      if (fn === 'push_decisions' && lose) {
        lose = false;
        throw new CloudError('offline', 'The answer was lost on the way back.');
      }
      return result;
    });
    expect(await syncQuietly()).toBeNull();
    expect(await cloudDecisions()).toBe(1);
    expect((await syncStatus()).pendingDecisions).toBe(1);
    expect(await syncNow(at('2026-10-11'))).toMatchObject({ ran: true });
    expect(await cloudDecisions()).toBe(1);
    expect((await syncStatus()).pendingDecisions).toBe(0);
    setCloudTransportForTest(transport);
  });

  it('are not fetched under an open study session, like answers', async () => {
    switchTo(mac);
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    const code = await turnOnSync(at('2026-10-11'));
    await study(phone, '2026-10-11', 'phone', 3, { finish: false });
    switchTo(phone);
    expect(await linkDevice(code, at('2026-10-11'))).toMatchObject({ pullDeferred: true, decisionsPulled: 0 });
    expect(await standing(phone)).toEqual([]);
  });

  it('do not stop answers syncing when the database has no place for them yet', async () => {
    await study(mac, '2026-10-11', 'mac');
    switchTo(mac);
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    setCloudTransportForTest(async (fn, args, code) => {
      if (fn.endsWith('_decisions')) throw new CloudError('rejected', `Could not find the function quran_mastery.${fn}`, 'PGRST202');
      return transport(fn, args, code);
    });
    await turnOnSync(at('2026-10-11'));
    const status = await syncStatus();
    expect(status).toMatchObject({ on: true, pending: 0, lastError: null, pendingDecisions: 1 });
    expect(await cloudEvents()).toBe(3);
    // Once the database has caught up, the decision goes.
    setCloudTransportForTest(transport);
    expect(await syncNow(at('2026-10-11'))).toMatchObject({ decisionsPushed: 1 });
    expect(await cloudDecisions()).toBe(1);
  });

  it('ignores a record in the database that is not a decision, and still takes the ones that are', async () => {
    switchTo(mac);
    const code = await turnOnSync(at('2026-10-11'));
    const good = decided(1, '2026-10-11T12:00:00.000Z');
    const odd = { id: '2:255:9:word-9', status: 'reviewed', reviewedAt: '2026-10-11T12:00:01.000Z' };
    await cloud.call('push_decisions', { decisions: [odd, good] }, code);
    expect(await syncNow(at('2026-10-11'))).toMatchObject({ decisionsPulled: 1 });
    expect(await standing(mac)).toEqual(['2:255:1:word-1 reviewed']);
  });

  it('turning sync off keeps the decisions here and in the cloud copy; linking again sends nothing twice', async () => {
    switchTo(mac);
    await saveMappingReview(decided(1, '2026-10-11T12:00:00.000Z'));
    const code = await turnOnSync(at('2026-10-11'));
    await turnOffSync();
    expect((await storedDecisions()).length).toBe(1);
    expect(await cloudDecisions()).toBe(1);
    await saveMappingReview(decided(2, '2026-10-11T12:10:00.000Z'));
    await linkDevice(code, at('2026-10-11'));
    expect(await cloudDecisions()).toBe(2);
    expect(await standing(mac)).toEqual(['2:255:1:word-1 reviewed', '2:255:2:word-2 reviewed']);
    expect((await syncStatus()).pendingDecisions).toBe(0);
  });
});
