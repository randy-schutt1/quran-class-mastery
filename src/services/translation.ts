import { buildTranslationIndex, isCandidatesFile, isMappingsFile, isTranslationFile, type CandidatesFile, type MappingReview, type TranslationIndex } from '@/domain/alignment';
import { sha256Hex } from '@/lib/hash';
import { getDb } from '@/storage/db';
import { audit, logError } from './logs';

// The English verse translation and the reviewed links into it.
//
// The owner may use the translation for personal study only, so it is not in
// the hosted app, which has no login. It reaches a device from the owner's
// private storage once the device has the sync code (services/private-files.ts)
// and is kept in this browser exactly as it was downloaded. The build names
// the one translation it will accept, by checksum (the course manifest's
// `translationPinned`); any other text is refused, because the reviewed links
// count positions in one exact text.
//
// A build made on the Mac with QCM_BUNDLE_TRANSLATION=1 carries the text
// itself, for work without a connection to the storage. Such a build is never
// published.
//
// Until the translation is on the device this does nothing, and every exercise
// that would use it falls back to one that needs no translation.
//
// A person's decisions about links are kept on this device in the small
// key-value table, one entry per link, and travel to the owner's other devices
// with sync (services/sync.ts). They can also be exported and built into the app.

const MANIFEST_URL = '/course/manifest.json';
const TEXT_URL = '/course/translation-en.json';
const LINKS_URL = '/course/translation-links.json';
const CANDIDATES_URL = '/course/translation-candidates.json';
const PREFIX = 'mapping:';
const SENT_PREFIX = 'mappingSent:';

interface Loaded {
  index: TranslationIndex;
  /** Mappings confirmed earlier and built into this copy of the app. */
  built: MappingReview[];
  /** Where the proposals made by scripts/align-translation.mjs are, if this copy has them. */
  candidates: 'built-in' | 'device' | null;
  /** The course this copy was built with, by the checksum of its pack. */
  courseSha256: string | null;
}

/** Why there is no translation here, for the screen that explains it. */
export type TranslationAbsence =
  /** This build names no translation at all (a copy made without the course, or by a test). */
  | 'not-expected'
  /** The build expects one and this device has not received it. */
  | 'not-on-device'
  /** This device holds a translation, but not the version this build was made for. */
  | 'other-version';

type State = { status: 'idle' | 'loading' | 'ready' | 'absent'; loaded: Loaded | null; why: TranslationAbsence | null };
let state: State = { status: 'idle', loaded: null, why: null };
let generation = 0;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  for (const fn of listeners) fn();
};

const skipped = () => typeof window !== 'undefined' && !!(window as unknown as { __qcmSkipBundledCourse?: boolean }).__qcmSkipBundledCourse;

interface Described {
  sha256: string;
  links?: boolean;
  candidates?: boolean;
}
interface CourseManifest {
  sha256?: string;
  /** The text is in this build. */
  translation?: Described;
  /** The text is not in this build; this is the one it will accept from the owner's storage. */
  translationPinned?: Described & { key: string; version: string };
}

