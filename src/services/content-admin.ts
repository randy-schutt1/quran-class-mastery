import { contentText, diffPack, MAX_PACK_BYTES, parsePack, type PackDiff, type PackIssue, type PackSummary, type ParsedPack } from '@/domain/content';
import type { ContentStatus, Evidence, ExampleRow, PackRow, VocabRow } from '@/domain/types';
import { sha256Hex } from '@/lib/hash';
import { getDb } from '@/storage/db';
import { audit } from './logs';

// Owner content tools: staged import with preview, atomic activation, and
// edits or verification decisions that always leave a history record.

export interface ImportPreview {
  ok: boolean;
  issues: PackIssue[];
  summary: PackSummary | null;
  diff: PackDiff | null;
  parsed: ParsedPack | null;
  fileHash: string;
  replacesPack: { id: string; version: string } | null;
  sameAsInstalled: boolean;
}

export async function previewImport(text: string): Promise<ImportPreview> {
  const empty = { summary: null, diff: null, parsed: null, replacesPack: null, sameAsInstalled: false };
  if (text.length > MAX_PACK_BYTES) {
    return { ok: false, fileHash: '', ...empty, issues: [{ level: 'error', code: 'too-large', message: `The file is larger than ${MAX_PACK_BYTES / 1024 / 1024} MB and was not read.` }] };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, fileHash: '', ...empty, issues: [{ level: 'error', code: 'not-json', message: 'The file is not valid JSON. Nothing was changed.' }] };
  }
  const fileHash = await sha256Hex(text);
  const result = parsePack(json);
  if (!result.ok || !result.parsed) return { ok: false, fileHash, ...empty, issues: result.issues };
  const db = getDb();
  const [packs, lessons, vocabulary, examples] = await Promise.all([db.packs.toArray(), db.lessons.toArray(), db.vocab.toArray(), db.examples.toArray()]);
  const installed = packs[0] ?? null;
  return {
    ok: true,
    issues: result.issues,
    summary: result.summary,
    parsed: result.parsed,
    diff: installed ? diffPack({ lessons, vocabulary, examples }, result.parsed) : null,
    fileHash,
    replacesPack: installed ? { id: installed.id, version: installed.version } : null,
    sameAsInstalled: !!installed && installed.fileHash === fileHash,
  };
}

const hasOwnerEvidence = (row: { evidence: Evidence[] }) => row.evidence.some((e) => e.checkedBy === 'owner');

/**
 * Replace the installed course with a validated pack, in one transaction.
 * Changed records get a new revision and their previous text goes to history.
 * Records missing from the new pack are retired, not deleted, so past review
 * events keep pointing at something real. Learning records are not touched.
 */
export async function activatePack(preview: ImportPreview, now = new Date()): Promise<PackRow> {
  if (!preview.ok || !preview.parsed) throw new Error('This pack did not pass validation and cannot be activated.');
  const db = getDb();
  const iso = now.toISOString();
  const { parsed } = preview;
  try {
    const pack = await db.transaction('rw', [db.packs, db.lessons, db.vocab, db.examples, db.contentHistory, db.meta], async () => {
      const [curVocab, curExamples, curPacks] = await Promise.all([db.vocab.toArray(), db.examples.toArray(), db.packs.toArray()]);
      const vocabMap = new Map(curVocab.map((v) => [v.id, v]));
      const exampleMap = new Map(curExamples.map((e) => [e.id, e]));
      const reason = `Pack import ${parsed.pack.id} ${parsed.pack.version}`;

      const nextVocab: VocabRow[] = [];
      for (const v of parsed.vocabulary) {
        const prev = vocabMap.get(v.id);
        if (!prev) nextVocab.push({ ...v, rev: 1 });
        else if (contentText.vocab(prev) !== contentText.vocab(v)) {
          await db.contentHistory.add({ entityType: 'vocab', entityId: v.id, rev: prev.rev, snapshot: prev, changedAt: iso, changedBy: 'import', reason });
          nextVocab.push({ ...v, rev: prev.rev + 1 });
        } else if (hasOwnerEvidence(prev)) nextVocab.push({ ...v, status: prev.status, evidence: prev.evidence, rev: prev.rev, courseOrder: v.courseOrder });
        else nextVocab.push({ ...v, rev: prev.rev });
      }
      const incomingVocab = new Set(parsed.vocabulary.map((v) => v.id));
      for (const prev of curVocab) if (!incomingVocab.has(prev.id)) nextVocab.push({ ...prev, retired: true });

      const nextExamples: ExampleRow[] = [];
      for (const e of parsed.examples) {
        const prev = exampleMap.get(e.id);
        if (!prev) nextExamples.push({ ...e, rev: 1 });
        else if (contentText.example(prev) !== contentText.example(e)) {
          await db.contentHistory.add({ entityType: 'example', entityId: e.id, rev: prev.rev, snapshot: prev, changedAt: iso, changedBy: 'import', reason });
          nextExamples.push({ ...e, rev: prev.rev + 1 });
        } else if (hasOwnerEvidence(prev)) nextExamples.push({ ...e, status: prev.status, evidence: prev.evidence, segments: prev.segments, rev: prev.rev });
        else nextExamples.push({ ...e, rev: prev.rev });
      }
      const incomingExamples = new Set(parsed.examples.map((e) => e.id));
      for (const prev of curExamples) if (!incomingExamples.has(prev.id)) nextExamples.push({ ...prev, retired: true });

      for (const old of curPacks) await db.contentHistory.add({ entityType: 'pack', entityId: old.id, rev: 0, snapshot: { id: old.id, version: old.version, fileHash: old.fileHash, counts: old.counts, activatedAt: old.activatedAt }, changedAt: iso, changedBy: 'import', reason });

      const row: PackRow = { ...parsed.pack, importedAt: iso, activatedAt: iso, fileHash: preview.fileHash };
      await db.packs.clear();
      await db.lessons.clear();
      await db.packs.put(row);
      await db.lessons.bulkPut(parsed.lessons);
      await db.vocab.bulkPut(nextVocab);
      await db.examples.bulkPut(nextExamples);
      await db.meta.put({ key: 'activePack', value: { id: row.id, version: row.version, at: iso } });
      return row;
    });
    await audit('content.activate', `${pack.id}@${pack.version}`, 'ok', `${pack.counts.vocabulary} words, ${pack.counts.examples} examples`);
    return pack;
  } catch (err) {
    await audit('content.activate', parsed.pack.id, 'failed', (err as Error).message);
    throw err;
  }
}

