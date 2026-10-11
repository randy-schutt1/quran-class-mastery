import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CandidatesFile } from '@/domain/alignment';
import { ON_REQUEST_BYTES, PART_BYTES, parsePrivateList, partSizes, withoutGlossText, type PrivateList, type PrivatePdf } from '@/lib/private-list.mjs';
import { resetData } from '@/services/backup';
import { CloudError, setCloudTransportForTest, type CloudTransport } from '@/services/cloud';
import { openLibraryBlob, removeLibraryFile } from '@/services/library';
import { fetchPdfOnRequest, refreshPrivateFiles, resetFilesStateForTest, setFilesTransportForTest, type FilesTransport } from '@/services/private-files';
import { linkDevice, turnOnSync } from '@/services/sync';
import { ensureTranslation, loadCandidates, reloadTranslation, setTranslationForTest, subscribeTranslation, translationAbsence, translationNow } from '@/services/translation';
import type { AppDb } from '@/storage/db';
import { CloudCallError, createFakeCloud, type FakeCloud } from '../shared/fake-cloud';
import { freshDb } from './fixtures';

// The owner's own files, from private storage to a device. The database is the
// real migration on an in-process Postgres; the bucket is the stand-in in
// tests/shared/fake-cloud.ts, which hands a file over only when the bucket's
// rule shows it to the caller. Every file here is invented for the test: there
// is no course text, no translation text and no real PDF.

const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const bytes = (text: string) => new TextEncoder().encode(text);
const pdfBytes = (label: string, size = 64) => bytes(`%PDF-1.4 ${label} `.padEnd(size, '.'));

const TRANSLATION = `${JSON.stringify({
  format: 'qcm-translation',
  version: 1,
  language: 'en',
  source: { name: 'Test source', key: 'english_test', title: 'Invented verses', version: '9.9', lastUpdate: '2026-01-01', retrievedAt: '2026-10-11', page: 'https://example.test' },
  ayahs: [[1, 1, 'An invented line for a test.', '']],
})}\n`;
const COURSE_SHA = 'c'.repeat(64);

function candidatesFile(translationSha: string, courseSha = COURSE_SHA): CandidatesFile {
  return {
    format: 'qcm-translation-candidates',
    version: 1,
    sources: { course: { id: 'synthetic', version: '1', sha256: courseSha }, links: { sha256: 'd'.repeat(64) }, translation: { key: 'english_test', version: '9.9', sha256: translationSha }, wordByWord: { name: 'A word-by-word source', sha256: 'e'.repeat(64) } },
    counts: { entries: 2, withAyah: 2, candidates: 2, unique: 1, ambiguous: 0, divergent: 1, entriesWithUnique: 1 },
    candidates: [
      { id: '1:1:0:w1', vocabId: 'w1', exampleId: 'quran:1:1', segmentIndex: 0, token: 0, kind: 'unique', spans: [{ start: 3, end: 11 }], gloss: 'the words of the second source', supported: [0] },
      { id: '1:1:1:w2', vocabId: 'w2', exampleId: 'quran:1:1', segmentIndex: 1, token: 1, kind: 'divergent', spans: [], gloss: 'more of its words', suggested: [{ start: 12, end: 16 }] },
    ],
  };
}

let cloud: FakeCloud;
let db: AppDb;
let online = true;
let asked: string[] = [];
let cutAfter = Number.POSITIVE_INFINITY;

const rpc: CloudTransport = async (fn, args, code) => {
  if (!online) throw new CloudError('offline', 'The database could not be reached.');
  try {
    return await cloud.call(fn, args, code);
  } catch (error) {
    if (error instanceof CloudCallError) throw new CloudError(error.code === '42501' ? 'not-registered' : 'rejected', error.message, error.code);
    throw error;
  }
};

const files: FilesTransport = async (path, code, onBytes) => {
  if (!online || asked.length >= cutAfter) throw new CloudError('offline', 'The file storage could not be reached.');
  asked.push(path);
  const data = await cloud.files.get(path, code);
  if (!data) return null;
  onBytes?.(data.byteLength);
  return new Blob([data as BlobPart]);
};

