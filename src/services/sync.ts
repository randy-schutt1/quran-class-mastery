import { z } from 'zod';
import { rebuildSchedules } from '@/domain/scheduler';
import type { EventRow, PlanRow } from '@/domain/types';
import { getDb } from '@/storage/db';
import { eventSchema, rebuildDays } from './backup';
import { CloudError, cloudTransport, type CloudProblem, type CloudTransport } from './cloud';
import { somethingOnScreen } from '@/lib/on-screen';
import { hashOfKey, keyFromPassphrase, passphraseProblem } from '@/lib/passphrase';
import { audit } from './logs';
import { applyDocs, forgetDocsSent, markDocsSent, stampUnversioned, unsentDocs, type ProfileDoc } from './profile-docs';
import { policyOf } from './study';
import { forgetDecisionsSent, markDecisionsSent, restoreMappingReviews, unsentDecisions, type StoredDecision } from './translation';

// The owner's profile: one study history and one set of choices, on every
// device that opens it. There is no account.
//
// A device opens the profile with the owner's passphrase. It makes a key from
// the passphrase (lib/passphrase.ts) and presents the key; the database keeps
// only a hash of it. A device can also hold the sync code that came before
// passphrases, a long random code copied from another device. Either is the
// whole of the access control: treat both like a password.
//
// What travels: review events, plan versions, the owner's decisions about
// links into the verse translation, and the small records that are the
// owner's own (services/profile-docs.ts): settings, the choices made at
// set-up, lessons opened ahead, notes and favourites, milestones. Events are
// the source of truth, so each device rebuilds its schedules and day totals
// from the merged history, exactly as a merged backup restore does. For a
// link, a setting or a note, the newest version stands on every device. What
// stays on each device: typed answers, a session in progress, corrections made
// in Owner tools, and files added to the library by hand.
//
// The same code also lets a device download the owner's own files from private
// storage (services/private-files.ts). That is a separate step, so that a slow
// or failed download never holds up or fails a sync of answers.
//
// Honest states: an answer counts as "in the cloud copy" only after the
// database has confirmed it, or after it has been read back from there.

const KEY = {
  code: 'sync.code',
  cursor: 'sync.cursor',
  lastOkAt: 'sync.lastOkAt',
  lastError: 'sync.lastError',
  linkedAt: 'sync.linkedAt',
  rebuildNeeded: 'sync.rebuildNeeded',
  decisionsCursor: 'sync.decisionsCursor',
  docsCursor: 'sync.docsCursor',
  /** What the database last said about this device's key and the passphrase. */
  profile: 'sync.profile',
  /** How this device came in: 'passphrase', or 'code' for a sync code pasted into it. */
  via: 'sync.via',
} as const;

const PUSH_BATCH = 200;
const PULL_BATCH = 500;
const CODE_SHAPE = /^[A-Za-z0-9_-]{40,128}$/;

export interface SyncStatus {
  /** This build knows where the database is. */
  available: boolean;
  /** This device holds a sync code. */
  on: boolean;
  /** Answers saved on this device, whether or not the database has them. Saving here never waits for the database. */
  local: number;
  /** Answers saved on this device that the database has not confirmed yet. */
  pending: number;
  /** Decisions about translation links made on this device that the database has not confirmed yet. */
  pendingDecisions: number;
  /** Settings, notes and the other small records changed on this device that the database has not confirmed yet. */
  pendingDocs: number;
  /** Whether a passphrase opens the profile. Null until the database has said, or when it is older than passphrases. */
  passphrase: boolean | null;
  /** Whether this device holds the sync code itself, as opposed to the key made from the passphrase. Null until the database has said. */
  holdsCode: boolean | null;
  /** How this device opened the profile: with the passphrase, or with a sync code pasted into it. Null when it has not. */
  via: 'passphrase' | 'code' | null;
  lastOkAt: string | null;
  lastError: { at: string; problem: CloudProblem; message: string } | null;
  linkedAt: string | null;
}

export interface SyncResult {
  ran: boolean;
  pushed: number;
  pulled: number;
  pending: number;
  /** Other devices' answers were left for later because a study session or a game is under way here. */
  pullDeferred: boolean;
  /** Decisions about translation links sent and received. */
  decisionsPushed: number;
  decisionsPulled: number;
  /** Settings, notes and the other small records sent, and how many changed here. */
  docsPushed: number;
  docsPulled: number;
}

