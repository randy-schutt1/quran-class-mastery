import { createHash, pbkdf2Sync } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SessionItem, SessionRow } from '@/domain/types';
import { markOnScreen } from '@/lib/on-screen';
import { hashOfKey, keyFromPassphrase, passphraseProblem, tidyPassphrase } from '@/lib/passphrase';
import { exportBackup, inspectBackup, resetData, restoreBackup } from '@/services/backup';
import { completeOnboarding, defaultProfile } from '@/services/bootstrap';
import { CloudError, setCloudTransportForTest, type CloudTransport } from '@/services/cloud';
import { markMilestonesSeen, refreshMilestones, saveAnnotation, saveProfile, saveSettings, unlockLesson } from '@/services/plans';
import { localDocs, unsentDocs } from '@/services/profile-docs';
import { startSession, submitAnswer } from '@/services/study';
import { currentSyncCode, linkDevice, openProfile, PassphraseRefusedError, setPassphrase, startProfile, SyncCodeRefusedError, syncNow, syncStatus, turnOffSync, turnOnSync, WeakPassphraseError } from '@/services/sync';
import { type AppDb, setDbForTest } from '@/storage/db';
import { CloudCallError, createFakeCloud, type FakeCloud } from '../shared/fake-cloud';
import { at, freshDb } from './fixtures';

// The owner's profile: opened with a passphrase, and carrying settings, set-up
// choices, notes and milestones as well as answers. Two devices are two
// separate browser databases; the "cloud" is the real migrations running on an
// in-process Postgres (tests/shared/fake-cloud.ts).

// Invented passphrases. Each is long enough to be accepted as a new one.
const PHRASE = 'seven quiet lamps in the window';
const OTHER_PHRASE = 'a ladder left against the orchard wall';

let cloud: FakeCloud;
let mac: AppDb;
let phone: AppDb;
let online = true;
/** Functions the stand-in database pretends not to have, to act as one that is older than profiles. */
let missing: string[] = [];

const transport: CloudTransport = async (fn, args, code) => {
  if (!online) throw new CloudError('offline', 'The database could not be reached.');
  if (missing.includes(fn)) throw new CloudError('rejected', `Could not find the function quran_mastery.${fn}`, 'PGRST202');
  try {
    return await cloud.call(fn, args, code);
  } catch (error) {
    if (error instanceof CloudCallError) throw new CloudError(error.code === '42501' ? 'not-registered' : 'rejected', error.message, error.code);
    throw error;
  }
};

const switchTo = (device: AppDb) => setDbForTest(device);
const PROFILE_FUNCTIONS = ['set_passphrase', 'push_docs', 'pull_docs', 'profile_state'];