export interface VocabEdit {
  arabic?: string;
  meanings?: string[];
  category?: string;
}

/** Edit a word. The previous text is kept in history and the revision is bumped. */
export async function editVocab(id: string, patch: VocabEdit, reason: string, now = new Date()): Promise<VocabRow> {
  const db = getDb();
  const note = reason.trim();
  if (!note) throw new Error('Say why the entry is changing. The reason is kept with the history.');
  const meanings = patch.meanings?.map((m) => m.trim()).filter(Boolean);
  if (patch.meanings && (!meanings || meanings.length === 0)) throw new Error('An entry needs at least one meaning.');
  if (patch.arabic !== undefined && !patch.arabic.trim()) throw new Error('The Arabic text cannot be empty.');
  const row = await db.transaction('rw', db.vocab, db.contentHistory, async () => {
    const prev = await db.vocab.get(id);
    if (!prev) throw new Error('Entry not found.');
    const next: VocabRow = {
      ...prev,
      arabic: patch.arabic !== undefined ? patch.arabic.trim() : prev.arabic,
      meanings: meanings ?? prev.meanings,
      category: patch.category !== undefined ? patch.category.trim() : prev.category,
    };
    if (contentText.vocab(prev) === contentText.vocab(next)) return prev;
    await db.contentHistory.add({ entityType: 'vocab', entityId: id, rev: prev.rev, snapshot: prev, changedAt: now.toISOString(), changedBy: 'owner', reason: note });
    next.rev = prev.rev + 1;
    next.evidence = [...prev.evidence, { checkedBy: 'owner', checkedAt: now.toISOString(), scope: 'edit', method: 'Owner edit in Owner tools', outcome: 'edited', note }];
    await db.vocab.put(next);
    return next;
  });
  await audit('content.edit', `vocab:${id}`, 'ok', `rev ${row.rev}`);
  return row;
}

/** Record an owner decision about a word or example, with what was compared. */
export async function setContentStatus(entityType: 'vocab' | 'example', id: string, status: ContentStatus, note: string, now = new Date()): Promise<void> {
  const db = getDb();
  const method = note.trim();
  if (!method) throw new Error('Describe what you compared (for example the source page). It is saved as the evidence for this decision.');
  const table = entityType === 'vocab' ? db.vocab : db.examples;
  await db.transaction('rw', table, db.contentHistory, async () => {
    const prev = await table.get(id);
    if (!prev) throw new Error('Record not found.');
    await db.contentHistory.add({ entityType, entityId: id, rev: prev.rev, snapshot: { status: prev.status }, changedAt: now.toISOString(), changedBy: 'owner', reason: `Status ${prev.status} -> ${status}: ${method}` });
    const evidence: Evidence = { checkedBy: 'owner', checkedAt: now.toISOString(), scope: 'owner-review', method, outcome: status };
    await (table as typeof db.vocab).update(id, { status, evidence: [...prev.evidence, evidence] });
  });
  await audit('content.status', `${entityType}:${id}`, 'ok', status);
}