const NOTHING_DONE: SyncResult = { ran: false, pushed: 0, pulled: 0, pending: 0, pullDeferred: false, decisionsPushed: 0, decisionsPulled: 0, docsPushed: 0, docsPulled: 0 };

/** The database is already linked to a different sync code. */
export class SyncCodeRefusedError extends Error {
  constructor() {
    super('Sync is already set up with a different code.');
    this.name = 'SyncCodeRefusedError';
  }
}

/** No profile opens with the passphrase that was typed. */
export class PassphraseRefusedError extends Error {
  constructor() {
    super('No profile opens with that passphrase.');
    this.name = 'PassphraseRefusedError';
  }
}

/** The passphrase offered for a new profile, or as a new passphrase, is too easy to guess. */
export class WeakPassphraseError extends Error {
  constructor(problem: string) {
    super(problem);
    this.name = 'WeakPassphraseError';
  }
}

export class SyncUnavailableError extends Error {
  constructor() {
    super('Sync is not set up in this copy of the app.');
    this.name = 'SyncUnavailableError';
  }
}

/** The database has no such function yet: it is older than this copy of the app. */
const noSuchFunction = (err: unknown) => err instanceof CloudError && err.code === 'PGRST202';

export function looksLikeSyncCode(text: string): boolean {
  return CODE_SHAPE.test(text.trim());
}

/** 32 random bytes as 43 URL-safe characters. */
export function newSyncCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function meta<T>(key: string): Promise<T | undefined> {
  return (await getDb().meta.get(key))?.value as T | undefined;
}

async function pendingEventIds(): Promise<string[]> {
  const db = getDb();
  const [mine, confirmed] = await Promise.all([db.events.toCollection().primaryKeys(), db.syncedEvents.toCollection().primaryKeys()]);
  const known = new Set(confirmed as string[]);
  return (mine as string[]).filter((id) => !known.has(id));
}

export async function syncStatus(): Promise<SyncStatus> {
  const [code, lastOkAt, lastError, linkedAt, profile, via] = await Promise.all([meta<string>(KEY.code), meta<string>(KEY.lastOkAt), meta<SyncStatus['lastError']>(KEY.lastError), meta<string>(KEY.linkedAt), meta<ProfileState>(KEY.profile), meta<string>(KEY.via)]);
  return {
    available: cloudTransport() !== null,
    on: !!code,
    local: await getDb().events.count(),
    pending: code ? (await pendingEventIds()).length : 0,
    pendingDecisions: code ? (await unsentDecisions()).length : 0,
    pendingDocs: code ? (await unsentDocs()).length : 0,
    passphrase: code && profile ? profile.passphrase : null,
    holdsCode: code && profile ? profile.holdsCode : null,
    // A device linked before passphrases existed recorded nothing, and came in by a code.
    via: code ? (via === 'passphrase' ? 'passphrase' : 'code') : null,
    lastOkAt: lastOkAt ?? null,
    lastError: lastError ?? null,
    linkedAt: linkedAt ?? null,
  };
}

/** The code this device holds, for showing to the owner so another device can be linked. */
export async function currentSyncCode(): Promise<string | null> {
  return (await meta<string>(KEY.code)) ?? null;
}

/** Link this device using a code, then sync. Works for the first device and for every later one. */
export async function linkDevice(codeText: string, now = new Date()): Promise<SyncResult> {
  const transport = cloudTransport();
  if (!transport) throw new SyncUnavailableError();
  const code = codeText.trim();
  if (!looksLikeSyncCode(code)) throw new Error('That does not look like a sync code. Copy the whole code from your other device.');
  const accepted = await transport('claim', {}, code);
  if (accepted !== true) throw new SyncCodeRefusedError();
  await holdKey(code, now, 'code');
  await audit('sync.link', 'device', 'ok');
  return syncNow(now);
}

/** Keep a key the database has accepted, and start from the beginning of what it holds. */
async function holdKey(code: string, now: Date, via: 'passphrase' | 'code'): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.meta, db.syncedEvents, async () => {
    await db.syncedEvents.clear();
    await forgetDecisionsSent();
    await forgetDocsSent();
    await db.meta.bulkDelete([KEY.cursor, KEY.decisionsCursor, KEY.docsCursor, KEY.profile, KEY.lastOkAt, KEY.lastError]);
    await db.meta.bulkPut([
      { key: KEY.code, value: code },
      { key: KEY.linkedAt, value: now.toISOString() },
      { key: KEY.via, value: via },
    ]);
  });
  // Ask the browser not to clear this site's storage when the device runs short of space. It may say no.
  if (typeof navigator !== 'undefined') void navigator.storage?.persist?.().catch(() => false);
}