async function load(): Promise<{ loaded: Loaded | null; why: TranslationAbsence | null }> {
  if (skipped()) return { loaded: null, why: 'not-expected' };
  const manifest = (await fetch(MANIFEST_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as CourseManifest | null;
  const builtIn = manifest?.translation;
  const pinned = manifest?.translationPinned;
  let text: string;
  let described: Described;
  let candidates: Loaded['candidates'] = null;
  if (builtIn) {
    const res = await fetch(TEXT_URL);
    if (!res.ok) return { loaded: null, why: 'not-on-device' };
    text = await res.text();
    described = builtIn;
    if (builtIn.candidates) candidates = 'built-in';
  } else if (pinned) {
    const db = getDb();
    const row = await db.privateFiles.get('translation');
    if (!row) return { loaded: null, why: 'not-on-device' };
    if (row.sha256 !== pinned.sha256) return { loaded: null, why: 'other-version' };
    text = row.text;
    described = pinned;
    if (await db.privateFiles.get('translation-candidates')) candidates = 'device';
  } else {
    return { loaded: null, why: 'not-expected' };
  }
  const sha = await sha256Hex(text);
  // The reviewed links count positions in one exact text; refuse any other.
  if (sha !== described.sha256) throw new Error('The translation file is not the one this build was made with.');
  const file: unknown = JSON.parse(text);
  if (!isTranslationFile(file)) return { loaded: null, why: 'not-on-device' };
  let built: MappingReview[] = [];
  if (described.links) {
    const links: unknown = await fetch(LINKS_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (isMappingsFile(links) && links.translation.sha256 === sha) built = links.mappings;
  }
  return { loaded: { index: buildTranslationIndex(file, sha), built, candidates, courseSha256: manifest?.sha256 ?? null }, why: null };
}

let proposals: Promise<CandidatesFile | null> | null = null;

/**
 * The proposals for the review screen as the alignment script wrote them, when
 * this copy has them and they were made from exactly the translation and the
 * course in hand. Null otherwise, and the screen works them out itself with the
 * same code. Read once, and only when the review screen asks.
 */
export function loadCandidates(): Promise<CandidatesFile | null> {
  const loaded = state.loaded;
  if (!loaded || !loaded.candidates) return Promise.resolve(null);
  proposals ??= (loaded.candidates === 'built-in' ? fetch(CANDIDATES_URL).then((r) => (r.ok ? (r.json() as Promise<unknown>) : null)) : getDb().privateFiles.get('translation-candidates').then((row) => (row ? (JSON.parse(row.text) as unknown) : null)))
    .then((file) => (isCandidatesFile(file) && file.sources.translation.sha256 === loaded.index.sha256 && file.sources.course.sha256 === loaded.courseSha256 ? file : null))
    .catch(() => null);
  return proposals;
}

function start(): void {
  const mine = (generation += 1);
  set({ status: 'loading', loaded: state.loaded, why: state.why });
  load()
    .then(({ loaded, why }) => {
      if (mine === generation) set({ status: loaded ? 'ready' : 'absent', loaded, why });
    })
    .catch((err) => {
      void logError('translation.load', err);
      if (mine === generation) set({ status: 'absent', loaded: null, why: 'not-on-device' });
    });
}

export function ensureTranslation(): void {
  if (state.status !== 'idle' || typeof window === 'undefined') return;
  start();
}

/** Look again: the translation or its proposals have just arrived on this device, or been removed from it. */
export function reloadTranslation(): void {
  if (typeof window === 'undefined') return;
  proposals = null;
  start();
}

export const translationNow = (): Loaded | null => state.loaded;
/** Why this device shows no translation, once that is known. */
export const translationAbsence = (): TranslationAbsence | null => (state.status === 'absent' ? state.why : null);
export function subscribeTranslation(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tests only. */
export function setTranslationForTest(loaded: Loaded | null): void {
  generation += 1;
  proposals = null;
  set({ status: loaded ? 'ready' : 'idle', loaded, why: null });
}

// ---------- review decisions kept on this device ----------

/** A decision that was taken back. Kept, so that the other devices take it back too. */
export interface ClearedDecision {
  id: string;
  status: 'cleared';
  reviewedAt: string;
}
export type StoredDecision = MappingReview | ClearedDecision;

/** Every decision on this device, with the ones taken back. Sync sends these. */
export async function storedDecisions(): Promise<StoredDecision[]> {
  const rows = await getDb().meta.where('key').startsWith(PREFIX).toArray();
  return rows.map((r) => r.value as StoredDecision);
}

/** The decisions that stand: what the review screen, the exercises and a backup see. */
export async function mappingReviews(): Promise<MappingReview[]> {
  return (await storedDecisions()).filter((d): d is MappingReview => d.status !== 'cleared');
}

export async function saveMappingReview(review: MappingReview): Promise<void> {
  await getDb().meta.put({ key: `${PREFIX}${review.id}`, value: review });
  await audit('mapping.review', review.id, 'ok', review.status);
}

export async function clearMappingReview(id: string, now = new Date()): Promise<void> {
  const cleared: ClearedDecision = { id, status: 'cleared', reviewedAt: now.toISOString() };
  await getDb().meta.put({ key: `${PREFIX}${id}`, value: cleared });
  await audit('mapping.review', id, 'ok', 'cleared');
}

/**
 * Take in decisions from a backup or from another device. For each link the
 * newer decision stands, whichever side it came from. Returns how many changed
 * what this device holds.
 */
export async function restoreMappingReviews(reviews: StoredDecision[]): Promise<number> {
  const db = getDb();
  return db.transaction('rw', db.meta, async () => {
    let changed = 0;
    for (const r of reviews) {
      const mine = (await db.meta.get(`${PREFIX}${r.id}`))?.value as StoredDecision | undefined;
      if (!mine || mine.reviewedAt < r.reviewedAt) {
        await db.meta.put({ key: `${PREFIX}${r.id}`, value: r });
        changed += 1;
      }
    }
    return changed;
  });
}

// ---------- which decisions the cloud copy is known to hold ----------

/** Decisions on this device that the database has not confirmed yet. */
export async function unsentDecisions(): Promise<StoredDecision[]> {
  const db = getDb();
  const [mine, sent] = await Promise.all([storedDecisions(), db.meta.where('key').startsWith(SENT_PREFIX).toArray()]);
  const known = new Map(sent.map((r) => [r.key.slice(SENT_PREFIX.length), r.value as string]));
  return mine.filter((d) => known.get(d.id) !== d.reviewedAt);
}

/** The database holds these decisions: it confirmed an upload of them, or they were read back from it. */
export async function markDecisionsSent(decisions: Pick<StoredDecision, 'id' | 'reviewedAt'>[]): Promise<void> {
  if (decisions.length > 0) await getDb().meta.bulkPut(decisions.map((d) => ({ key: `${SENT_PREFIX}${d.id}`, value: d.reviewedAt })));
}

/** Forget what the database was known to hold, when this device is linked afresh or unlinked. */
export async function forgetDecisionsSent(): Promise<void> {
  const db = getDb();
  await db.meta.bulkDelete(await db.meta.where('key').startsWith(SENT_PREFIX).primaryKeys());
}
