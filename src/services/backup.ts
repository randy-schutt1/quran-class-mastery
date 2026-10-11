import type { MappingReview } from '@/domain/alignment';
import { z } from 'zod';
import { rebuildSchedules } from '@/domain/scheduler';
import { isPlannedDay, planForDate } from '@/domain/streaks';
import type { AnnotationRow, ContentHistoryRow, DayRow, EventRow, ExampleRow, LessonRow, LibraryFileRow, MilestoneRow, PackRow, PlanRow, ProfileRow, ScheduleRow, SessionRow, SettingsRow, VocabRow } from '@/domain/types';
import { sha256Hex } from '@/lib/hash';
import { getDb, SCHEMA_VERSION, type AppDb } from '@/storage/db';
import { mappingReviews, restoreMappingReviews } from './translation';
import { audit } from './logs';
import { forgetDocsSent } from './profile-docs';
import { policyOf } from './study';

// Backup, validated restore, snapshots and reset. A restore is checked in a dry
// run first, the current data is snapshotted, and the replacement happens in a
// single transaction: if anything fails the original data is untouched.

export const BACKUP_FORMAT = 'qcm-backup';
export const BACKUP_VERSION = 1;
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0';
const MAX_SNAPSHOTS = 3;
export const MAX_BACKUP_BYTES = 600 * 1024 * 1024;

export interface BackupData {
  profile: ProfileRow[];
  settings: SettingsRow[];
  plans: PlanRow[];
  days: DayRow[];
  events: EventRow[];
  schedules: ScheduleRow[];
  sessions: SessionRow[];
  annotations: AnnotationRow[];
  milestones: MilestoneRow[];
  content?: { packs: PackRow[]; lessons: LessonRow[]; vocab: VocabRow[]; examples: ExampleRow[]; contentHistory: ContentHistoryRow[] };
  library?: { file: LibraryFileRow; base64: string }[];
  /** The owner's decisions about links into the verse translation. */
  mappingReviews?: MappingReview[];
}

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  dbSchemaVersion: number;
  appVersion: string;
  createdAt: string;
  includes: { progress: true; content: boolean; library: boolean };
  pack: { id: string; version: string; fileHash: string; counts: PackRow['counts'] } | null;
  checksum: string;
  data: BackupData;
}

export interface BackupOptions {
  content: boolean;
  library: boolean;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(out);
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function collect(db: AppDb, opts: BackupOptions): Promise<{ data: BackupData; pack: PackRow | undefined }> {
  const [profile, settings, plans, days, events, schedules, sessions, annotations, milestones, packs] = await Promise.all([
    db.profile.toArray(),
    db.settings.toArray(),
    db.plans.toArray(),
    db.days.toArray(),
    db.events.toArray(),
    db.schedules.toArray(),
    db.sessions.toArray(),
    db.annotations.toArray(),
    db.milestones.toArray(),
    db.packs.toArray(),
  ]);
  const data: BackupData = { profile, settings, plans, days, events, schedules, sessions, annotations, milestones };
  // Decisions about links into the translation are the owner's own work and live only on the device.
  const reviews = await mappingReviews();
  if (reviews.length > 0) data.mappingReviews = reviews;
  if (opts.content) {
    const [lessons, vocab, examples, contentHistory] = await Promise.all([db.lessons.toArray(), db.vocab.toArray(), db.examples.toArray(), db.contentHistory.toArray()]);
    data.content = { packs, lessons, vocab, examples, contentHistory };
  }
  if (opts.library) {
    const files = await db.libraryFiles.toArray();
    data.library = [];
    for (const file of files) {
      const row = await db.libraryBlobs.get(file.id);
      const bytes = row?.data ?? (row?.blob ? await row.blob.arrayBuffer() : null);
      if (bytes) data.library.push({ file, base64: toBase64(bytes) });
    }
  }
  return { data, pack: packs[0] };
}

export async function buildBackup(opts: BackupOptions, now = new Date()): Promise<BackupEnvelope> {
  const db = getDb();
  const { data, pack } = await collect(db, opts);
  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_VERSION,
    dbSchemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    createdAt: now.toISOString(),
    includes: { progress: true, content: opts.content, library: opts.library },
    pack: pack ? { id: pack.id, version: pack.version, fileHash: pack.fileHash, counts: pack.counts } : null,
    checksum: await sha256Hex(JSON.stringify(data)),
    data,
  };
}