/** First device, without a passphrase: make a code and register it. Returns the code to give to other devices. */
export async function turnOnSync(now = new Date()): Promise<string> {
  const code = newSyncCode();
  await linkDevice(code, now);
  return code;
}

/**
 * Open the owner's profile on this device with the passphrase. What is on
 * this device is merged into the profile, never replaced by it: answers and
 * plans are added together, and for a setting or a note the newest stands.
 */
export async function openProfile(passphrase: string, now = new Date()): Promise<SyncResult> {
  const transport = cloudTransport();
  if (!transport) throw new SyncUnavailableError();
  const key = await keyFromPassphrase(passphrase);
  const seen = (await transport('summary', {}, key)) as { owner?: boolean } | null;
  if (seen?.owner !== true) throw new PassphraseRefusedError();
  await holdKey(key, now, 'passphrase');
  await audit('profile.open', 'device', 'ok');
  return syncNow(now);
}

/**
 * Start the profile, on the first device: the passphrase becomes the way in.
 * Refused when a profile already exists, which is then opened instead.
 */
export async function startProfile(passphrase: string, now = new Date()): Promise<SyncResult> {
  const transport = cloudTransport();
  if (!transport) throw new SyncUnavailableError();
  const problem = passphraseProblem(passphrase);
  if (problem) throw new WeakPassphraseError(problem);
  const key = await keyFromPassphrase(passphrase);
  const accepted = await transport('claim', {}, key);
  if (accepted !== true) throw new SyncCodeRefusedError();
  try {
    await transport('set_passphrase', { new_hash: await hashOfKey(key) }, key);
  } catch (err) {
    if (!noSuchFunction(err)) throw err;
  }
  await holdKey(key, now, 'passphrase');
  await audit('profile.start', 'device', 'ok');
  return syncNow(now);
}

/**
 * Set the passphrase, or change it, from a device that has the profile open.
 * The old passphrase stops opening the profile at once. A device that came in
 * by the old one carries on with the new key; a device that holds the sync
 * code is not affected.
 */
export async function setPassphrase(passphrase: string): Promise<void> {
  const transport = cloudTransport();
  const code = await meta<string>(KEY.code);
  if (!transport || !code) throw new SyncUnavailableError();
  const problem = passphraseProblem(passphrase);
  if (problem) throw new WeakPassphraseError(problem);
  const key = await keyFromPassphrase(passphrase);
  await transport('set_passphrase', { new_hash: await hashOfKey(key) }, code);
  const db = getDb();
  const still = (await transport('profile_state', {}, code)) as (Partial<ProfileState> & { owner?: boolean }) | null;
  if (still?.owner === true) {
    await db.meta.put({ key: KEY.profile, value: { passphrase: true, holdsCode: still.holdsCode === true } satisfies ProfileState });
  } else {
    // This device came in by the passphrase that has just been replaced.
    await db.meta.bulkPut([
      { key: KEY.code, value: key },
      { key: KEY.profile, value: { passphrase: true, holdsCode: false } satisfies ProfileState },
      { key: KEY.via, value: 'passphrase' },
    ]);
  }
  await audit('profile.passphrase', 'device', 'ok');
}

/** Stop syncing on this device. Nothing is deleted here or in the cloud copy. */
export async function turnOffSync(): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.meta, db.syncedEvents, async () => {
    await db.meta.bulkDelete(Object.values(KEY));
    await db.syncedEvents.clear();
    await forgetDecisionsSent();
    await forgetDocsSent();
  });
  await audit('sync.unlink', 'device', 'ok');
}

/** What is sent for an event: everything except what the learner typed. */
function forCloud(event: EventRow): EventRow {
  return { ...event, response: null };
}

/** An event read back from the database, with any field an older build left out filled in. */
function fromCloud(body: Record<string, unknown>): EventRow | null {
  if (!eventSchema.safeParse(body).success) return null;
  const e = body as Partial<EventRow> & Pick<EventRow, 'id' | 'commandId' | 'happenedAt' | 'studyDate' | 'activeMs'>;
  const defaults = {
    sessionId: null,
    hintCount: 0,
    revealed: false,
    repeatInSession: false,
    afterTeach: false,
    manualOverride: false,
    exam: false,
    exampleId: null,
    confidence: null,
    startedAt: e.happenedAt,
    activeByDate: { [e.studyDate]: e.activeMs },
    gapDays: null,
    contentRev: 1,
    retention: 0.9,
  };
  return { ...defaults, ...e, response: null } as EventRow;
}