/** Put a set of invented files in the bucket and tell the database, as the upload script does. */
async function stock(opts: { tamper?: string; bigParts?: number } = {}): Promise<PrivateList> {
  const translation = bytes(TRANSLATION);
  const proposals = bytes(`${JSON.stringify(withoutGlossText(candidatesFile(sha(translation))))}\n`);
  const pdf = async (name: string, data: Uint8Array, onRequest: boolean, pieces = 1): Promise<PrivatePdf> => {
    const whole = sha(data);
    const parts = [];
    let at = 0;
    for (const [i, size] of partSizes(data.byteLength, Math.ceil(data.byteLength / pieces)).entries()) {
      const piece = data.subarray(at, at + size);
      const path = `v1/pdf/${whole}/${String(i).padStart(3, '0')}`;
      await cloud.files.put(path, piece);
      parts.push({ path, bytes: size, sha256: sha(piece) });
      at += size;
    }
    return { name, bytes: data.byteLength, sha256: whole, onRequest, parts };
  };
  const list: PrivateList = {
    format: 'qcm-private-files',
    version: 1,
    madeAt: '2026-10-11T12:00:00.000Z',
    translation: { path: `v1/translation/${sha(translation)}.json`, bytes: translation.byteLength, sha256: sha(translation), key: 'english_test', version: '9.9' },
    candidates: { path: `v1/translation/candidates-${sha(proposals)}.json`, bytes: proposals.byteLength, sha256: sha(proposals), translationSha256: sha(translation), courseSha256: COURSE_SHA },
    pdfs: [await pdf('synthetic.pdf', pdfBytes('workbook'), false), await pdf('second.pdf', pdfBytes('second list', 200), false), await pdf('large.pdf', pdfBytes('large scan', 900), true, opts.bigParts ?? 4)],
  };
  await cloud.files.put(list.translation!.path, opts.tamper === 'translation' ? bytes(TRANSLATION.replace('invented', 'altered!')) : translation);
  await cloud.files.put(list.candidates!.path, proposals);
  if (opts.tamper === 'pdf') await cloud.files.put(list.pdfs[1].parts[0].path, pdfBytes('someone else', 200));
  await cloud.files.list(list);
  return list;
}

const sources = async () => (await db.packs.toArray())[0].sources;
const library = async () => (await db.libraryFiles.toArray()).map((f) => f.name).sort();

beforeAll(() => {
  setCloudTransportForTest(rpc);
  setFilesTransportForTest(files);
});

afterAll(() => {
  setCloudTransportForTest(null);
  setFilesTransportForTest(null);
});

beforeEach(async () => {
  cloud = await createFakeCloud();
  ({ db } = await freshDb({ lessons: 1, wordsPerLesson: 3 }));
  online = true;
  asked = [];
  cutAfter = Number.POSITIVE_INFINITY;
  resetFilesStateForTest();
  setTranslationForTest(null);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await cloud.close();
});

describe('the list of the owner’s files', () => {
  it('accepts what the upload script writes and refuses anything it could not act on safely', async () => {
    const list = await stock();
    expect(parsePrivateList(list)).toEqual(list);
    expect(parsePrivateList(JSON.parse(JSON.stringify(list)))).toEqual(list);
    const broken = (change: (l: PrivateList) => void) => {
      const copy = JSON.parse(JSON.stringify(list)) as PrivateList;
      change(copy);
      return parsePrivateList(copy);
    };
    expect(parsePrivateList(null)).toBeNull();
    expect(parsePrivateList({ format: 'something-else', version: 1, pdfs: [] })).toBeNull();
    expect(broken((l) => void (l.translation!.path = '../outside.json'))).toBeNull();
    expect(broken((l) => void (l.translation!.path = 'v1/../../outside.json'))).toBeNull();
    expect(broken((l) => void (l.translation!.sha256 = 'not-a-checksum'))).toBeNull();
    expect(broken((l) => void (l.pdfs[2].parts[0].bytes += 1))).toBeNull();
    expect(broken((l) => void (l.pdfs[0].parts = []))).toBeNull();
    expect(broken((l) => void (l.pdfs[0].name = 'program.exe'))).toBeNull();
    expect(broken((l) => void ((l.pdfs[0] as unknown as { onRequest?: boolean }).onRequest = undefined))).toBeNull();
    // Nothing uploaded but PDFs is still a list.
    expect(broken((l) => void ((l.translation = null), (l.candidates = null)))).toMatchObject({ translation: null, candidates: null });
  });

  it('cuts a file into pieces no larger than the storage’s smallest limit', () => {
    expect(partSizes(10, 4)).toEqual([4, 4, 2]);
    expect(partSizes(8, 4)).toEqual([4, 4]);
    expect(partSizes(3, 4)).toEqual([3]);
    expect(partSizes(165_957_337).every((n) => n <= PART_BYTES)).toBe(true);
    expect(partSizes(165_957_337).reduce((a, b) => a + b, 0)).toBe(165_957_337);
    expect(PART_BYTES).toBeLessThan(50 * 1024 * 1024);
    expect(ON_REQUEST_BYTES).toBe(60 * 1024 * 1024);
  });

  it('takes the word-by-word source’s words out of the proposals and keeps the places it points at', () => {
    const made = candidatesFile('a'.repeat(64));
    const sent = withoutGlossText(made);
    expect(JSON.stringify(sent)).not.toMatch(/"gloss"|second source|more of its words/);
    expect(sent.candidates.map((c) => [c.id, c.supported, c.suggested])).toEqual([
      ['1:1:0:w1', [0], undefined],
      ['1:1:1:w2', undefined, [{ start: 12, end: 16 }]],
    ]);
    expect(sent.sources).toEqual(made.sources);
    // The file on the Mac is left as it was.
    expect(made.candidates[0].gloss).toBe('the words of the second source');
  });
});

