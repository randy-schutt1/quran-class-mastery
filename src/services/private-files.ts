import type { SourceInfo } from '@/domain/types';
import { sha256Hex } from '@/lib/hash';
import { parsePrivateList, type PrivateList as PrivateManifest, type PrivatePdf, type StoredObject as PrivateText } from '@/lib/private-list.mjs';
import { getDb } from '@/storage/db';
import { CloudError, cloudConfig, cloudTimeout, cloudTransport, deadline, DOWNLOAD_IDLE_MS, type CloudConfig, type CloudProblem } from './cloud';
import { addLibraryFile, type AddFileResult } from './library';
import { audit, logError } from './logs';
import { currentSyncCode, looksLikeSyncCode } from './sync';
import { reloadTranslation } from './translation';

// The owner's own files, on every device.
//
// The verse translation and the course PDFs may be used by the owner for
// personal study only. They are therefore not in the hosted app, which anyone
// with the address can open. They sit in a private storage bucket in the
// owner's database project, and that storage hands them only to a caller who
// presents the sync code (supabase/migrations/…_private_files.sql). A device
// that has the code asks the database what is there (so that nothing is ever
// requested that is not), fetches what it lacks and keeps it in this browser:
//
//   the translation and the proposals for reviewing links, as text, in the
//     privateFiles table, each under the checksum it was checked against;
//   the PDFs in the Library, like a file the owner added by hand.
//
// A PDF marked "on request" in the storage's list (the scanned mushaf, which is
// very large and which nothing links to) is listed in the Library and fetched
// only when the owner asks.
//
// Everything is checked against the checksum in the storage's list before it is
// kept. Nothing here uploads anything.

export const BUCKET = 'quran-mastery';

const META = {
  manifest: 'files.manifest',
  /** Checksums of PDFs this device has taken from the storage once. One the owner removed is not fetched again by itself. */
  fetched: 'files.fetched',
} as const;

export type { PrivateList as PrivateManifest, PrivatePdf, StoredObject as PrivateText } from '@/lib/private-list.mjs';

/** The storage's list, or null if it is not one this app can trust to act on. */
export const parseManifest = parsePrivateList;

/** Fetch one stored file. Null when the storage has no such file for this caller. */
export type FilesTransport = (path: string, code: string, onBytes?: (received: number) => void) => Promise<Blob | null>;