const planSchema = z.object({
  id: z.string().min(1),
  version: z.number(),
  createdAt: z.string(),
  effectiveDate: z.string(),
  dailyMinutes: z.number(),
  weekdays: z.array(z.number()),
  newPerDay: z.number(),
});

async function pushEvents(transport: CloudTransport, code: string): Promise<number> {
  const db = getDb();
  const ids = await pendingEventIds();
  let pushed = 0;
  for (let i = 0; i < ids.length; i += PUSH_BATCH) {
    const rows = (await db.events.bulkGet(ids.slice(i, i + PUSH_BATCH))).filter((e): e is EventRow => !!e);
    if (rows.length === 0) continue;
    await transport('push_events', { events: rows.map(forCloud) }, code);
    // Confirmed: the database answered, and it never stores the same answer twice.
    await db.syncedEvents.bulkPut(rows.map((e) => ({ id: e.id })));
    pushed += rows.length;
  }
  return pushed;
}

async function syncPlans(transport: CloudTransport, code: string, pull: boolean): Promise<number> {
  const db = getDb();
  const mine = await db.plans.toArray();
  if (mine.length > 0) await transport('push_plans', { plans: mine }, code);
  if (!pull) return 0;
  const theirs = await transport('pull_plans', {}, code);
  if (!Array.isArray(theirs)) throw new CloudError('rejected', 'The database sent plans in a form this app does not understand.');
  const have = new Set(mine.map((p) => p.id));
  const fresh = theirs.filter((p): p is PlanRow => planSchema.safeParse(p).success && !have.has((p as PlanRow).id));
  if (fresh.length > 0) await db.plans.bulkPut(fresh);
  return fresh.length;
}

async function pullEvents(transport: CloudTransport, code: string): Promise<number> {
  const db = getDb();
  let cursor = Number((await meta<number>(KEY.cursor)) ?? 0);
  let added = 0;
  for (;;) {
    const rows = await transport('pull_events', { after_seq: cursor, max_rows: PULL_BATCH }, code);
    if (!Array.isArray(rows)) throw new CloudError('rejected', 'The database sent events in a form this app does not understand.');
    if (rows.length === 0) break;
    const page = rows as { seq: number | string; body: Record<string, unknown> }[];
    const events = page.map((r) => fromCloud(r.body)).filter((e): e is EventRow => !!e);
    const next = Math.max(cursor, ...page.map((r) => Number(r.seq)));
    added += await db.transaction('rw', db.events, db.syncedEvents, db.meta, async () => {
      const ids = events.map((e) => e.id);
      const byId = await db.events.bulkGet(ids);
      const sameAnswer = new Set((await db.events.where('commandId').anyOf(events.map((e) => e.commandId)).toArray()).map((e) => e.commandId));
      const fresh = events.filter((e, i) => !byId[i] && !sameAnswer.has(e.commandId));
      if (fresh.length > 0) {
        await db.events.bulkAdd(fresh);
        // Recorded with the events themselves, so a crash before the rebuild
        // below cannot leave schedules stale without anyone knowing.
        await db.meta.put({ key: KEY.rebuildNeeded, value: true });
      }
      await db.syncedEvents.bulkPut(ids.map((id) => ({ id })));
      await db.meta.put({ key: KEY.cursor, value: next });
      return fresh.length;
    });
    cursor = next;
    if (page.length < PULL_BATCH) break;
  }
  return added;
}

const decisionSchema = z.union([
  z.object({ id: z.string().min(1), status: z.literal('cleared'), reviewedAt: z.string().min(1) }),
  z.object({
    id: z.string().min(1),
    vocabId: z.string().min(1),
    exampleId: z.string().min(1),
    segmentIndex: z.number(),
    token: z.number(),
    status: z.enum(['reviewed', 'rejected']),
    english: z.object({ start: z.number(), end: z.number() }).nullable(),
    reviewedAt: z.string().min(1),
    translationVersion: z.string(),
    translationSha256: z.string(),
  }),
]);

/**
 * Send the decisions about translation links made here, and fetch the ones made
 * elsewhere. Every decision is kept by the database; for one link, each device
 * keeps the newest. Fetching waits while a study session or a game is under way, like answers.
 */