describe('the owner’s files reaching a device', () => {
  it('asks for nothing on a device that has no sync code', async () => {
    await stock();
    const state = await refreshPrivateFiles(await sources());
    expect(state.phase).toBe('off');
    expect(asked).toEqual([]);
    expect(await db.privateFiles.count()).toBe(0);
    expect(await library()).toEqual([]);
  });

  it('brings a linked device the translation, the proposals and the PDFs that arrive by themselves, each checked, and leaves the one kept for asking', async () => {
    const list = await stock();
    await turnOnSync();
    const state = await refreshPrivateFiles(await sources());
    expect(state).toMatchObject({ phase: 'ready', problems: [], doing: null });
    expect(state.manifest).toEqual(list);
    const kept = await db.privateFiles.toArray();
    expect(kept.map((r) => [r.name, r.sha256]).sort()).toEqual([
      ['translation', list.translation!.sha256],
      ['translation-candidates', list.candidates!.sha256],
    ]);
    expect(kept.find((r) => r.name === 'translation')!.text).toBe(TRANSLATION);
    expect(await library()).toEqual(['second.pdf', 'synthetic.pdf']);
    const rows = await db.libraryFiles.toArray();
    expect(rows.map((f) => f.sha256).sort()).toEqual([list.pdfs[0].sha256, list.pdfs[1].sha256].sort());
    // The course names this file as a source, so its source links open it.
    expect(rows.find((f) => f.name === 'synthetic.pdf')!.sourceId).toBe('synthetic-source');
    expect(new TextDecoder().decode(await (await openLibraryBlob(rows.find((f) => f.name === 'second.pdf')!.id))!.arrayBuffer())).toMatch(/^%PDF-1\.4 second list/);
    expect(asked.some((p) => p.startsWith(`v1/pdf/${list.pdfs[2].sha256}`))).toBe(false);
  });

  it('asks for nothing a second time', async () => {
    await stock();
    await turnOnSync();
    await refreshPrivateFiles(await sources());
    const first = asked.length;
    expect(first).toBe(4);
    expect((await refreshPrivateFiles(await sources())).phase).toBe('ready');
    expect(asked.length).toBe(first);
  });

  it('fetches the large file only when asked, piece by piece, and it arrives whole', async () => {
    const list = await stock();
    await turnOnSync();
    await refreshPrivateFiles(await sources());
    asked = [];
    const result = await fetchPdfOnRequest(list.pdfs[2].sha256, await sources());
    expect(result).toMatchObject({ ok: true });
    expect(asked).toEqual(list.pdfs[2].parts.map((p) => p.path));
    expect(asked.length).toBe(4);
    const row = (await db.libraryFiles.toArray()).find((f) => f.name === 'large.pdf')!;
    expect(row).toMatchObject({ size: 900, sha256: list.pdfs[2].sha256 });
    expect(sha(new Uint8Array(await (await openLibraryBlob(row.id))!.arrayBuffer()))).toBe(list.pdfs[2].sha256);
    // Asked for again, it is not downloaded again.
    asked = [];
    expect(await fetchPdfOnRequest(list.pdfs[2].sha256, await sources())).toMatchObject({ ok: true, duplicate: true });
    expect(asked).toEqual([]);
  });

  it('does not bring back by itself a PDF the owner removed, and brings it back when asked', async () => {
    const list = await stock();
    await turnOnSync();
    await refreshPrivateFiles(await sources());
    const second = (await db.libraryFiles.toArray()).find((f) => f.name === 'second.pdf')!;
    await removeLibraryFile(second.id);
    asked = [];
    expect((await refreshPrivateFiles(await sources())).phase).toBe('ready');
    expect(asked).toEqual([]);
    expect(await library()).toEqual(['synthetic.pdf']);
    expect(await fetchPdfOnRequest(list.pdfs[1].sha256, await sources())).toMatchObject({ ok: true });
    expect(await library()).toEqual(['second.pdf', 'synthetic.pdf']);
  });

  it('keeps nothing that does not match its checksum, says so, and still fetches the rest', async () => {
    await stock({ tamper: 'translation' });
    await turnOnSync();
    const state = await refreshPrivateFiles(await sources());
    expect(state.phase).toBe('failed');
    expect(state.problems).toHaveLength(1);
    expect(state.problems[0]).toMatch(/verse translation.*checksum differs.*not kept/);
    expect((await db.privateFiles.toArray()).map((r) => r.name)).toEqual(['translation-candidates']);
    expect(await library()).toEqual(['second.pdf', 'synthetic.pdf']);
  });

  it('does the same for a PDF, and adds nothing in its place', async () => {
    await stock({ tamper: 'pdf' });
    await turnOnSync();
    const state = await refreshPrivateFiles(await sources());
    expect(state.phase).toBe('failed');
    expect(state.problems.join(' ')).toMatch(/second\.pdf.*checksum differs/);
    expect(await library()).toEqual(['synthetic.pdf']);
    expect(await db.privateFiles.count()).toBe(2);
  });

  it('gets nothing with a code the storage does not know, and says so', async () => {
    await stock();
    await turnOnSync();
    // Another browser profile holding some other code, as if it had been typed in by hand.
    const stranger = (await freshDb({ lessons: 1, wordsPerLesson: 3 })).db;
    await stranger.meta.put({ key: 'sync.code', value: 'Z'.repeat(43) });
    resetFilesStateForTest();
    const state = await refreshPrivateFiles([]);
    expect(state).toMatchObject({ phase: 'refused', manifest: null });
    expect(asked).toEqual([]);
    expect(await stranger.privateFiles.count()).toBe(0);
    expect(await stranger.libraryFiles.count()).toBe(0);
  });

  it('gets nothing by asking the storage directly without the code, whatever path is asked for', async () => {
    const list = await stock();
    await turnOnSync();
    for (const code of [null, 'Z'.repeat(43), 'short']) {
      expect(await cloud.files.get(list.translation!.path, code)).toBeNull();
      expect(await cloud.files.get(list.pdfs[0].parts[0].path, code)).toBeNull();
    }
  });

  it('lets the files-only code of the browser tests read the files on a device that is not linked for sync', async () => {
    const list = await stock();
    await cloud.files.reader('R'.repeat(43));
    vi.stubGlobal('window', { __qcmFilesCode: 'R'.repeat(43) });
    const state = await refreshPrivateFiles(await sources());
    expect(state.phase).toBe('ready');
    expect((await db.privateFiles.get('translation'))!.sha256).toBe(list.translation!.sha256);
    expect(await library()).toEqual(['second.pdf', 'synthetic.pdf']);
    // Nothing about this device went to the database: it holds no sync code and no answers were sent.
    expect(await db.meta.get('sync.code')).toBeUndefined();
    expect((await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.review_events'))[0].n).toBe(0);
    expect((await cloud.admin<{ n: number }>('select count(*)::int as n from quran_mastery.plans'))[0].n).toBe(0);
  });

  it('says so when the storage holds nothing yet', async () => {
    await turnOnSync();
    expect(await refreshPrivateFiles(await sources())).toMatchObject({ phase: 'empty', manifest: null });
    expect(asked).toEqual([]);
  });

  it('treats a database that cannot answer yet as holding nothing, and does not fail', async () => {
    await turnOnSync();
    setCloudTransportForTest(async (fn, args, code) => {
      if (fn === 'files') throw new CloudError('rejected', 'Could not find the function quran_mastery.files', 'PGRST202');
      return rpc(fn, args, code);
    });
    expect((await refreshPrivateFiles(await sources())).phase).toBe('empty');
    setCloudTransportForTest(rpc);
  });

  it('keeps what arrived when the connection drops, and finishes the next time', async () => {
    await stock();
    await turnOnSync();
    cutAfter = 3; // the translation, the proposals and one PDF get through
    const cut = await refreshPrivateFiles(await sources());
    expect(cut.phase).toBe('offline');
    expect(cut.problems[0]).toMatch(/could not be reached|cut off/);
    expect(await db.privateFiles.count()).toBe(2);
    expect(await library()).toEqual(['synthetic.pdf']);
    cutAfter = Number.POSITIVE_INFINITY;
    expect((await refreshPrivateFiles(await sources())).phase).toBe('ready');
    expect(await library()).toEqual(['second.pdf', 'synthetic.pdf']);
    // Only what was missing was asked for the second time.
    expect(asked.length).toBe(4);
  });

  it('a reset of the device removes the translation and the list with the sync code', async () => {
    await stock();
    await turnOnSync();
    await refreshPrivateFiles(await sources());
    expect(await db.privateFiles.count()).toBe(2);
    await resetData({ progress: true, content: false, library: false });
    expect(await db.privateFiles.count()).toBe(0);
    expect(await db.meta.get('files.manifest')).toBeUndefined();
    expect(await db.meta.get('sync.code')).toBeUndefined();
    // The Library is the owner's separate choice in a reset.
    expect(await library()).toEqual(['second.pdf', 'synthetic.pdf']);
    await resetData({ progress: true, content: false, library: true });
    expect(await library()).toEqual([]);
  });

  it('a second device linked with the same code receives the same files', async () => {
    const list = await stock();
    const code = await turnOnSync();
    await refreshPrivateFiles(await sources());
    const phone = (await freshDb({ lessons: 1, wordsPerLesson: 3 })).db;
    resetFilesStateForTest();
    await linkDevice(code);
    expect((await refreshPrivateFiles((await phone.packs.toArray())[0].sources)).phase).toBe('ready');
    expect((await phone.privateFiles.get('translation'))!.sha256).toBe(list.translation!.sha256);
    expect((await phone.libraryFiles.toArray()).map((f) => f.name).sort()).toEqual(['second.pdf', 'synthetic.pdf']);
  });
});

describe('the translation on a device', () => {
  const settled = () =>
    new Promise<void>((resolve) => {
      const stop = subscribeTranslation(() => {
        if (translationNow() || translationAbsence()) {
          stop();
          resolve();
        }
      });
    });

  /** A build whose course manifest names the given translation, served to the code under test. */
  function build(pinned: string | null, course = COURSE_SHA) {
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url === '/course/manifest.json' ? { sha256: course, ...(pinned ? { translationPinned: { sha256: pinned, key: 'english_test', version: '9.9', links: false } } : {}) } : null;
      return { ok: body !== null, status: body ? 200 : 404, json: async () => body, text: async () => JSON.stringify(body) };
    });
  }

  it('is absent, and says why, until it has arrived', async () => {
    build(sha(TRANSLATION));
    ensureTranslation();
    await settled();
    expect(translationNow()).toBeNull();
    expect(translationAbsence()).toBe('not-on-device');
  });

  it('is used once it has arrived, with its proposals, and is credited from its own file', async () => {
    const list = await stock();
    await turnOnSync();
    build(sha(TRANSLATION));
    const arrived = settled();
    await refreshPrivateFiles(await sources());
    await arrived;
    const loaded = translationNow();
    expect(loaded?.index.sha256).toBe(list.translation!.sha256);
    expect(loaded?.index.byAyah.get('1:1')?.text).toBe('An invented line for a test.');
    expect(loaded?.index.source).toMatchObject({ name: 'Test source', version: '9.9' });
    expect(loaded?.candidates).toBe('device');
    const proposals = await loadCandidates();
    expect(proposals?.candidates.map((c) => c.id)).toEqual(['1:1:0:w1', '1:1:1:w2']);
    expect(JSON.stringify(proposals)).not.toContain('"gloss"');
  });

  it('is refused when it is not the version this build names', async () => {
    await stock();
    await turnOnSync();
    build('b'.repeat(64));
    await refreshPrivateFiles(await sources());
    reloadTranslation();
    await settled();
    expect(translationNow()).toBeNull();
    expect(translationAbsence()).toBe('other-version');
  });

  it('ignores proposals made for another course', async () => {
    await stock();
    await turnOnSync();
    build(sha(TRANSLATION), 'f'.repeat(64));
    const arrived = settled();
    await refreshPrivateFiles(await sources());
    await arrived;
    expect(translationNow()).not.toBeNull();
    expect(await loadCandidates()).toBeNull();
  });

  it('is not looked for in a build that names none', async () => {
    await stock();
    await turnOnSync();
    await refreshPrivateFiles(await sources());
    build(null);
    reloadTranslation();
    await settled();
    expect(translationNow()).toBeNull();
    expect(translationAbsence()).toBe('not-expected');
  });
});
