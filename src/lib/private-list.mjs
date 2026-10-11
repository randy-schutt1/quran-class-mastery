// The list of the owner's own files in private storage, and how the files are
// cut up to be stored there. Plain JavaScript, so that the script that prepares
// and uploads them (scripts/private-files.mjs) and the app that downloads them
// (src/services/private-files.ts) read one definition.

/** Largest piece a file is stored in. Under the smallest per-file limit a storage plan sets. */
export const PART_BYTES = 40 * 1024 * 1024;

/** A PDF larger than this is listed for the owner to fetch on request, not fetched by itself. */
export const ON_REQUEST_BYTES = 60 * 1024 * 1024;

const isHash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const isPath = (v) => typeof v === 'string' && /^v1\/[A-Za-z0-9._/-]+$/.test(v) && !v.includes('..');
const isSize = (v) => typeof v === 'number' && Number.isInteger(v) && v > 0;
const isStored = (v) => !!v && isPath(v.path) && isSize(v.bytes) && isHash(v.sha256);

/** The list as the database hands it over, or null if it is not one the app can act on. */
export function parsePrivateList(value) {
  const v = value;
  if (!v || v.format !== 'qcm-private-files' || v.version !== 1 || !Array.isArray(v.pdfs)) return null;
  if (v.translation != null && !(isStored(v.translation) && typeof v.translation.key === 'string' && typeof v.translation.version === 'string')) return null;
  if (v.candidates != null && !(isStored(v.candidates) && isHash(v.candidates.translationSha256) && isHash(v.candidates.courseSha256))) return null;
  for (const p of v.pdfs) {
    if (!p || typeof p.name !== 'string' || !/\.pdf$/i.test(p.name) || !isSize(p.bytes) || !isHash(p.sha256) || typeof p.onRequest !== 'boolean' || !Array.isArray(p.parts) || p.parts.length === 0) return null;
    if (!p.parts.every(isStored) || p.parts.reduce((n, part) => n + part.bytes, 0) !== p.bytes) return null;
  }
  return { format: 'qcm-private-files', version: 1, madeAt: String(v.madeAt ?? ''), translation: v.translation ?? null, candidates: v.candidates ?? null, pdfs: v.pdfs };
}

/** The sizes of the pieces a file of this many bytes is stored in, in order. */
export function partSizes(bytes, partBytes = PART_BYTES) {
  const out = [];
  for (let left = bytes; left > 0; left -= partBytes) out.push(Math.min(left, partBytes));
  return out;
}

/**
 * The proposals for reviewing translation links, without the words of the
 * independent word-by-word gloss. The places that gloss points at stay, as
 * positions; its text is not carried off the machine that made the proposals.
 */
export function withoutGlossText(file) {
  return {
    ...file,
    note: 'Proposals for a person to decide on in Owner tools, made by scripts/align-translation.mjs. Positions in each verse only: no translation text, and none of the words of the word-by-word source that some positions were found with. A proposal is not a link and is never used in an exercise.',
    candidates: file.candidates.map((c) => {
      const rest = { ...c };
      delete rest.gloss;
      return rest;
    }),
  };
}