async function syncDecisions(transport: CloudTransport, code: string, pull: boolean): Promise<{ pushed: number; pulled: number }> {
  const db = getDb();
  let pushed = 0;
  let pulled = 0;
  try {
    const mine = await unsentDecisions();
    for (let i = 0; i < mine.length; i += PUSH_BATCH) {
      const batch = mine.slice(i, i + PUSH_BATCH);
      await transport('push_decisions', { decisions: batch }, code);
      await markDecisionsSent(batch);
      pushed += batch.length;
    }
    if (!pull) return { pushed, pulled };
    let cursor = Number((await meta<number>(KEY.decisionsCursor)) ?? 0);
    for (;;) {
      const rows = await transport('pull_decisions', { after_seq: cursor, max_rows: PULL_BATCH }, code);
      if (!Array.isArray(rows)) throw new CloudError('rejected', 'The database sent decisions in a form this app does not understand.');
      if (rows.length === 0) break;
      const page = rows as { seq: number | string; body: unknown }[];
      const theirs = page.map((r) => r.body).filter((b): b is StoredDecision => decisionSchema.safeParse(b).success);
      // In arrival order, so that of two decisions about one link in a page the later one stands.
      pulled += await restoreMappingReviews(theirs);
      // What was just read is in the database, whichever side's decision stands here.
      const here = new Map((await db.meta.bulkGet(theirs.map((d) => `mapping:${d.id}`))).map((row) => [(row?.value as StoredDecision | undefined)?.id, (row?.value as StoredDecision | undefined)?.reviewedAt]));
      await markDecisionsSent(theirs.filter((d) => here.get(d.id) === d.reviewedAt));
      cursor = Math.max(cursor, ...page.map((r) => Number(r.seq)));
      await db.meta.put({ key: KEY.decisionsCursor, value: cursor });
      if (page.length < PULL_BATCH) break;
    }
  } catch (err) {
    if (!noSuchFunction(err)) throw err;
  }
  return { pushed, pulled };
}

interface ProfileState {
  passphrase: boolean;
  holdsCode: boolean;
}

/**
 * Fetch the records changed elsewhere, then send the ones changed here. In
 * that order, so that a device opening the profile takes what the profile
 * holds before it offers its own. Each record is kept once by the database,
 * as its newest version.
 */
async function syncDocs(transport: CloudTransport, code: string): Promise<{ pushed: number; pulled: number }> {
  const db = getDb();
  let pushed = 0;
  let pulled = 0;
  try {
    let cursor = Number((await meta<number>(KEY.docsCursor)) ?? 0);
    for (;;) {
      const rows = await transport('pull_docs', { after_seq: cursor, max_rows: PULL_BATCH }, code);
      if (!Array.isArray(rows)) throw new CloudError('rejected', 'The database sent records in a form this app does not understand.');
      if (rows.length === 0) break;
      const page = rows as { seq: number | string; id: unknown; updated_at: unknown; body: unknown }[];
      const theirs: ProfileDoc[] = [];
      for (const r of page) {
        const when = typeof r.updated_at === 'string' ? Date.parse(r.updated_at) : NaN;
        if (typeof r.id !== 'string' || !Number.isFinite(when) || !r.body || typeof r.body !== 'object' || Array.isArray(r.body)) continue;
        theirs.push({ id: r.id, updatedAt: new Date(when).toISOString(), body: r.body as Record<string, unknown> });
      }
      pulled += await applyDocs(theirs);
      cursor = Math.max(cursor, ...page.map((r) => Number(r.seq)));
      await db.meta.put({ key: KEY.docsCursor, value: cursor });
      if (page.length < PULL_BATCH) break;
    }
    await stampUnversioned();
    const mine = await unsentDocs();
    for (let i = 0; i < mine.length; i += PUSH_BATCH) {
      const batch = mine.slice(i, i + PUSH_BATCH);
      await transport('push_docs', { docs: batch }, code);
      // Confirmed: the database answered. Whichever version it kept, this one need not be sent again.
      await markDocsSent(batch);
      pushed += batch.length;
    }
    const state = (await transport('profile_state', {}, code)) as Partial<ProfileState> | null;
    await db.meta.put({ key: KEY.profile, value: { passphrase: state?.passphrase === true, holdsCode: state?.holdsCode === true } satisfies ProfileState });
  } catch (err) {
    // A database older than profiles: answers still sync, and the Profile panel says the rest is not there yet.
    if (!noSuchFunction(err)) throw err;
  }
  return { pushed, pulled };
}