/** Owner decision on whether a highlighted word in an ayah really is this course entry. */
export async function setSegmentLink(exampleId: string, segmentIndex: number, status: ContentStatus, note: string, now = new Date()): Promise<void> {
  const db = getDb();
  const method = note.trim();
  if (!method) throw new Error('Describe what you checked. It is saved as the evidence for this decision.');
  await db.transaction('rw', db.examples, db.contentHistory, async () => {
    const prev = await db.examples.get(exampleId);
    if (!prev || !prev.segments[segmentIndex]) throw new Error('Record not found.');
    const segments = prev.segments.map((s, i) => (i === segmentIndex ? { ...s, linkStatus: status, linkNotes: [...s.linkNotes, `Owner ${now.toISOString().slice(0, 10)}: ${method}`] } : s));
    await db.contentHistory.add({ entityType: 'example', entityId: exampleId, rev: prev.rev, snapshot: { segmentIndex, linkStatus: prev.segments[segmentIndex].linkStatus }, changedAt: now.toISOString(), changedBy: 'owner', reason: `Link ${status}: ${method}` });
    await db.examples.update(exampleId, { segments });
  });
  await audit('content.link', `example:${exampleId}#${segmentIndex}`, 'ok', status);
}

/** Seed helper exposed only by the local launcher (never part of the deployed build). */
export interface LocalSeedStatus {
  available: boolean;
  pack: { name: string; bytes: number } | null;
  materials: { name: string; bytes: number }[];
}

export async function probeLocalSeed(): Promise<LocalSeedStatus> {
  const none: LocalSeedStatus = { available: false, pack: null, materials: [] };
  if (typeof window === 'undefined') return none;
  const host = window.location.hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') return none;
  try {
    const res = await fetch('/__local/status', { cache: 'no-store' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return none;
    const j = (await res.json()) as LocalSeedStatus;
    return { available: !!j.pack || j.materials.length > 0, pack: j.pack ?? null, materials: j.materials ?? [] };
  } catch {
    return none;
  }
}

export async function fetchLocalPack(): Promise<string> {
  const res = await fetch('/__local/pack', { cache: 'no-store' });
  if (!res.ok) throw new Error('The local course pack could not be read.');
  return res.text();
}

// ---------- Built-in course ----------

export interface BundledManifest {
  id: string;
  version: string;
  title: string;
  sha256: string;
  bytes: number;
  counts: { lessons: number; vocabulary: number; examples: number };
}

export type BundledResult = 'installed' | 'updated' | 'current' | 'kept-imported' | 'none';

/** The course built into this copy of the app, if there is one. */
export async function fetchBundledManifest(): Promise<BundledManifest | null> {
  if (typeof window === 'undefined') return null;
  // Browser tests set this to study a synthetic course instead of the owner's.
  if ((window as unknown as { __qcmSkipBundledCourse?: boolean }).__qcmSkipBundledCourse) return null;
  try {
    const res = await fetch('/course/manifest.json');
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    const m = (await res.json()) as BundledManifest;
    return m && typeof m.sha256 === 'string' && m.counts ? m : null;
  } catch {
    return null;
  }
}

/**
 * Install the built-in course when none is installed, or replace an earlier
 * built-in one when the build carries a newer version. A course the owner
 * imported by hand is never replaced. Study history is never touched.
 */
export async function installBundledCourse(now = new Date()): Promise<BundledResult> {
  const manifest = await fetchBundledManifest();
  if (!manifest) return 'none';
  const db = getDb();
  const [packs, marker] = await Promise.all([db.packs.toArray(), db.meta.get('bundledCourse')]);
  const installed = packs[0];
  const previous = (marker?.value as { sha256?: string } | undefined)?.sha256;
  if (installed) {
    if (installed.fileHash === manifest.sha256) return 'current';
    if (!previous || installed.fileHash !== previous) return 'kept-imported';
  }
  const res = await fetch('/course/pack.json');
  if (!res.ok) throw new Error('The built-in course file could not be read.');
  const preview = await previewImport(await res.text());
  if (!preview.ok) throw new Error(`The built-in course did not pass validation: ${preview.issues.find((i) => i.level === 'error')?.message ?? 'unknown problem'}`);
  if (preview.fileHash !== manifest.sha256) throw new Error('The built-in course file does not match its recorded hash.');
  await activatePack(preview, now);
  await db.meta.put({ key: 'bundledCourse', value: { sha256: manifest.sha256, version: manifest.version, at: now.toISOString() } });
  await audit('content.builtin', `${manifest.id}@${manifest.version}`, 'ok', installed ? 'updated from the build' : 'installed from the build');
  return installed ? 'updated' : 'installed';
}