export function httpFilesTransport(config: CloudConfig): FilesTransport {
  return async (path, code, onBytes) => {
    // The limit is on silence: first on the wait for an answer, then on each wait for more of the file.
    const limit = deadline(cloudTimeout(DOWNLOAD_IDLE_MS));
    try {
      let response: Response;
      try {
        response = await fetch(`${config.url}/storage/v1/object/authenticated/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
          // These are the owner's own files: no second copy in the browser's cache.
          cache: 'no-store',
          headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, 'x-qcm-key': code },
          signal: limit.signal,
        });
      } catch {
        if (limit.expired()) throw new CloudError('timeout', 'The file storage did not answer in time.');
        throw new CloudError('offline', 'The file storage could not be reached.');
      }
      // The storage answers "not found" both for a file that is not there and for one this caller may not read.
      if (response.status === 400 || response.status === 404) return null;
      if (!response.ok) {
        if (response.status >= 500 || response.status === 429 || response.status === 408) throw new CloudError('unavailable', `The file storage answered ${response.status}.`);
        throw new CloudError('rejected', `The file storage answered ${response.status}.`);
      }
      try {
        if (!response.body) return await response.blob();
        const reader = response.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;
        for (;;) {
          limit.touch();
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value as BlobPart);
          received += value.byteLength;
          onBytes?.(received);
        }
        return new Blob(chunks, { type: response.headers.get('content-type') ?? 'application/octet-stream' });
      } catch {
        if (limit.expired()) throw new CloudError('timeout', 'The download stopped arriving.');
        throw new CloudError('offline', 'The download was cut off.');
      }
    } finally {
      limit.clear();
    }
  };
}

let transportOverride: FilesTransport | null = null;

/** Tests only: read files from memory instead of the network. */
export function setFilesTransportForTest(transport: FilesTransport | null): void {
  transportOverride = transport;
}

function filesTransport(): FilesTransport | null {
  if (transportOverride) return transportOverride;
  const config = cloudConfig();
  return config ? httpFilesTransport(config) : null;
}

/**
 * The code this device reads the files with: its sync code. The browser tests
 * that check the live site supply a code of their own that can read the files
 * and nothing else, so that they never touch the study history.
 */
export async function filesCode(): Promise<string | null> {
  const given = typeof window === 'undefined' ? undefined : (window as unknown as { __qcmFilesCode?: unknown }).__qcmFilesCode;
  if (typeof given === 'string' && looksLikeSyncCode(given)) return given.trim();
  return currentSyncCode();
}

export type FilesPhase =
  /** Nothing has been asked yet. */
  | 'idle'
  /** This copy of the app is not connected to a database, so it has no storage to ask. */
  | 'unavailable'
  /** This device has no sync code. */
  | 'off'
  /** Asking the storage, or downloading. */
  | 'working'
  /** This device has everything the storage offers, apart from files fetched on request. */
  | 'ready'
  /** The storage accepts this device's code and holds nothing yet. */
  | 'empty'
  /** The storage does not accept this device's code. */
  | 'refused'
  /** The storage could not be reached, or a download was cut off. What arrived whole was kept. */
  | 'offline'
  /** Something else stopped it; `problems` says what. */
  | 'failed';

export interface FilesState {
  phase: FilesPhase;
  /** What the storage holds, as last read (kept on the device, so the Library can list it without a connection). */
  manifest: PrivateManifest | null;
  /** The file being downloaded now. */
  doing: { name: string; received: number; total: number } | null;
  /** What went wrong, in words for the owner. */
  problems: string[];
  checkedAt: string | null;
}

let state: FilesState = { phase: 'idle', manifest: null, doing: null, problems: [], checkedAt: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<FilesState>) => {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
};

export const filesNow = (): FilesState => state;
export function subscribeFiles(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tests only. */
export function resetFilesStateForTest(): void {
  state = { phase: 'idle', manifest: null, doing: null, problems: [], checkedAt: null };
  running = null;
}

/** One stored file, whole and checked. */
async function fetchChecked(files: FilesTransport, code: string, part: PrivateText, label: string, onBytes?: (received: number) => void): Promise<Blob> {
  const blob = await files(part.path, code, onBytes);
  if (!blob) throw new Error(`“${label}” is listed in your storage but could not be found there. On the Mac, run: npm run files:upload`);
  if (blob.size !== part.bytes || (await sha256Hex(await blob.arrayBuffer())) !== part.sha256) throw new Error(`“${label}” did not arrive as it was stored (its checksum differs). It was not kept. Try again; if it happens again, upload it again from the Mac.`);
  return blob;
}

/** The translation and its proposals. A file that does not arrive whole is reported and the next one is still tried. */
async function fetchTexts(manifest: PrivateManifest, files: FilesTransport, code: string): Promise<string[]> {
  const db = getDb();
  const problems: string[] = [];
  let changed = false;
  for (const [name, wanted, label] of [
    ['translation', manifest.translation, 'the verse translation'],
    ['translation-candidates', manifest.candidates, 'the proposed links'],
  ] as const) {
    if (!wanted || (await db.privateFiles.get(name))?.sha256 === wanted.sha256) continue;
    set({ doing: { name: label, received: 0, total: wanted.bytes } });
    try {
      const blob = await fetchChecked(files, code, wanted, label, (received) => set({ doing: { name: label, received, total: wanted.bytes } }));
      await db.privateFiles.put({ name, sha256: wanted.sha256, text: await blob.text(), fetchedAt: new Date().toISOString() });
      await audit('files.fetch', name, 'ok', `${Math.round(wanted.bytes / 1024)} KB`);
      changed = true;
    } catch (err) {
      // A lost connection ends the whole round; what has arrived so far is still put to use.
      if (err instanceof CloudError) {
        if (changed) reloadTranslation();
        throw err;
      }
      problems.push((err as Error).message);
    }
  }
  set({ doing: null });
  if (changed) reloadTranslation();
  return problems;
}

async function fetchedBefore(): Promise<string[]> {
  return ((await getDb().meta.get(META.fetched))?.value as string[] | undefined) ?? [];
}

/** Download one PDF from the storage, in its pieces, and put it in the Library. */
async function fetchPdf(pdf: PrivatePdf, files: FilesTransport, code: string, sources: SourceInfo[]): Promise<AddFileResult> {
  const db = getDb();
  const have = await db.libraryFiles.where('sha256').equals(pdf.sha256).first();
  if (have) return { ok: true, duplicate: true, file: have, message: `“${pdf.name}” is already in the library.` };
  const pieces: Blob[] = [];
  let before = 0;
  set({ doing: { name: pdf.name, received: 0, total: pdf.bytes } });
  for (const part of pdf.parts) {
    const base = before;
    pieces.push(await fetchChecked(files, code, part, pdf.name, (received) => set({ doing: { name: pdf.name, received: base + received, total: pdf.bytes } })));
    before += part.bytes;
    set({ doing: { name: pdf.name, received: before, total: pdf.bytes } });
  }
  const result = await addLibraryFile(new Blob(pieces, { type: 'application/pdf' }), pdf.name, sources);
  if (result.ok && result.file && !result.duplicate) {
    // A very large file can be stored without the browser managing to hash it whole. Every piece was checked, so it is the stored file.
    if (!result.file.sha256) await db.libraryFiles.update(result.file.id, { sha256: pdf.sha256, sourceId: result.file.sourceId ?? sources.find((s) => s.sha256 === pdf.sha256)?.id ?? null });
    await db.meta.put({ key: META.fetched, value: [...new Set([...(await fetchedBefore()), pdf.sha256])] });
    await audit('files.fetch', pdf.name.replace(/[^\x20-\x7e]/g, '?'), 'ok', `${Math.round(pdf.bytes / 1024)} KB`);
  }
  return result;
}

const PROBLEM: Record<CloudProblem, string> = {
  offline: 'Your file storage could not be reached, or a download was cut off. What arrived whole was kept; the rest is fetched the next time the app is opened with a connection.',
  timeout: 'Your file storage stopped answering part-way. What arrived whole was kept; the rest is fetched the next time the app is opened, or when you ask again.',
  'not-registered': 'Your file storage no longer opens for this device.',
  unavailable: 'Your file storage is busy or not responding. The app will try again the next time it is opened.',
  rejected: 'Your file storage refused the request.',
};

async function run(sources: SourceInfo[]): Promise<FilesState> {
  const db = getDb();
  const files = filesTransport();
  const rpc = cloudTransport();
  const kept = parseManifest((await db.meta.get(META.manifest))?.value);
  if (!files || !rpc) {
    set({ phase: 'unavailable', manifest: kept, doing: null, problems: [] });
    return state;
  }
  const code = await filesCode();
  if (!code) {
    set({ phase: 'off', manifest: kept, doing: null, problems: [] });
    return state;
  }
  set({ phase: 'working', manifest: kept, problems: [] });
  const problems: string[] = [];
  try {
    // The database says whether this caller may read the files and what is there, so nothing is asked for that is not.
    const answer = (await rpc('files', {}, code).catch((err) => {
      // A database that cannot answer that yet has no files either.
      if (err instanceof CloudError && err.code === 'PGRST202') return { allowed: true, list: null };
      throw err;
    })) as { allowed?: boolean; list?: unknown } | null;
    if (!answer || answer.allowed !== true || answer.list == null) {
      set({ phase: answer?.allowed === true ? 'empty' : 'refused', doing: null, checkedAt: new Date().toISOString() });
      return state;
    }
    const manifest = parseManifest(answer.list);
    if (!manifest) throw new Error('The list of files in your storage is in a form this copy of the app does not understand. Update the app, or upload the files again from the Mac.');
    await db.meta.put({ key: META.manifest, value: manifest });
    set({ manifest });
    problems.push(...(await fetchTexts(manifest, files, code)));
    const before = await fetchedBefore();
    for (const pdf of manifest.pdfs) {
      if (pdf.onRequest || before.includes(pdf.sha256)) continue;
      try {
        const result = await fetchPdf(pdf, files, code, sources);
        if (!result.ok) problems.push(result.message);
      } catch (err) {
        if (err instanceof CloudError) throw err;
        problems.push((err as Error).message);
      }
    }
    set({ phase: problems.length > 0 ? 'failed' : 'ready', doing: null, problems, checkedAt: new Date().toISOString() });
  } catch (err) {
    const problem = err instanceof CloudError ? err.problem : null;
    if (!problem) void logError('files.refresh', err);
    set({ phase: problem === 'offline' || problem === 'timeout' ? 'offline' : problem === 'not-registered' ? 'refused' : 'failed', doing: null, problems: [...problems, problem ? PROBLEM[problem] : (err as Error).message], checkedAt: new Date().toISOString() });
  }
  return state;
}

let running: Promise<FilesState> | null = null;

/**
 * Ask the storage what it holds and fetch what this device lacks. Safe to call
 * at any time and any number of times; it never throws. `sources` are the
 * course's sources, so that an arriving PDF is tied to the one it is.
 */
export function refreshPrivateFiles(sources: SourceInfo[] = []): Promise<FilesState> {
  running ??= run(sources).finally(() => {
    running = null;
  });
  return running;
}

/** Whether a download is under way right now. The page is not loaded again while one is. */
export function filesAreRunning(): boolean {
  return running !== null || state.doing !== null;
}

/** Fetch one PDF the owner asked for in the Library: one kept for asking, or one that was removed from this device. */
export async function fetchPdfOnRequest(sha256: string, sources: SourceInfo[]): Promise<AddFileResult> {
  const pdf = state.manifest?.pdfs.find((p) => p.sha256 === sha256);
  const files = filesTransport();
  const code = await filesCode();
  if (!pdf || !files || !code) return { ok: false, message: 'That file is not on offer from your storage right now. Check that your profile is open on this device, then try again.' };
  if (running) await running;
  try {
    return await fetchPdf(pdf, files, code, sources);
  } catch (err) {
    if (!(err instanceof CloudError)) void logError('files.fetch', err);
    return { ok: false, message: `${err instanceof CloudError ? PROBLEM[err.problem] : (err as Error).message} “${pdf.name}” was not added; the rest of your library is unchanged.` };
  } finally {
    set({ doing: null });
  }
}

/** Remove the owner's own texts from this device, when it is reset. The Library is cleared by its own choice. */
export async function forgetPrivateFiles(): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.privateFiles, db.meta, async () => {
    await db.privateFiles.clear();
    await db.meta.bulkDelete(Object.values(META));
  });
  set({ phase: 'idle', manifest: null, doing: null, problems: [], checkedAt: null });
  reloadTranslation();
}
