import Dexie, { type Table } from 'dexie';
import type {
  AnnotationRow,
  AuditRow,
  ContentHistoryRow,
  DayRow,
  ErrorRow,
  EventRow,
  ExampleRow,
  LessonRow,
  LibraryFileRow,
  MilestoneRow,
  PackRow,
  PlanRow,
  ProfileRow,
  ScheduleRow,
  SessionRow,
  SettingsRow,
  SnapshotRow,
  VocabRow,
} from '@/domain/types';

// One versioned IndexedDB database. Everything the learner does lives here;
// localStorage only mirrors the theme choice to avoid a flash on load.

export const DB_NAME = 'quran-class-mastery';
export const SCHEMA_VERSION = 4;

export interface MetaRow {
  key: string;
  value: unknown;
}

/**
 * A stored library file. Browsers differ: Chromium stores large Blobs well but
 * stalls on very large ArrayBuffers, while WebKit can refuse Blobs outright
 * (it does in private and ephemeral sessions) but stores ArrayBuffers. So a
 * file is saved as a Blob where that works and as an ArrayBuffer otherwise.
 */
export interface LibraryBlobRow {
  id: string;
  blob?: Blob;
  data?: ArrayBuffer;
  mime: string;
}

const STORES_V1 = {
  meta: 'key',
  profile: 'id',
  settings: 'id',
  plans: 'id, version, effectiveDate',
  packs: 'id',
  lessons: 'id, partId, order',
  vocab: 'id, lessonId, status, courseOrder',
  examples: 'id, status',
  schedules: 'cardId, vocabId, skill, due',
  events: 'id, &commandId, cardId, vocabId, sessionId, studyDate, happenedAt',
  sessions: 'id, status, startedAt',
  days: 'studyDate',
  annotations: 'vocabId',
  milestones: 'id',
  libraryFiles: 'id, sha256',
  libraryBlobs: 'id',
  audit: '++id, at',
  errors: '++id, at',
  contentHistory: '++id, [entityType+entityId]',
  snapshots: '++id, createdAt',
};

// v2 adds compound indexes for per-card history and per-skill due lists, and
// backfills two event flags introduced after the first development schema.
const STORES_V2 = {
  ...STORES_V1,
  schedules: 'cardId, vocabId, skill, due, [skill+due]',
  events: 'id, &commandId, cardId, vocabId, sessionId, studyDate, happenedAt, [cardId+happenedAt]',
};

// v3 adds the list of review events known to be in the cloud copy, for sync.
// It holds ids only and can be rebuilt by syncing again from the start.
const STORES_V3 = {
  ...STORES_V2,
  syncedEvents: 'id',
};

export interface SyncedEventRow {
  id: string;
}

// v4 adds the owner's own files that reach a device from private storage once
// it has the sync code: the verse translation and the proposals for reviewing
// links into it. Each is kept exactly as it was downloaded, under the checksum
// it was checked against. They can be fetched again, so no backup holds them.
const STORES_V4 = {
  ...STORES_V3,
  privateFiles: 'name',
};

export interface PrivateFileRow {
  name: 'translation' | 'translation-candidates';
  sha256: string;
  text: string;
  fetchedAt: string;
}

export class AppDb extends Dexie {
  meta!: Table<MetaRow, string>;
  profile!: Table<ProfileRow, string>;
  settings!: Table<SettingsRow, string>;
  plans!: Table<PlanRow, string>;
  packs!: Table<PackRow, string>;
  lessons!: Table<LessonRow, string>;
  vocab!: Table<VocabRow, string>;
  examples!: Table<ExampleRow, string>;
  schedules!: Table<ScheduleRow, string>;
  events!: Table<EventRow, string>;
  sessions!: Table<SessionRow, string>;
  days!: Table<DayRow, string>;
  annotations!: Table<AnnotationRow, string>;
  milestones!: Table<MilestoneRow, string>;
  libraryFiles!: Table<LibraryFileRow, string>;
  libraryBlobs!: Table<LibraryBlobRow, string>;
  audit!: Table<AuditRow, number>;
  errors!: Table<ErrorRow, number>;
  contentHistory!: Table<ContentHistoryRow, number>;
  snapshots!: Table<SnapshotRow, number>;
  syncedEvents!: Table<SyncedEventRow, string>;
  privateFiles!: Table<PrivateFileRow, string>;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores(STORES_V1);
    this.version(2)
      .stores(STORES_V2)
      .upgrade(async (tx) => {
        await tx
          .table('events')
          .toCollection()
          .modify((e: Partial<EventRow>) => {
            if (e.repeatInSession === undefined) e.repeatInSession = false;
            if (e.afterTeach === undefined) e.afterTeach = false;
            if (e.exam === undefined) e.exam = false;
            if (e.manualOverride === undefined) e.manualOverride = false;
          });
        await tx.table('meta').put({ key: 'migratedFrom', value: 1 });
      });
    this.version(3).stores(STORES_V3);
    this.version(4).stores(STORES_V4);
    this.on('populate', (tx) => {
      void tx.table('meta').put({ key: 'createdAt', value: new Date().toISOString() });
    });
  }
}

/** Schema used by the first development build; kept so the upgrade path stays tested. */
export function openV1ForTest(name: string): Dexie {
  const db = new Dexie(name);
  db.version(1).stores(STORES_V1);
  return db;
}

let instance: AppDb | null = null;

export function getDb(): AppDb {
  if (!instance) instance = new AppDb();
  return instance;
}

/** Tests only: point the app at an isolated database. */
export function setDbForTest(db: AppDb | null): void {
  instance = db;
}

export const PROGRESS_TABLES = ['profile', 'settings', 'plans', 'schedules', 'events', 'sessions', 'days', 'annotations', 'milestones'] as const;
export const CONTENT_TABLES = ['packs', 'lessons', 'vocab', 'examples', 'contentHistory'] as const;

export class StorageUnavailableError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

export function describeStorageError(err: unknown): string {
  const name = (err as { name?: string })?.name ?? '';
  const inner = (err as { inner?: { name?: string } })?.inner?.name ?? '';
  if (name === 'QuotaExceededError' || inner === 'QuotaExceededError') return 'This browser is out of storage space for the app. Nothing was saved. Free some space or remove a library file, then try again.';
  if (name === 'InvalidStateError' || name === 'OpenFailedError' || name === 'MissingAPIError' || name === 'DatabaseClosedError') return 'This browser is not letting the app store data (private browsing or blocked storage). Nothing was saved.';
  if (name === 'VersionError') return 'The stored data was written by a newer version of the app. Update the app before continuing.';
  return (err as Error)?.message || 'The change could not be saved.';
}
