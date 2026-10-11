// Types for private-list.mjs, which is plain JavaScript so that Node scripts can load it as it is.
import type { CandidatesFile } from '@/domain/alignment';

/** One stored object: where it is in the bucket, its size and its checksum. */
export interface StoredObject {
  path: string;
  bytes: number;
  sha256: string;
}

export interface PrivatePdf {
  name: string;
  bytes: number;
  sha256: string;
  /** Fetched only when the owner asks for it in the Library. */
  onRequest: boolean;
  /** The file in order, in pieces small enough for the storage to hold. */
  parts: StoredObject[];
}

/** What the storage holds, as scripts/private-files.mjs wrote it into the database after an upload. */
export interface PrivateList {
  format: 'qcm-private-files';
  version: 1;
  madeAt: string;
  translation: (StoredObject & { key: string; version: string }) | null;
  candidates: (StoredObject & { translationSha256: string; courseSha256: string }) | null;
  pdfs: PrivatePdf[];
}

export const PART_BYTES: number;
export const ON_REQUEST_BYTES: number;
/** The list as the database hands it over, or null if it is not one the app can act on. */
export function parsePrivateList(value: unknown): PrivateList | null;
/** The sizes of the pieces a file of this many bytes is stored in, in order. */
export function partSizes(bytes: number, partBytes?: number): number[];
/** The proposals without the words of the independent word-by-word gloss; the places it points at stay. */
export function withoutGlossText(file: CandidatesFile): CandidatesFile;