/** Recompute schedules and day totals from the merged history, as a merged backup restore does. */
async function rebuildIfNeeded(): Promise<void> {
  const db = getDb();
  if (!(await meta<boolean>(KEY.rebuildNeeded))) return;
  await db.transaction('rw', [db.events, db.schedules, db.days, db.plans, db.settings, db.meta], async () => {
    const [events, plans, settings, days] = await Promise.all([db.events.toArray(), db.plans.toArray(), db.settings.get('local'), db.days.toArray()]);
    await db.schedules.clear();
    await db.schedules.bulkPut([...rebuildSchedules(events, policyOf(settings ?? { masteryMinDays: 3, masteryMinGapDays: 7 })).values()]);
    await db.days.clear();
    await db.days.bulkPut(rebuildDays(events, plans, days));
    await db.meta.delete(KEY.rebuildNeeded);
  });
}

async function run(now: Date): Promise<SyncResult> {
  const db = getDb();
  const transport = cloudTransport();
  const code = await meta<string>(KEY.code);
  if (!transport || !code) return NOTHING_DONE;
  try {
    const pushed = await pushEvents(transport, code);
    // Schedules, plans and settings are not changed under a session someone is
    // working in: one on screen in this page, or one whose heartbeat is recent
    // (another tab). A session left open and not touched since does not hold
    // them back for good: its cards are fixed, and each answer reads the
    // schedule as it stands when it is saved.
    const open = await db.sessions.where('status').anyOf('active', 'grading').toArray();
    const pullDeferred = somethingOnScreen() || open.some((s) => now.getTime() - Date.parse(s.heartbeatAt) < SYNC_WAITS_FOR_SESSION_MS);
    await syncPlans(transport, code, !pullDeferred);
    const pulled = pullDeferred ? 0 : await pullEvents(transport, code);
    if (!pullDeferred) await rebuildIfNeeded();
    const decisions = await syncDecisions(transport, code, !pullDeferred);
    // Settings are not changed under a session in progress either; they wait with the rest.
    const docs = pullDeferred ? { pushed: 0, pulled: 0 } : await syncDocs(transport, code);
    await db.transaction('rw', db.meta, async () => {
      await db.meta.put({ key: KEY.lastOkAt, value: now.toISOString() });
      await db.meta.delete(KEY.lastError);
    });
    if (pushed > 0 || pulled > 0) await audit('sync.run', 'events', 'ok', `${pushed} sent, ${pulled} received`);
    if (decisions.pushed > 0 || decisions.pulled > 0) await audit('sync.run', 'link decisions', 'ok', `${decisions.pushed} sent, ${decisions.pulled} received`);
    if (docs.pushed > 0 || docs.pulled > 0) await audit('sync.run', 'settings and notes', 'ok', `${docs.pushed} sent, ${docs.pulled} changed here`);
    return { ran: true, pushed, pulled, pending: (await pendingEventIds()).length, pullDeferred, decisionsPushed: decisions.pushed, decisionsPulled: decisions.pulled, docsPushed: docs.pushed, docsPulled: docs.pulled };
  } catch (err) {
    const problem: CloudProblem = err instanceof CloudError ? err.problem : 'rejected';
    await db.meta.put({ key: KEY.lastError, value: { at: now.toISOString(), problem, message: String((err as Error)?.message ?? err).slice(0, 200) } });
    if (problem !== 'offline') await audit('sync.run', 'events', 'failed', problem);
    throw err;
  }
}

/** How long after its last heartbeat an open session still holds back what other devices send. */
export const SYNC_WAITS_FOR_SESSION_MS = 180_000;

let running: Promise<SyncResult> | null = null;

/** Send what this device has, fetch what it lacks. Safe to call at any time and any number of times. */
export function syncNow(now = new Date()): Promise<SyncResult> {
  if (!running) {
    running = run(now).finally(() => {
      running = null;
    });
  }
  return running;
}

/** Whether a sync is under way right now. The page is not loaded again while one is. */
export function syncIsRunning(): boolean {
  return running !== null;
}

/** For background use: a failure is recorded for the Sync panel instead of thrown. */
export async function syncQuietly(): Promise<SyncResult | null> {
  try {
    return await syncNow();
  } catch {
    return null;
  }
}
