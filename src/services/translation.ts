import { buildTranslationIndex, isCandidatesFile, isMappingsFile, isTranslationFile, type CandidatesFile, type MappingReview, type TranslationIndex } from '@/domain/alignment';
import { sha256Hex } from '@/lib/hash';
import { getDb } from '@/storage/db';
import { audit, logError } from './logs';

// The English verse translation and the reviewed links into it.
//
// The translation is in a build only when the build was made to carry it
// (QCM_BUNDLE_TRANSLATION=1); the course manifest says whether it is. When it
// is not there, this does nothing and every exercise that would use it falls
// back to one that needs no translation.
//
// A person's review decisions are kept on this device in the small key-value
// table, one entry per mapping, and can be exported to be built into the app.

const MANIFEST_URL = '/course/manifest.json';
const TEXT_URL = '/course/translation-en.json';
const LINKS_URL = '/course/translation-links.json';
const CANDIDATES_URL = '/course/translation-candidates.json';
const PREFIX = 'mapping:';

interface Loaded {
  index: TranslationIndex;
  /** Mappings confirmed earlier and built into this copy of the app. */
  built: MappingReview[];
  /** This copy carries the proposals made by scripts/align-translation.mjs. */
  hasCandidates: boolean;
  /** The course this copy was built with, by the checksum of its pack. */
  courseSha256: string | null;
}
type State = { status: 'idle' | 'loading' | 'ready' | 'absent'; loaded: Loaded | null };
let state: State = { status: 'idle', loaded: null };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  for (const fn of listeners) fn();
};

const skipped = () => typeof window !== 'undefined' && !!(window as unknown as { __qcmSkipBundledCourse?: boolean }).__qcmSkipBundledCourse;

async function load(): Promise<Loaded | null> {
  if (skipped()) return null;
  const manifest = await fetch(MANIFEST_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const described = (manifest as { sha256?: string; translation?: { sha256: string; links?: boolean; candidates?: boolean } } | null)?.translation;
  if (!described) return null;
  const res = await fetch(TEXT_URL);
  if (!res.ok) return null;
  const text = await res.text();
  const sha = await sha256Hex(text);
  // The reviewed links count positions in one exact text; refuse any other.
  if (sha !== described.sha256) throw new Error('The translation file is not the one this build was made with.');
  const file: unknown = JSON.parse(text);
  if (!isTranslationFile(file)) return null;
  let built: MappingReview[] = [];
  if (described.links) {
    const links: unknown = await fetch(LINKS_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (isMappingsFile(links) && links.translation.sha256 === sha) built = links.mappings;
  }
  return { index: buildTranslationIndex(file, sha), built, hasCandidates: !!described.candidates, courseSha256: (manifest as { sha256?: string }).sha256 ?? null };
}

let proposals: Promise<CandidatesFile | null> | null = null;

/**
 * The proposals for the review screen as the alignment script wrote them, when
 * this copy carries them and they were made from exactly the translation and
 * the course in hand. Null otherwise, and the screen works them out itself
 * with the same code. Fetched once, and only when the review screen asks.
 */
export function loadCandidates(): Promise<CandidatesFile | null> {
  const loaded = state.loaded;
  if (!loaded || !loaded.hasCandidates) return Promise.resolve(null);
  proposals ??= fetch(CANDIDATES_URL)
    .then((r) => (r.ok ? r.json() : null))
    .then((file: unknown) => (isCandidatesFile(file) && file.sources.translation.sha256 === loaded.index.sha256 && file.sources.course.sha256 === loaded.courseSha256 ? file : null))
    .catch(() => null);
  return proposals;
}

export function ensureTranslation(): void {
  if (state.status !== 'idle' || typeof window === 'undefined') return;
  set({ status: 'loading', loaded: null });
  load()
    .then((loaded) => set({ status: loaded ? 'ready' : 'absent', loaded }))
    .catch((err) => {
      void logError('translation.load', err);
      set({ status: 'absent', loaded: null });
    });
}

export const translationNow = (): Loaded | null => state.loaded;
export function subscribeTranslation(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tests only. */
export function setTranslationForTest(loaded: Loaded | null): void {
  set({ status: loaded ? 'ready' : 'idle', loaded });
}

// ---------- review decisions kept on this device ----------

export async function mappingReviews(): Promise<MappingReview[]> {
  const rows = await getDb().meta.where('key').startsWith(PREFIX).toArray();
  return rows.map((r) => r.value as MappingReview);
}

export async function saveMappingReview(review: MappingReview): Promise<void> {
  await getDb().meta.put({ key: `${PREFIX}${review.id}`, value: review });
  await audit('mapping.review', review.id, 'ok', review.status);
}

export async function clearMappingReview(id: string): Promise<void> {
  await getDb().meta.delete(`${PREFIX}${id}`);
  await audit('mapping.review', id, 'ok', 'cleared');
}

/** Put decisions back from a backup. A decision already here wins if it is newer. */
export async function restoreMappingReviews(reviews: MappingReview[]): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.meta, async () => {
    for (const r of reviews) {
      const mine = (await db.meta.get(`${PREFIX}${r.id}`))?.value as MappingReview | undefined;
      if (!mine || mine.reviewedAt < r.reviewedAt) await db.meta.put({ key: `${PREFIX}${r.id}`, value: r });
    }
  });
}
