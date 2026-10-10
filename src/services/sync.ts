import { z } from 'zod';
import { rebuildSchedules } from '@/domain/scheduler';
import type { EventRow, PlanRow } from '@/domain/types';
import { getDb } from '@/storage/db';
import { eventSchema, rebuildDays } from './backup';
import { CloudError, cloudTransport, type CloudProblem, type CloudTransport } from './cloud';
import { audit } from './logs';
import { policyOf } from './study';

// Sync between the owner's devices, without an account.
//
// One device makes a long random sync code; the others are given it once. The
// database accepts only that code (it keeps a hash of it), so the code is the
// whole of the access control: treat it like a password.
//
// What travels: review events and plan versions. Events are the source of
// truth, so each device rebuilds its schedules and day totals from the merged
// history, exactly as a merged backup restore does. What stays on each device:
// typed answers, notes and favourites, settings, sessions in progress, the
// library.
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
} as const;

const PUSH_BATCH = 200;
const PULL_BATCH = 500;
const CODE_SHAPE = /^[A-Za-z0-9_-]{40,128}$/;

export interface SyncStatus {
  /** This build knows where the database is. */
  available: boolean;
  /** This device holds a sync code. */
  on: boolean;
  /** Answers saved on this device that the database has not confirmed yet. */
  pending: number;
  lastOkAt: string | null;
  lastError: { at: string; problem: CloudProblem; message: string } | null;
  linkedAt: string | null;
}

export interface SyncResult {
  ran: boolean;
  pushed: number;
  pulled: number;
  pending: number;
  /** Other devices' answers were left for later because a study session is open here. */
  pullDeferred: boolean;
}

/** The database is already linked to a different sync code. */
export class SyncCodeRefusedError extends Error {
  constructor() {
    super('Sync is already set up with a different code.');
    this.name = 'SyncCodeRefusedError';
  }
}

export class SyncUnavailableError extends Error {
  constructor() {
    super('Sync is not set up in this copy of the app.');
    this.name = 'SyncUnavailableError';
  }
}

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
  const [code, lastOkAt, lastError, linkedAt] = await Promise.all([meta<string>(KEY.code), meta<string>(KEY.lastOkAt), meta<SyncStatus['lastError']>(KEY.lastError), meta<string>(KEY.linkedAt)]);
  return {
    available: cloudTransport() !== null,
    on: !!code,
    pending: code ? (await pendingEventIds()).length : 0,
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
  const db = getDb();
  await db.transaction('rw', db.meta, db.syncedEvents, async () => {
    await db.syncedEvents.clear();
    await db.meta.bulkDelete([KEY.cursor, KEY.lastOkAt, KEY.lastError]);
    await db.meta.bulkPut([
      { key: KEY.code, value: code },
      { key: KEY.linkedAt, value: now.toISOString() },
    ]);
  });
  await audit('sync.link', 'device', 'ok');
  return syncNow(now);
}

/** First device: make a code and register it. Returns the code to give to other devices. */
export async function turnOnSync(now = new Date()): Promise<string> {
  const code = newSyncCode();
  await linkDevice(code, now);
  return code;
}

/** Stop syncing on this device. Nothing is deleted here or in the cloud copy. */
export async function turnOffSync(): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.meta, db.syncedEvents, async () => {
    await db.meta.bulkDelete(Object.values(KEY));
    await db.syncedEvents.clear();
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
  if (!transport || !code) return { ran: false, pushed: 0, pulled: 0, pending: 0, pullDeferred: false };
  try {
    const pushed = await pushEvents(transport, code);
    // Schedules are not rebuilt under a session that is in progress here: the
    // other devices' answers are fetched once it is finished.
    const pullDeferred = (await db.sessions.where('status').anyOf('active', 'grading').count()) > 0;
    await syncPlans(transport, code, !pullDeferred);
    const pulled = pullDeferred ? 0 : await pullEvents(transport, code);
    if (!pullDeferred) await rebuildIfNeeded();
    await db.transaction('rw', db.meta, async () => {
      await db.meta.put({ key: KEY.lastOkAt, value: now.toISOString() });
      await db.meta.delete(KEY.lastError);
    });
    if (pushed > 0 || pulled > 0) await audit('sync.run', 'events', 'ok', `${pushed} sent, ${pulled} received`);
    return { ran: true, pushed, pulled, pending: (await pendingEventIds()).length, pullDeferred };
  } catch (err) {
    const problem: CloudProblem = err instanceof CloudError ? err.problem : 'rejected';
    await db.meta.put({ key: KEY.lastError, value: { at: now.toISOString(), problem, message: String((err as Error)?.message ?? err).slice(0, 200) } });
    if (problem !== 'offline') await audit('sync.run', 'events', 'failed', problem);
    throw err;
  }
}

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
