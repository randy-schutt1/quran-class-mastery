import type { LibraryFileRow, SourceInfo } from '@/domain/types';
import { sha256Hex } from '@/lib/hash';
import { newId } from '@/lib/random';
import { describeStorageError, getDb } from '@/storage/db';
import { audit } from './logs';

// The reference library, kept in this browser. A file gets here in one of
// three ways: the owner picks it; on the owner's Mac the local launcher offers
// it; or it arrives from the owner's private storage on a device that has the
// sync code (services/private-files.ts). Nothing here uploads anything.

export const LARGE_FILE_BYTES = 60 * 1024 * 1024;
export const MAX_FILE_BYTES = 400 * 1024 * 1024;
/** Largest file stored as an ArrayBuffer when a browser refuses Blobs. */
export const MAX_BUFFER_BYTES = 100 * 1024 * 1024;

export interface AddFileResult {
  ok: boolean;
  message: string;
  file?: LibraryFileRow;
  duplicate?: boolean;
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'file').slice(0, 120);
}

async function looksLikePdf(blob: Blob): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  const text = String.fromCharCode(...head);
  return text.includes('%PDF-');
}

/** Store one picked file. Either the file and its record are both saved, or nothing changes. */
export async function addLibraryFile(blob: Blob, rawName: string, sources: SourceInfo[], now = new Date()): Promise<AddFileResult> {
  const name = sanitizeFileName(rawName);
  if (blob.size === 0) return { ok: false, message: `"${name}" is empty and was not added.` };
  if (blob.size > MAX_FILE_BYTES) return { ok: false, message: `"${name}" is larger than ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB and was not added. Your library is unchanged.` };
  const isPdf = /\.pdf$/i.test(name) || blob.type === 'application/pdf';
  if (!isPdf) return { ok: false, message: `"${name}" is not a PDF. Only PDF references can be added.` };
  if (!(await looksLikePdf(blob))) return { ok: false, message: `"${name}" does not look like a readable PDF (it may be damaged). It was not added and your library is unchanged.` };
  const db = getDb();
  // Reading the whole file is needed for its hash and for the ArrayBuffer
  // fallback. Very large files can fail here on some devices; then the file
  // is stored without a hash, if the browser can store it as a Blob at all.
  let data: ArrayBuffer | null = null;
  try {
    data = await blob.arrayBuffer();
  } catch {
    data = null;
  }
  let sha = '';
  try {
    if (data) sha = await sha256Hex(data);
  } catch {
    sha = '';
  }
  if (sha) {
    const dup = await db.libraryFiles.where('sha256').equals(sha).first();
    if (dup) return { ok: true, duplicate: true, file: dup, message: `"${name}" is already in the library as "${dup.name}".` };
  }
  const source = sources.find((s) => (sha && s.sha256 === sha) || (s.fileName && s.fileName.toLowerCase() === name.toLowerCase()));
  const file: LibraryFileRow = { id: newId(), name, mime: 'application/pdf', size: blob.size, sha256: sha, sourceId: source?.id ?? null, addedAt: now.toISOString() };
  const store = (row: { blob?: Blob; data?: ArrayBuffer }) =>
    db.transaction('rw', db.libraryFiles, db.libraryBlobs, async () => {
      await db.libraryBlobs.put({ id: file.id, mime: 'application/pdf', ...row });
      await db.libraryFiles.put(file);
    });
  try {
    await store({ blob: new Blob([blob], { type: 'application/pdf' }) });
  } catch (blobErr) {
    // Each attempt is its own transaction, so a refused Blob leaves nothing behind.
    try {
      if (!data || data.byteLength > MAX_BUFFER_BYTES) throw blobErr;
      await store({ data });
    } catch (err) {
      const detail = describeStorageError(err);
      await audit('library.add', name.replace(/[^\x20-\x7e]/g, '?'), 'failed', detail);
      const reason = /Blob\/File|UnknownError|DataCloneError/i.test(detail)
        ? `This browser would not store the file${blob.size > MAX_BUFFER_BYTES ? ' (files this large can fail in Safari, and any file can fail in a private window)' : ''}.`
        : detail;
      return { ok: false, message: `${reason} "${name}" was not added; the rest of your library is unchanged.` };
    }
  }
  await audit('library.add', file.id, 'ok', `${Math.round(blob.size / 1024)} KB${source ? `, matched ${source.id}` : ''}${source?.sha256 && sha === source.sha256 ? ' by hash' : ''}`);
  const matched = source ? (source.sha256 && sha === source.sha256 ? ' It matches a course source exactly (same file hash).' : ' It was linked to a course source by file name; the contents were not confirmed identical.') : '';
  return { ok: true, file, message: `Added "${name}".${matched}` };
}

