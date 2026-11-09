import { buildQuranIndex, isLinksFile, type QuranIndex } from '@/domain/quran';
import { isRepeatedFile, type RepeatedFile } from '@/domain/repeated';
import { sha256Hex } from '@/lib/hash';
import { logError } from './logs';

// Loads the Qur'an text and its links, which ship with the app as two static
// files, and keeps the result for as long as the page is open. They are
// fetched from the server the first time a screen needs them.

const LINKS_URL = '/course/ayah-links.json';
const TEXT_URL = '/course/quran-uthmani.txt';

type State = { status: 'idle' | 'loading' | 'ready' | 'absent'; index: QuranIndex | null };
let state: State = { status: 'idle', index: null };
const listeners = new Set<() => void>();

const set = (next: State) => {
  state = next;
  for (const fn of listeners) fn();
};

/** Browser tests that study a synthetic course turn the built-in course, and this with it, off. */
const skipped = () => typeof window !== 'undefined' && !!(window as unknown as { __qcmSkipBundledCourse?: boolean }).__qcmSkipBundledCourse;

async function load(): Promise<QuranIndex | null> {
  if (skipped()) return null;
  const [linksRes, textRes] = await Promise.all([fetch(LINKS_URL), fetch(TEXT_URL)]);
  if (!linksRes.ok || !textRes.ok) return null;
  const [links, text] = [await linksRes.json(), await textRes.text()];
  if (!isLinksFile(links)) return null;
  // The links count tokens of one exact text; refuse any other.
  if ((await sha256Hex(text)) !== links.sources.text.sha256) throw new Error("The Qur'an text file does not match the links made from it.");
  return buildQuranIndex(text, links);
}

/** Start loading if that has not happened yet. Safe to call from anywhere, any number of times. */
export function ensureQuran(): void {
  if (state.status !== 'idle' || typeof window === 'undefined') return;
  set({ status: 'loading', index: null });
  load()
    .then((index) => set({ status: index ? 'ready' : 'absent', index }))
    .catch((err) => {
      void logError('quran.load', err);
      set({ status: 'absent', index: null });
    });
}

export const quranNow = (): QuranIndex | null => state.index;
export const quranStatus = (): State['status'] => state.status;

export function subscribeQuran(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tests only. */
export function setQuranForTest(index: QuranIndex | null): void {
  set({ status: index ? 'ready' : 'idle', index });
}

// ---------------------------------------------------------------- the ayahs the Qur'an repeats

const REPEATED_URL = '/course/repeated-ayahs.json';
let repeated: Promise<RepeatedFile | null> | null = null;

/** The Top 50 Verses list's places, fetched once. Null where the build has none. */
export function loadRepeated(): Promise<RepeatedFile | null> {
  if (skipped() || typeof window === 'undefined') return Promise.resolve(null);
  repeated ??= fetch(REPEATED_URL)
    .then(async (res) => {
      if (!res.ok) return null;
      const file: unknown = await res.json();
      return isRepeatedFile(file) ? file : null;
    })
    .catch((err) => {
      void logError('quran.repeated', err);
      repeated = null;
      return null;
    });
  return repeated;
}