/** Build a backup file and remember when it was made. */
export async function exportBackup(opts: BackupOptions, now = new Date()): Promise<{ text: string; fileName: string; envelope: BackupEnvelope }> {
  const envelope = await buildBackup(opts, now);
  const text = JSON.stringify(envelope);
  await getDb().meta.put({ key: 'lastBackupAt', value: envelope.createdAt });
  await audit('backup.export', 'backup', 'ok', `${envelope.data.events.length} events${opts.content ? ', with course' : ''}${opts.library ? ', with library' : ''}`);
  const scope = opts.library ? 'full' : opts.content ? 'with-course' : 'progress';
  return { text, envelope, fileName: `quran-class-mastery-${scope}-${envelope.createdAt.slice(0, 10)}.json` };
}

export const eventSchema = z.object({
  id: z.string().min(1),
  commandId: z.string().min(1),
  cardId: z.string().min(1),
  vocabId: z.string().min(1),
  skill: z.enum(['recall', 'produce', 'context']),
  // Any name: a newer copy of the app may save a kind of exercise this one does
  // not have. Such an answer is kept as it is. Whether it moved a schedule is
  // stored on the answer itself, so nothing here needs to understand it.
  taskType: z.string().min(1),
  outcome: z.enum(['correct', 'incorrect', 'revealed', 'viewed']),
  rating: z.enum(['again', 'hard', 'good', 'easy']).nullable(),
  scored: z.boolean(),
  unaided: z.boolean(),
  happenedAt: z.string().min(10),
  studyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timezone: z.string().min(1),
  activeMs: z.number().min(0),
});

const envelopeSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.number().int().positive(),
  dbSchemaVersion: z.number().int().positive().optional(),
  appVersion: z.string(),
  createdAt: z.string(),
  includes: z.object({ progress: z.literal(true), content: z.boolean(), library: z.boolean() }),
  pack: z.object({ id: z.string(), version: z.string(), fileHash: z.string(), counts: z.object({ lessons: z.number(), vocabulary: z.number(), examples: z.number() }) }).nullable(),
  checksum: z.string().length(64),
  data: z.object({
    profile: z.array(z.object({ id: z.literal('local'), timezone: z.string() })),
    settings: z.array(z.object({ id: z.literal('local') })),
    plans: z.array(z.object({ id: z.string(), version: z.number(), dailyMinutes: z.number(), effectiveDate: z.string() })),
    days: z.array(z.object({ studyDate: z.string(), goalMinutes: z.number() })),
    events: z.array(eventSchema),
    schedules: z.array(z.object({ cardId: z.string().min(1), vocabId: z.string(), due: z.string() })),
    sessions: z.array(z.object({ id: z.string().min(1), status: z.string() })),
    annotations: z.array(z.object({ vocabId: z.string().min(1) })),
    milestones: z.array(z.object({ id: z.string().min(1) })),
    mappingReviews: z.array(z.object({ id: z.string().min(1), vocabId: z.string(), exampleId: z.string(), status: z.string(), reviewedAt: z.string() })).optional(),
    content: z.object({ packs: z.array(z.object({ id: z.string() })), lessons: z.array(z.object({ id: z.string() })), vocab: z.array(z.object({ id: z.string(), arabic: z.string() })), examples: z.array(z.object({ id: z.string() })), contentHistory: z.array(z.unknown()) }).optional(),
    library: z.array(z.object({ file: z.object({ id: z.string(), name: z.string() }), base64: z.string() })).optional(),
  }),
});

export interface BackupInspection {
  ok: boolean;
  errors: string[];
  warnings: string[];
  envelope: BackupEnvelope | null;
  counts: Record<string, number> | null;
  createdAt: string | null;
  includes: BackupEnvelope['includes'] | null;
  contentAction: 'restored-from-backup' | 'matches-installed' | 'reimport-needed' | 'different-pack' | null;
}