export async function removeLibraryFile(id: string): Promise<void> {
  const db = getDb();
  await db.transaction('rw', db.libraryFiles, db.libraryBlobs, async () => {
    await db.libraryFiles.delete(id);
    await db.libraryBlobs.delete(id);
  });
  await audit('library.remove', id, 'ok');
}

export async function setLibrarySource(id: string, sourceId: string | null): Promise<void> {
  await getDb().libraryFiles.update(id, { sourceId });
}

export async function openLibraryBlob(id: string): Promise<Blob | null> {
  const row = await getDb().libraryBlobs.get(id);
  if (row?.blob) return row.blob;
  return row?.data ? new Blob([row.data], { type: row.mime || 'application/pdf' }) : null;
}

export async function fetchLocalMaterial(name: string): Promise<Blob> {
  const res = await fetch(`/__local/material/${encodeURIComponent(name)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`"${name}" could not be read from this Mac.`);
  return res.blob();
}

export interface StorageHealth {
  ok: boolean;
  detail: string;
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean | null;
  probeMs: number | null;
}

/** Real read/write probe against this browser's database. */
export async function probeStorage(): Promise<StorageHealth> {
  const base: StorageHealth = { ok: false, detail: '', usageBytes: null, quotaBytes: null, persisted: null, probeMs: null };
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      base.usageBytes = est.usage ?? null;
      base.quotaBytes = est.quota ?? null;
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) base.persisted = await navigator.storage.persisted();
  } catch {
    // Estimates are optional; the probe below is what matters.
  }
  try {
    const db = getDb();
    const start = performance.now();
    const key = `probe-${Date.now()}`;
    await db.meta.put({ key, value: 'ok' });
    const back = await db.meta.get(key);
    await db.meta.delete(key);
    base.probeMs = Math.round(performance.now() - start);
    base.ok = back?.value === 'ok';
    base.detail = base.ok ? 'Wrote, read and removed a test record.' : 'The test record did not read back.';
  } catch (err) {
    base.detail = describeStorageError(err);
  }
  return base;
}

/** Largest file added to the Library without being asked for. */
export const AUTO_ADD_MAX_BYTES = 60 * 1024 * 1024;

/**
 * On the owner's Mac the local launcher offers the reference PDFs. Add the
 * ones that are not huge to the Library once, so source links work without a
 * manual step. Runs at most once per browser; failures are left for the
 * Library screen to report when the owner adds a file by hand.
 */
export async function autoAddLocalMaterials(materials: { name: string; bytes: number }[], sources: SourceInfo[]): Promise<number> {
  const db = getDb();
  if ((await db.meta.get('libraryAutoAdded'))?.value) return 0;
  if ((await db.libraryFiles.count()) > 0) return 0;
  let added = 0;
  for (const m of materials.filter((x) => x.bytes <= AUTO_ADD_MAX_BYTES)) {
    try {
      const r = await addLibraryFile(await fetchLocalMaterial(m.name), m.name, sources);
      if (r.ok && !r.duplicate) added += 1;
    } catch {
      // Leave it for a manual add.
    }
  }
  await db.meta.put({ key: 'libraryAutoAdded', value: new Date().toISOString() });
  if (added > 0) await audit('library.auto-add', 'local materials', 'ok', `${added} file(s)`);
  return added;
}