async function study(device: AppDb, date: string, tag: string, count = 3, finish = true): Promise<SessionRow> {
  switchTo(device);
  const vocab = await device.vocab.orderBy('courseOrder').toArray();
  const items: SessionItem[] = vocab.slice(0, count).map((v, i) => ({ key: `k${i}`, cardId: `${v.id}|recall`, vocabId: v.id, skill: 'recall', taskType: 'typed', reason: 'due', state: 'pending' }));
  let s = await startSession({ kind: 'daily', title: 'T', exam: false, items, budgetMinutes: 10, scope: null }, 'tab', at(date));
  for (let n = 0; s.status === 'active' && n < (finish ? count : count - 1); n += 1) {
    const now = at(date, `12:${String(n + 1).padStart(2, '0')}:00`);
    s = (await submitAnswer({ commandId: `${tag}-${date}-${n}`, sessionId: s.id, itemKey: s.items[s.position].key, expectedRevision: s.revision, tabId: 'tab', now, startedAt: new Date(now.getTime() - 9000), activeMs: 9000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good' })).session;
  }
  return s;
}

const eventIds = async (device: AppDb) => ((await device.events.toCollection().primaryKeys()) as string[]).sort();
const cloudDocs = async () => (await cloud.admin<{ id: string; body: Record<string, unknown> }>('select id, body from quran_mastery.profile_docs order by id'));
const cloudDoc = async (id: string) => (await cloudDocs()).find((d) => d.id === id)?.body;
const settingsOf = async (device: AppDb) => (await device.settings.get('local'))!;
const profileOf = async (device: AppDb) => (await device.profile.get('local'))!;
/** Sync this device, at a time of the test's choosing. */
const sync = (device: AppDb, when = new Date()) => {
  switchTo(device);
  return syncNow(when);
};

beforeAll(() => setCloudTransportForTest(transport));
afterAll(() => setCloudTransportForTest(null));

beforeEach(async () => {
  cloud = await createFakeCloud();
  online = true;
  missing = [];
  ({ db: mac } = await freshDb({ lessons: 2, wordsPerLesson: 5, plan: { id: 'plan-mac' } }));
  ({ db: phone } = await freshDb({ lessons: 2, wordsPerLesson: 5, plan: { id: 'plan-phone' } }));
});

afterEach(async () => {
  await cloud.close();
});

describe('a passphrase', () => {
  it('counts the same however it is typed: capitals, quote marks and spacing do not matter', async () => {
    const curly = String.fromCodePoint(0x2019);
    expect(tidyPassphrase('  Seven  quiet\tLAMPS in the window ')).toBe(PHRASE);
    expect(tidyPassphrase(`the baker${curly}s dozen`)).toBe("the baker's dozen");
    expect(await keyFromPassphrase('  Seven  quiet LAMPS in the window')).toBe(await keyFromPassphrase(PHRASE));
    expect(await keyFromPassphrase(OTHER_PHRASE)).not.toBe(await keyFromPassphrase(PHRASE));
  });

  it('is refused as a new one when it is short enough to guess, and says why', () => {
    expect(passphraseProblem('')).toBe('Type a passphrase.');
    expect(passphraseProblem('quran')).toMatch(/four words, or 20 characters/);
    expect(passphraseProblem('one two three')).toBe('Use at least four words.');
    expect(passphraseProblem('go go go go go')).toBe('Use different words, not the same one repeated.');
    expect(passphraseProblem('a b c d e')).toBe('Make it at least 16 characters long.');
    expect(passphraseProblem('aaaaaaaaaaaaaaaaaaaaaaaa')).toMatch(/four words, or 20 characters/);
    expect(passphraseProblem(PHRASE)).toBeNull();
    expect(passphraseProblem('k7Tq-2mVx9-Lp4zR-8nWc')).toBeNull();
  });

  it('becomes a key shaped like a sync code, by 600,000 rounds of PBKDF2, and only its SHA-256 is what the database stores', async () => {
    const key = await keyFromPassphrase(PHRASE);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(key).toBe(pbkdf2Sync(PHRASE, 'quran-class-mastery/profile/v1', 600_000, 32, 'sha256').toString('base64url'));
    expect(await hashOfKey(key)).toBe(createHash('sha256').update(key).digest('hex'));
  });
});

describe('opening the profile with a passphrase', () => {
  it('starts on the first device and opens on the second, with the history and nothing typed but the passphrase', async () => {
    await study(mac, '2026-10-01', 'mac');
    await study(mac, '2026-10-03', 'mac');
    const started = await startProfile(PHRASE, at('2026-10-03', '13:00:00'));
    expect(started).toMatchObject({ ran: true, pushed: 6 });
    expect(await syncStatus()).toMatchObject({ on: true, pending: 0, pendingDocs: 0, passphrase: true, via: 'passphrase' });
    // Neither the passphrase nor the key is in the database: a hash of the key is.
    const stored = JSON.stringify([await cloud.admin('select * from quran_mastery.owner_key'), await cloud.admin('select * from quran_mastery.passphrase_keys')]);
    expect(stored).not.toContain(PHRASE);
    expect(stored).not.toContain(await keyFromPassphrase(PHRASE));
    expect(stored).toContain(await hashOfKey(await keyFromPassphrase(PHRASE)));

    switchTo(phone);
    expect(await phone.events.count()).toBe(0);
    const opened = await openProfile('Seven quiet lamps  in the window', at('2026-10-03', '14:00:00'));
    expect(opened).toMatchObject({ ran: true, pushed: 0, pulled: 6, pending: 0 });
    expect(await eventIds(phone)).toEqual(await eventIds(mac));
    expect((await phone.schedules.toArray()).map((s) => s.cardId).sort()).toEqual((await mac.schedules.toArray()).map((s) => s.cardId).sort());
    expect(await syncStatus()).toMatchObject({ on: true, passphrase: true });
  });

  it('adds what a device already had to the profile instead of replacing either', async () => {
    await study(mac, '2026-10-01', 'mac');
    await startProfile(PHRASE);
    await study(phone, '2026-10-02', 'phone', 4);
    expect(await openProfile(PHRASE)).toMatchObject({ pushed: 4, pulled: 3 });
    expect((await eventIds(phone)).length).toBe(7);
    await sync(mac);
    expect(await eventIds(mac)).toEqual(await eventIds(phone));
  });

  it('turns a wrong passphrase away and leaves the device as it was', async () => {
    await study(mac, '2026-10-01', 'mac');
    await startProfile(PHRASE);
    await study(phone, '2026-10-02', 'phone');
    await expect(openProfile(OTHER_PHRASE)).rejects.toBeInstanceOf(PassphraseRefusedError);
    await expect(openProfile('seven')).rejects.toBeInstanceOf(PassphraseRefusedError);
    expect(await syncStatus()).toMatchObject({ on: false, pending: 0 });
    expect(await currentSyncCode()).toBeNull();
    expect((await eventIds(phone)).length).toBe(3);
    expect((await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.review_events'))[0].n).toBe(3);
  });

  it('opens nothing when no profile exists, and creates nothing by trying', async () => {
    switchTo(phone);
    await expect(openProfile(PHRASE)).rejects.toBeInstanceOf(PassphraseRefusedError);
    expect(await cloud.admin('select * from quran_mastery.owner_key')).toEqual([]);
  });

  it('does not start a profile with a passphrase that is easy to guess, or a second profile beside the first', async () => {
    switchTo(mac);
    await expect(startProfile('quran')).rejects.toBeInstanceOf(WeakPassphraseError);
    expect(await cloud.admin('select * from quran_mastery.owner_key')).toEqual([]);
    await startProfile(PHRASE);
    switchTo(phone);
    await expect(startProfile(OTHER_PHRASE)).rejects.toBeInstanceOf(SyncCodeRefusedError);
    expect(await syncStatus()).toMatchObject({ on: false });
  });

  it('is added to a profile that began with a sync code, and then opens it on another device', async () => {
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    expect(await syncStatus()).toMatchObject({ on: true, passphrase: false, holdsCode: true, via: 'code' });
    await expect(setPassphrase('too short')).rejects.toBeInstanceOf(WeakPassphraseError);
    await setPassphrase(PHRASE);
    expect(await syncStatus()).toMatchObject({ passphrase: true, holdsCode: true });
    // The device that holds the sync code keeps it.
    expect(await currentSyncCode()).toBe(code);

    switchTo(phone);
    expect(await openProfile(PHRASE)).toMatchObject({ pulled: 3 });
    expect(await syncStatus()).toMatchObject({ on: true, passphrase: true, holdsCode: false, via: 'passphrase' });
    expect(await currentSyncCode()).toBe(await keyFromPassphrase(PHRASE));
  });

  it('can be changed from a device that came in by it: that device carries on, the old one stops opening anything, the sync code is untouched', async () => {
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    await setPassphrase(PHRASE);
    switchTo(phone);
    await openProfile(PHRASE);

    await setPassphrase(OTHER_PHRASE);
    expect(await currentSyncCode()).toBe(await keyFromPassphrase(OTHER_PHRASE));
    await study(phone, '2026-10-02', 'phone');
    expect(await sync(phone)).toMatchObject({ ran: true, pushed: 3, pending: 0 });

    // The sync code still opens the profile, and that device sees what the phone just did.
    expect(await sync(mac)).toMatchObject({ ran: true, pulled: 3 });
    switchTo(mac);
    expect(await currentSyncCode()).toBe(code);

    // The old passphrase opens nothing on a third device.
    const { db: tablet } = await freshDb({ lessons: 2, wordsPerLesson: 5 });
    switchTo(tablet);
    await expect(openProfile(PHRASE)).rejects.toBeInstanceOf(PassphraseRefusedError);
    expect(await openProfile(OTHER_PHRASE)).toMatchObject({ pulled: 6 });
  });

  it('with a database that is older than profiles, answers still sync and the passphrase is reported as not there yet', async () => {
    missing = PROFILE_FUNCTIONS;
    await study(mac, '2026-10-01', 'mac');
    const code = await turnOnSync();
    await saveSettings({ theme: 'dark' });
    expect(await syncNow()).toMatchObject({ ran: true, pending: 0, docsPushed: 0 });
    expect(await syncStatus()).toMatchObject({ on: true, passphrase: null, holdsCode: null, lastError: null });
    await expect(setPassphrase(PHRASE)).rejects.toMatchObject({ code: 'PGRST202' });
    switchTo(phone);
    expect(await linkDevice(code)).toMatchObject({ pulled: 3 });
    // The database is brought up to date: what was waiting goes, with nothing else to do.
    missing = [];
    expect(await sync(mac)).toMatchObject({ docsPushed: expect.any(Number) });
    expect(await cloudDoc('settings')).toMatchObject({ theme: 'dark' });
    switchTo(mac);
    expect(await syncStatus()).toMatchObject({ passphrase: false, holdsCode: true, pendingDocs: 0 });
  });
});

describe('the rest of the profile travels too', () => {
  /** Mac starts the profile and the phone opens it; both are in step before the test begins. */
  async function bothOpen(): Promise<void> {
    switchTo(mac);
    await startProfile(PHRASE, at('2026-10-02'));
    switchTo(phone);
    await openProfile(PHRASE, at('2026-10-02', '12:01:00'));
  }

  it('a device that opens the profile takes its settings and choices, and is not asked to set up again', async () => {
    const { db: fresh } = await freshDb({ lessons: 2, wordsPerLesson: 5, profile: { onboardedAt: null, readingComfort: 'slow', enabledSkills: ['recall', 'context'] } });
    switchTo(mac);
    await completeOnboarding({ readingComfort: 'new', skills: ['produce'], dailyMinutes: 15, timezone: 'Europe/London' }, at('2026-10-01'));
    await saveSettings({ theme: 'dark', hintsEnabled: false, batchSize: 4 }, at('2026-10-01', '12:05:00'));
    await startProfile(PHRASE, at('2026-10-02'));
    expect((await cloudDocs()).map((d) => d.id)).toEqual(['profile', 'settings']);

    switchTo(fresh);
    expect((await profileOf(fresh)).onboardedAt).toBeNull();
    expect(await openProfile(PHRASE, at('2026-10-02', '13:00:00'))).toMatchObject({ docsPulled: 2, docsPushed: 0 });
    expect(await profileOf(fresh)).toMatchObject({ readingComfort: 'new', enabledSkills: ['recall', 'produce'], timezone: 'Europe/London', onboardedAt: at('2026-10-01').toISOString() });
    expect(await settingsOf(fresh)).toMatchObject({ theme: 'dark', hintsEnabled: false, batchSize: 4, arabicScale: 1.2 });
  });

  it('defaults that nobody chose never replace what the profile holds', async () => {
    // The phone was set up by skipping past the choices, after the Mac's were made.
    switchTo(mac);
    await saveProfile({ readingComfort: 'new' }, at('2026-10-01'));
    await saveSettings({ theme: 'dark' }, at('2026-10-01'));
    await startProfile(PHRASE, at('2026-10-02'));
    const { db: fresh } = await freshDb({ lessons: 2, wordsPerLesson: 5, profile: { onboardedAt: null } });
    switchTo(fresh);
    await completeOnboarding(null, at('2026-10-05'));
    await openProfile(PHRASE, at('2026-10-05', '12:10:00'));
    expect(await profileOf(fresh)).toMatchObject({ readingComfort: 'new' });
    expect(await settingsOf(fresh)).toMatchObject({ theme: 'dark' });
    expect(await cloudDoc('profile')).toMatchObject({ readingComfort: 'new' });
    expect(await cloudDoc('settings')).toMatchObject({ theme: 'dark' });
  });

  it('a setting changed on one device is changed on the other, and where the Words list was left is not sent', async () => {
    await bothOpen();
    switchTo(phone);
    await saveSettings({ showXp: false, arabicInput: 'tiles', wordsList: { query: 'abc', part: '', lesson: '', stage: '', favorites: false, sort: 'course' } as never }, at('2026-10-03'));
    expect(await sync(phone)).toMatchObject({ docsPushed: 1 });
    expect(await sync(mac)).toMatchObject({ docsPulled: 1 });
    expect(await settingsOf(mac)).toMatchObject({ showXp: false, arabicInput: 'tiles', wordsList: null });
    expect(Object.keys((await cloudDoc('settings')) ?? {})).not.toContain('wordsList');
    // Leaving the list somewhere else is not a change to the profile.
    switchTo(phone);
    await saveSettings({ wordsList: null }, at('2026-10-04'));
    expect(await unsentDocs()).toEqual([]);
  });

  it('for a setting changed on both devices, the later change stands on both', async () => {
    await bothOpen();
    switchTo(mac);
    await saveSettings({ batchSize: 3 }, at('2026-10-03', '09:00:00'));
    switchTo(phone);
    await saveSettings({ batchSize: 7 }, at('2026-10-03', '10:00:00'));
    // The earlier one arrives last.
    await sync(phone);
    await sync(mac);
    await sync(phone);
    expect((await settingsOf(mac)).batchSize).toBe(7);
    expect((await settingsOf(phone)).batchSize).toBe(7);
    expect(await cloudDoc('settings')).toMatchObject({ batchSize: 7 });
  });

  it('notes and favourites go both ways, and for one word the newer stands', async () => {
    await bothOpen();
    const [a, b, c] = (await mac.vocab.orderBy('courseOrder').toArray()).map((v) => v.id);
    switchTo(mac);
    await saveAnnotation(a, { favorite: true, note: 'from the mac', acceptedAnswers: ['an older wording'] }, at('2026-10-03', '09:00:00'));
    await saveAnnotation(c, { mnemonic: 'mac reminder' }, at('2026-10-03', '09:00:00'));
    switchTo(phone);
    await saveAnnotation(b, { transliteration: 'from the phone' }, at('2026-10-03', '09:30:00'));
    await saveAnnotation(c, { mnemonic: 'phone reminder' }, at('2026-10-03', '10:00:00'));
    await sync(mac);
    await sync(phone);
    await sync(mac);
    for (const device of [mac, phone]) {
      expect(await device.annotations.get(a)).toMatchObject({ favorite: true, note: 'from the mac', acceptedAnswers: ['an older wording'] });
      expect(await device.annotations.get(b)).toMatchObject({ transliteration: 'from the phone' });
      expect(await device.annotations.get(c)).toMatchObject({ mnemonic: 'phone reminder' });
    }
    // Taken off the favourites on the phone: off on the Mac too.
    switchTo(phone);
    await saveAnnotation(a, { favorite: false }, at('2026-10-04'));
    await sync(phone);
    await sync(mac);
    expect(await mac.annotations.get(a)).toMatchObject({ favorite: false, note: 'from the mac' });
    switchTo(mac);
    expect(await unsentDocs()).toEqual([]);
  });

  it('a lesson opened ahead on one device is open on the other', async () => {
    await bothOpen();
    switchTo(phone);
    await unlockLesson('syn-l02', 'class moved on', at('2026-10-03'));
    await sync(phone);
    await sync(mac);
    expect((await profileOf(mac)).unlocks).toEqual([{ lessonId: 'syn-l02', at: at('2026-10-03').toISOString(), reason: 'class moved on' }]);
    // Opened on both before either synced: one entry on each, and nothing left to send.
    switchTo(mac);
    await unlockLesson('syn-l01', 'mac', at('2026-10-04', '09:00:00'));
    switchTo(phone);
    await unlockLesson('syn-l01', 'phone', at('2026-10-04', '10:00:00'));
    await sync(mac);
    await sync(phone);
    await sync(mac);
    for (const device of [mac, phone]) {
      expect((await profileOf(device)).unlocks.map((u) => u.lessonId).sort()).toEqual(['syn-l01', 'syn-l02']);
      switchTo(device);
      expect(await unsentDocs()).toEqual([]);
    }
  });

  it('a milestone reached and shown on one device is not announced again on the other', async () => {
    await bothOpen();
    const facts = (now: Date) => ({ today: '2026-10-03', now, studyDates: ['2026-10-03'], plans: [], introduced: 12, retentionCards: 0, coveredLessons: [], firstDelayedSuccess: false });
    switchTo(mac);
    const reached = await refreshMilestones(facts(at('2026-10-03', '09:00:00')));
    expect(reached.map((m) => m.id)).toEqual(['start', 'introduced-10']);
    await markMilestonesSeen(['start'], at('2026-10-03', '09:01:00'));
    await sync(mac);
    await sync(phone);
    expect((await phone.milestones.toArray()).map((m) => [m.id, m.achievedAt, m.seenAt])).toEqual([
      ['introduced-10', at('2026-10-03', '09:00:00').toISOString(), null],
      ['start', at('2026-10-03', '09:00:00').toISOString(), at('2026-10-03', '09:01:00').toISOString()],
    ]);
    // The phone's own look at the same facts later adds nothing.
    switchTo(phone);
    expect(await refreshMilestones(facts(at('2026-10-03', '18:00:00')))).toEqual([]);
    // Shown on the phone, it is marked as shown on the Mac.
    await markMilestonesSeen(['introduced-10'], at('2026-10-03', '18:01:00'));
    await sync(phone);
    await sync(mac);
    expect((await mac.milestones.get('introduced-10'))?.seenAt).toBe(at('2026-10-03', '18:01:00').toISOString());
  });

  it('reached on both devices before either synced, a milestone keeps the earlier time and is shown once', async () => {
    await bothOpen();
    const facts = (now: Date) => ({ today: '2026-10-03', now, studyDates: ['2026-10-03'], plans: [], introduced: 0, retentionCards: 0, coveredLessons: [], firstDelayedSuccess: false });
    switchTo(phone);
    await refreshMilestones(facts(at('2026-10-03', '08:00:00')));
    switchTo(mac);
    await refreshMilestones(facts(at('2026-10-03', '09:00:00')));
    await markMilestonesSeen(['start'], at('2026-10-03', '09:05:00'));
    await sync(mac);
    await sync(phone);
    await sync(mac);
    for (const device of [mac, phone]) {
      expect(await device.milestones.get('start')).toMatchObject({ achievedAt: at('2026-10-03', '08:00:00').toISOString(), seenAt: at('2026-10-03', '09:05:00').toISOString() });
      switchTo(device);
      expect(await unsentDocs()).toEqual([]);
    }
    expect(await cloudDoc('milestone:start')).toMatchObject({ achievedAt: at('2026-10-03', '08:00:00').toISOString(), seenAt: at('2026-10-03', '09:05:00').toISOString() });
  });

  it('settings made before versions were kept are sent once when the profile has none, and give way when it has', async () => {
    // Both devices were in use under an older copy of the app: their rows carry no version time.
    await mac.settings.put({ ...(await settingsOf(mac)), theme: 'dark', batchSize: 3 });
    await phone.settings.put({ ...(await settingsOf(phone)), theme: 'light' });
    await mac.profile.put({ ...(await profileOf(mac)), readingComfort: 'new' });
    switchTo(mac);
    const code = await turnOnSync(at('2026-10-05'));
    expect(await cloudDoc('settings')).toMatchObject({ theme: 'dark', batchSize: 3 });
    expect(await cloudDoc('profile')).toMatchObject({ readingComfort: 'new' });
    switchTo(phone);
    await linkDevice(code, at('2026-10-05', '12:10:00'));
    expect(await settingsOf(phone)).toMatchObject({ theme: 'dark', batchSize: 3 });
    expect(await profileOf(phone)).toMatchObject({ readingComfort: 'new' });
    // Settings still at their defaults are not a version of anything: nothing is sent for them.
    const { db: plain } = await freshDb({ lessons: 2, wordsPerLesson: 5 });
    const other = await createFakeCloud();
    const first = cloud;
    cloud = other;
    try {
      switchTo(plain);
      await turnOnSync(at('2026-10-05'));
      expect((await cloudDocs()).map((d) => d.id)).toEqual(['profile']);
    } finally {
      cloud = first;
      await other.close();
    }
  });

  it('a new device that opens the profile before the device with the real choices has sent them does not put its defaults in their place', async () => {
    // The Mac has been in use under an older copy of the app, and its first sync with this one has not sent its
    // choices yet (as when a study session is open on it). It sets the passphrase all the same.
    await mac.profile.put({ ...(await profileOf(mac)), readingComfort: 'new', enabledSkills: ['recall', 'produce'] });
    await mac.settings.put({ ...(await settingsOf(mac)), batchSize: 3 });
    switchTo(mac);
    missing = PROFILE_FUNCTIONS.filter((fn) => fn !== 'set_passphrase' && fn !== 'profile_state');
    await turnOnSync(at('2026-10-05'));
    await setPassphrase(PHRASE);
    missing = [];
    expect(await cloudDocs()).toEqual([]);

    // A phone that has never been used: the first screen's "Open my profile", then straight in with the defaults.
    const { db: fresh } = await freshDb({ lessons: 2, wordsPerLesson: 5, profile: defaultProfile(at('2026-10-05')) });
    switchTo(fresh);
    await openProfile(PHRASE, at('2026-10-05', '13:00:00'));
    await completeOnboarding(null, at('2026-10-05', '13:00:05'));
    await sync(fresh, at('2026-10-05', '13:00:10'));
    expect(await cloudDocs()).toEqual([]);

    // The Mac sends its choices when it next syncs, and the phone takes them.
    await sync(mac, at('2026-10-05', '14:00:00'));
    expect(await profileOf(mac)).toMatchObject({ readingComfort: 'new', enabledSkills: ['recall', 'produce'] });
    expect(await cloudDoc('profile')).toMatchObject({ readingComfort: 'new' });
    await sync(fresh, at('2026-10-05', '14:05:00'));
    expect(await profileOf(fresh)).toMatchObject({ readingComfort: 'new', enabledSkills: ['recall', 'produce'] });
    expect(await settingsOf(fresh)).toMatchObject({ batchSize: 3 });
    expect((await profileOf(fresh)).onboardedAt).toBe(at('2026-10-05', '13:00:05').toISOString());
  });

  it('wait while a study session is open, like answers from other devices', async () => {
    await bothOpen();
    switchTo(mac);
    await saveSettings({ theme: 'dark' }, at('2026-10-03'));
    await sync(mac);
    await study(phone, '2026-10-03', 'phone', 3, false);
    await saveSettings({ showXp: false }, at('2026-10-03', '12:30:00'));
    // The session is on the phone's screen.
    markOnScreen('session', true);
    try {
      expect(await sync(phone)).toMatchObject({ pullDeferred: true, docsPulled: 0, docsPushed: 0 });
    } finally {
      markOnScreen('session', false);
    }
    expect((await settingsOf(phone)).theme).toBe('system');
    switchTo(phone);
    expect((await syncStatus()).pendingDocs).toBe(1);
    const open = (await phone.sessions.toArray()).find((s) => s.status === 'active')!;
    await submitAnswer({ commandId: 'phone-last', sessionId: open.id, itemKey: open.items[open.position].key, expectedRevision: open.revision, tabId: 'tab', now: at('2026-10-03', '12:40:00'), startedAt: at('2026-10-03', '12:39:50'), activeMs: 9000, outcome: 'correct', hintCount: 0, revealed: false, selfRating: 'good' });
    expect(await sync(phone)).toMatchObject({ pullDeferred: false });
    // Both changes were to the settings, and the phone's is the later: it stands, on both.
    expect(await settingsOf(phone)).toMatchObject({ showXp: false });
    await sync(mac);
    expect(await settingsOf(mac)).toMatchObject({ showXp: false });
  });

  it('stay on the device and wait when the database cannot be reached', async () => {
    await bothOpen();
    switchTo(phone);
    online = false;
    await saveSettings({ theme: 'dark' }, at('2026-10-03'));
    await expect(syncNow()).rejects.toMatchObject({ problem: 'offline' });
    expect(await syncStatus()).toMatchObject({ pendingDocs: 1 });
    online = true;
    expect(await syncNow()).toMatchObject({ docsPushed: 1 });
    expect(await syncStatus()).toMatchObject({ pendingDocs: 0 });
  });

  it('ignores a record in the database that is not one of these, and still takes the ones that are', async () => {
    await bothOpen();
    await cloud.admin(`insert into quran_mastery.profile_docs (id, updated_at, body) values ('something-else', now(), '{"x":1}'), ('settings', '2026-10-04T00:00:00Z', '{"theme":"dark","batchSize":"many","arabicScale":99}')`);
    expect(await sync(phone)).toMatchObject({ docsPulled: 1 });
    // A value of the wrong kind is not taken, and a number is kept within what the app can use.
    expect(await settingsOf(phone)).toMatchObject({ theme: 'dark', batchSize: 5, arabicScale: 1.8 });
  });

  it('leaving the profile on a device keeps everything here and there; opening it again sends nothing twice', async () => {
    await bothOpen();
    switchTo(phone);
    await saveSettings({ theme: 'dark' }, at('2026-10-03'));
    await saveAnnotation((await phone.vocab.toArray())[0].id, { note: 'kept' }, at('2026-10-03'));
    await syncNow();
    const before = await cloudDocs();
    await turnOffSync();
    expect(await syncStatus()).toMatchObject({ on: false, pendingDocs: 0, passphrase: null, via: null });
    expect((await settingsOf(phone)).theme).toBe('dark');
    expect(await cloudDocs()).toEqual(before);
    expect(await openProfile(PHRASE)).toMatchObject({ docsPulled: 0 });
    expect(await cloudDocs()).toEqual(before);
    expect(await unsentDocs()).toEqual([]);
  });

  it('after a backup is restored over newer settings, the next sync brings the newer ones back', async () => {
    await bothOpen();
    switchTo(phone);
    const { text } = await exportBackup({ content: false, library: false });
    await saveSettings({ theme: 'dark' }, at('2026-10-03'));
    await syncNow();
    await restoreBackup(await inspectBackup(text), 'replace');
    expect((await settingsOf(phone)).theme).toBe('system');
    await syncNow();
    expect((await settingsOf(phone)).theme).toBe('dark');
  });

  it('a reset takes the device out of the profile and leaves the profile as it was', async () => {
    await bothOpen();
    switchTo(phone);
    await saveSettings({ theme: 'dark' }, at('2026-10-03'));
    await syncNow();
    const before = await cloudDocs();
    await resetData({ progress: true, content: false, library: false });
    expect(await currentSyncCode()).toBeNull();
    expect((await phone.meta.where('key').startsWith('docSent:').count()) + (await phone.meta.where('key').startsWith('sync.').count())).toBe(0);
    expect(await cloudDocs()).toEqual(before);
    expect(await localDocs()).toEqual([]);
  });
});