/** Dry run. Reads and checks a backup without writing anything. */
export async function inspectBackup(text: string): Promise<BackupInspection> {
  const fail = (errors: string[]): BackupInspection => ({ ok: false, errors, warnings: [], envelope: null, counts: null, createdAt: null, includes: null, contentAction: null });
  if (text.length > MAX_BACKUP_BYTES) return fail(['The file is too large to be a backup from this app.']);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail(['The file is not valid JSON, so it cannot be a backup. Your current data was not changed.']);
  }
  if ((json as { format?: unknown })?.format !== BACKUP_FORMAT) return fail(['This is not a Quran Class Mastery backup file. If it is a course pack, import it from Owner tools instead.']);
  const version = (json as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version === 'number' && version > BACKUP_VERSION) return fail([`This backup uses format version ${version}; this app reads up to version ${BACKUP_VERSION}. Update the app, then restore.`]);
  const parsed = envelopeSchema.safeParse(json);
  if (!parsed.success) return fail(parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`));
  const envelope = json as BackupEnvelope;
  const errors: string[] = [];
  const warnings: string[] = [];
  if ((envelope.dbSchemaVersion ?? 1) > SCHEMA_VERSION) errors.push('This backup was written by a newer version of the app. Update the app, then restore.');
  if ((await sha256Hex(JSON.stringify(envelope.data))) !== envelope.checksum) errors.push('The checksum does not match: the file was changed or damaged after it was exported.');

  const d = envelope.data;
  const dupes = (ids: string[]) => ids.length - new Set(ids).size;
  if (dupes(d.events.map((e) => e.id)) > 0 || dupes(d.events.map((e) => e.commandId)) > 0) errors.push('The backup contains duplicate review events.');
  if (dupes(d.schedules.map((s) => s.cardId)) > 0) errors.push('The backup contains duplicate schedules.');
  if (d.profile.length !== 1 || d.settings.length !== 1) errors.push('The backup must contain exactly one profile and one settings record.');

  const db = getDb();
  const installed = (await db.packs.toArray())[0];
  let contentAction: BackupInspection['contentAction'] = null;
  const knownVocab = new Set(d.content ? d.content.vocab.map((v) => v.id) : (await db.vocab.toCollection().primaryKeys()) as string[]);
  if (d.content) contentAction = 'restored-from-backup';
  else if (!envelope.pack) contentAction = null;
  else if (!installed) {
    contentAction = 'reimport-needed';
    warnings.push('This backup holds progress only. Import the course pack afterwards, or the words will not be shown.');
  } else if (installed.id === envelope.pack.id && installed.version === envelope.pack.version) contentAction = 'matches-installed';
  else {
    contentAction = 'different-pack';
    warnings.push(`The backup was made with course ${envelope.pack.id} ${envelope.pack.version}; this device has ${installed.id} ${installed.version}.`);
  }
  if (knownVocab.size > 0) {
    const dangling = new Set(d.events.filter((e) => !knownVocab.has(e.vocabId)).map((e) => e.vocabId)).size;
    if (dangling > 0) warnings.push(`${dangling} word(s) in the review history are not in the course on this device. Their history is kept but they will not appear until that course is imported.`);
  }
  const cardIds = new Set(d.schedules.map((s) => s.cardId));
  const orphanScored = new Set(d.events.filter((e) => e.scored && !cardIds.has(e.cardId)).map((e) => e.cardId)).size;
  if (orphanScored > 0) warnings.push(`${orphanScored} card(s) have review events but no schedule; schedules will be rebuilt from the events.`);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    envelope: errors.length === 0 ? envelope : null,
    counts: { events: d.events.length, schedules: d.schedules.length, sessions: d.sessions.length, studyDays: d.days.length, plans: d.plans.length, notes: d.annotations.length, courseWords: d.content?.vocab.length ?? 0, libraryFiles: d.library?.length ?? 0 },
    createdAt: envelope.createdAt,
    includes: envelope.includes,
    contentAction,
  };
}

/** Keep a rolling in-browser snapshot of progress before a destructive step. */
export async function takeSnapshot(reason: string, now = new Date()): Promise<number> {
  const db = getDb();
  const envelope = await buildBackup({ content: false, library: false }, now);
  const id = await db.snapshots.add({ createdAt: now.toISOString(), reason, envelope: JSON.stringify(envelope) });
  const all = await db.snapshots.orderBy('id').toArray();
  if (all.length > MAX_SNAPSHOTS) await db.snapshots.bulkDelete(all.slice(0, all.length - MAX_SNAPSHOTS).map((s) => s.id as number));
  return id;
}

export async function listSnapshots(): Promise<{ id: number; createdAt: string; reason: string; events: number }[]> {
  const rows = await getDb().snapshots.orderBy('id').reverse().toArray();
  return rows.map((r) => {
    let events = 0;
    try {
      events = (JSON.parse(r.envelope) as BackupEnvelope).data.events.length;
    } catch {
      events = 0;
    }
    return { id: r.id as number, createdAt: r.createdAt, reason: r.reason, events };
  });
}

export function rebuildDays(events: EventRow[], plans: PlanRow[], existing: DayRow[]): DayRow[] {
  const prior = new Map(existing.map((d) => [d.studyDate, d]));
  const out = new Map<string, DayRow>();
  const ordered = [...events].sort((a, b) => a.happenedAt.localeCompare(b.happenedAt) || a.id.localeCompare(b.id));
  for (const e of ordered) {
    for (const [date, ms] of Object.entries(e.activeByDate ?? { [e.studyDate]: e.activeMs })) {
      let day = out.get(date);
      if (!day) {
        const kept = prior.get(date);
        const plan = planForDate(plans, date);
        day = {
          studyDate: date,
          timezone: kept?.timezone ?? e.timezone,
          // The goal a day was judged against never changes afterwards.
          goalMinutes: kept?.goalMinutes ?? plan?.dailyMinutes ?? 10,
          planVersion: kept?.planVersion ?? plan?.version ?? 1,
          plannedDay: kept?.plannedDay ?? isPlannedDay(plans, date),
          firstEventAt: e.happenedAt,
          activeMs: 0,
          teachMs: 0,
          attempts: 0,
          goalMetAt: kept?.goalMetAt ?? null,
        };
        out.set(date, day);
      }
      if (e.taskType === 'teach') day.teachMs += ms;
      else day.activeMs += ms;
      if (e.taskType !== 'teach' && date === e.studyDate) day.attempts += 1;
      if (!day.goalMetAt && day.attempts > 0 && day.activeMs + day.teachMs >= day.goalMinutes * 60_000) day.goalMetAt = e.happenedAt;
    }
  }
  return [...out.values()];
}

/** Recompute schedules and day totals from the immutable event log. */
export async function rebuildProjections(): Promise<{ schedules: number; days: number; changedSchedules: number }> {
  const db = getDb();
  const result = await db.transaction('rw', db.events, db.schedules, db.days, db.plans, db.settings, async () => {
    const [events, plans, settings, existingDays, existingSchedules] = await Promise.all([db.events.toArray(), db.plans.toArray(), db.settings.get('local'), db.days.toArray(), db.schedules.toArray()]);
    const schedules = [...rebuildSchedules(events, policyOf(settings ?? { masteryMinDays: 3, masteryMinGapDays: 7 })).values()];
    const before = new Map(existingSchedules.map((s) => [s.cardId, s.due]));
    const changed = schedules.filter((s) => before.get(s.cardId) !== s.due).length + existingSchedules.filter((s) => !schedules.some((n) => n.cardId === s.cardId)).length;
    const days = rebuildDays(events, plans, existingDays);
    await db.schedules.clear();
    await db.schedules.bulkPut(schedules);
    await db.days.clear();
    await db.days.bulkPut(days);
    return { schedules: schedules.length, days: days.length, changedSchedules: changed };
  });
  await audit('projections.rebuild', 'schedules', 'ok', `${result.schedules} schedules, ${result.changedSchedules} changed`);
  return result;
}

export type RestoreMode = 'replace' | 'merge';

/**
 * Apply an inspected backup.
 * replace: this device's progress becomes exactly the backup.
 * merge: review events are combined without duplicates, then schedules and
 *        day totals are rebuilt from the combined history.
 */
export async function restoreBackup(inspection: BackupInspection, mode: RestoreMode, now = new Date()): Promise<{ snapshotId: number; events: number }> {
  if (!inspection.ok || !inspection.envelope) throw new Error('This backup did not pass validation and was not applied.');
  const db = getDb();
  const d = inspection.envelope.data;
  const snapshotId = await takeSnapshot(`Before ${mode} restore of backup from ${inspection.envelope.createdAt.slice(0, 10)}`, now);
  const tables = [db.profile, db.settings, db.plans, db.days, db.events, db.schedules, db.sessions, db.annotations, db.milestones, db.packs, db.lessons, db.vocab, db.examples, db.contentHistory, db.libraryFiles, db.libraryBlobs, db.meta];
  try {
    const events = await db.transaction('rw', tables, async () => {
      if (d.content) {
        await Promise.all([db.packs.clear(), db.lessons.clear(), db.vocab.clear(), db.examples.clear(), db.contentHistory.clear()]);
        await db.packs.bulkPut(d.content.packs);
        await db.lessons.bulkPut(d.content.lessons);
        await db.vocab.bulkPut(d.content.vocab);
        await db.examples.bulkPut(d.content.examples);
        await db.contentHistory.bulkPut(d.content.contentHistory);
      }
      if (d.library) {
        for (const item of d.library) {
          await db.libraryFiles.put(item.file);
          await db.libraryBlobs.put({ id: item.file.id, data: fromBase64(item.base64).buffer as ArrayBuffer, mime: item.file.mime });
        }
      }
      if (mode === 'replace') {
        await Promise.all([db.profile.clear(), db.settings.clear(), db.plans.clear(), db.days.clear(), db.events.clear(), db.schedules.clear(), db.sessions.clear(), db.annotations.clear(), db.milestones.clear()]);
        await db.profile.bulkPut(d.profile);
        await db.settings.bulkPut(d.settings);
        await db.plans.bulkPut(d.plans);
        await db.days.bulkPut(d.days);
        await db.events.bulkPut(d.events);
        await db.schedules.bulkPut(d.schedules);
        // An unfinished session belongs to the device it was started on.
        await db.sessions.bulkPut(d.sessions.map((s) => (s.status === 'active' || s.status === 'grading' ? { ...s, status: 'abandoned' as const, endedAt: now.toISOString() } : s)));
        await db.annotations.bulkPut(d.annotations);
        await db.milestones.bulkPut(d.milestones);
      } else {
        const [haveIds, haveCommands] = await Promise.all([db.events.toCollection().primaryKeys(), db.events.orderBy('commandId').uniqueKeys()]);
        const ids = new Set(haveIds as string[]);
        const commands = new Set(haveCommands as string[]);
        await db.events.bulkAdd(d.events.filter((e) => !ids.has(e.id) && !commands.has(e.commandId)));
        const havePlans = new Set((await db.plans.toCollection().primaryKeys()) as string[]);
        await db.plans.bulkAdd(d.plans.filter((p) => !havePlans.has(p.id)));
        const haveSessions = new Set((await db.sessions.toCollection().primaryKeys()) as string[]);
        await db.sessions.bulkAdd(d.sessions.filter((s) => !haveSessions.has(s.id)).map((s) => (s.status === 'active' || s.status === 'grading' ? { ...s, status: 'abandoned' as const, endedAt: now.toISOString() } : s)));
        for (const a of d.annotations) {
          const mine = await db.annotations.get(a.vocabId);
          if (!mine || mine.updatedAt < a.updatedAt) await db.annotations.put(a);
        }
        for (const m of d.milestones) {
          const mine = await db.milestones.get(m.id);
          if (!mine || mine.achievedAt > m.achievedAt) await db.milestones.put({ ...m, seenAt: mine?.seenAt ?? m.seenAt });
        }
        // Goals already met on either device stay met; totals come from the merged events.
        const dayMap = new Map((await db.days.toArray()).map((x) => [x.studyDate, x]));
        for (const day of d.days) {
          const mine = dayMap.get(day.studyDate);
          if (!mine) dayMap.set(day.studyDate, day);
          else if (!mine.goalMetAt && day.goalMetAt) dayMap.set(day.studyDate, { ...mine, goalMetAt: day.goalMetAt });
        }
        const [allEvents, allPlans, settings] = await Promise.all([db.events.toArray(), db.plans.toArray(), db.settings.get('local')]);
        await db.schedules.clear();
        await db.schedules.bulkPut([...rebuildSchedules(allEvents, policyOf(settings ?? { masteryMinDays: 3, masteryMinGapDays: 7 })).values()]);
        await db.days.clear();
        await db.days.bulkPut(rebuildDays(allEvents, allPlans, [...dayMap.values()]));
      }
      await db.meta.put({ key: 'lastRestoreAt', value: now.toISOString() });
      if (d.mappingReviews?.length) await restoreMappingReviews(d.mappingReviews);
      // If this device syncs, make the next sync read the whole cloud copy
      // again, so events the restore removed here come back instead of being
      // silently missing.
      await db.meta.delete('sync.cursor');
      // The same for settings and notes: read the profile's versions again, so a newer one made elsewhere stands.
      await db.meta.delete('sync.docsCursor');
      await forgetDocsSent();
      return db.events.count();
    });
    await audit('backup.restore', mode, 'ok', `${events} events after restore; snapshot ${snapshotId}`);
    return { snapshotId, events };
  } catch (err) {
    await audit('backup.restore', mode, 'failed', (err as Error).message);
    throw err;
  }
}

export async function restoreSnapshot(id: number, now = new Date()): Promise<void> {
  const row = await getDb().snapshots.get(id);
  if (!row) throw new Error('That snapshot no longer exists.');
  const inspection = await inspectBackup(row.envelope);
  if (!inspection.ok) throw new Error(`The snapshot could not be read: ${inspection.errors.join(' ')}`);
  await restoreBackup(inspection, 'replace', now);
}

export interface ResetOptions {
  progress: boolean;
  content: boolean;
  library: boolean;
}

/** Destructive reset. Always snapshots progress first so it can be undone. */
export async function resetData(opts: ResetOptions, now = new Date()): Promise<{ snapshotId: number | null }> {
  const db = getDb();
  const snapshotId = opts.progress ? await takeSnapshot('Before reset', now) : null;
  await db.transaction('rw', [db.profile, db.settings, db.plans, db.days, db.events, db.schedules, db.sessions, db.annotations, db.milestones, db.packs, db.lessons, db.vocab, db.examples, db.contentHistory, db.libraryFiles, db.libraryBlobs, db.meta, db.syncedEvents, db.privateFiles], async () => {
    if (opts.progress) {
      await Promise.all([db.profile.clear(), db.settings.clear(), db.plans.clear(), db.days.clear(), db.events.clear(), db.schedules.clear(), db.sessions.clear(), db.annotations.clear(), db.milestones.clear(), db.syncedEvents.clear()]);
      await db.meta.delete('lastBackupAt');
      // A reset also unlinks this device from sync. Otherwise the next sync
      // would bring everything straight back from the cloud copy.
      await db.meta.bulkDelete(['sync.code', 'sync.cursor', 'sync.lastOkAt', 'sync.lastError', 'sync.linkedAt', 'sync.rebuildNeeded', 'sync.decisionsCursor', 'sync.docsCursor', 'sync.profile', 'sync.via']);
      await db.meta.bulkDelete(await db.meta.where('key').startsWith('mappingSent:').primaryKeys());
      await forgetDocsSent();
      // The verse translation and the list of the owner's files came with the sync code and go with it.
      // PDFs already in the Library are the Library's own choice, below.
      await db.privateFiles.clear();
      await db.meta.bulkDelete(['files.manifest', 'files.fetched']);
    }
    if (opts.content) {
      await Promise.all([db.packs.clear(), db.lessons.clear(), db.vocab.clear(), db.examples.clear(), db.contentHistory.clear()]);
      await db.meta.delete('activePack');
    }
    if (opts.library) await Promise.all([db.libraryFiles.clear(), db.libraryBlobs.clear()]);
  });
  await audit('data.reset', [opts.progress && 'progress', opts.content && 'course', opts.library && 'library'].filter(Boolean).join('+'), 'ok', snapshotId ? `snapshot ${snapshotId}` : '');
  return { snapshotId };
}

export function downloadText(fileName: string, text: string, mime = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.replace(/[^A-Za-z0-9._-]+/g, '-');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}
