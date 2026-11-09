import { z } from 'zod';
import type { ContentStatus, Evidence, ExampleRow, LessonRow, OutlinePart, PackRow, SourceInfo, VocabRow } from './types';

// Parsing and validation for course packs. Two formats are accepted:
//  - schemaVersion 2: this app's format, with per-record status and evidence.
//  - schemaVersion 1: the pack inherited from the earlier app. Its "verified"
//    flags are kept as inherited assertions and never promoted to a check.

const statusSchema = z.enum(['source-provided', 'source-checked', 'needs-review', 'rejected']);

const evidenceSchema = z.object({
  checkedBy: z.enum(['agent-automated', 'agent-visual', 'owner']),
  checkedAt: z.string(),
  scope: z.string(),
  method: z.string(),
  outcome: z.string(),
  sourceId: z.string().nullable().optional(),
  pdfPage: z.number().nullable().optional(),
  printedPage: z.number().nullable().optional(),
  note: z.string().optional(),
});

const sourceSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  fileName: z.string().nullable(),
  sha256: z.string().nullable(),
  bytes: z.number().nullable(),
  pages: z.number().nullable(),
  printedPageOffset: z.number().nullable(),
  role: z.string(),
  rightsNote: z.string().nullable(),
});

const slotSchema = z.object({
  slotId: z.string().min(1),
  kind: z.enum(['lesson', 'reference']),
  lessonId: z.string().nullable(),
  status: z.enum(['in-pack', 'not-in-pack']),
  title: z.string().optional(),
  note: z.string().optional(),
  sourceRef: z.object({ sourceId: z.string(), pdfPages: z.array(z.number()), printedPages: z.array(z.number()) }).optional(),
});

const v2Schema = z.object({
  format: z.literal('qcm-content-pack'),
  schemaVersion: z.literal(2),
  id: z.string().min(1),
  version: z.string().min(1),
  title: z.string().min(1),
  createdAt: z.string(),
  derivedFrom: z.object({ id: z.string(), schemaVersion: z.number(), sha256: z.string(), note: z.string().optional() }).nullable().optional(),
  sources: z.array(sourceSchema),
  outline: z.array(z.object({ id: z.string(), order: z.number(), title: z.string(), range: z.string().optional(), slots: z.array(slotSchema) })),
  lessons: z.array(
    z.object({
      id: z.string().min(1),
      partId: z.string().min(1),
      order: z.number(),
      title: z.string().min(1),
      prerequisiteIds: z.array(z.string()),
      vocabularyIds: z.array(z.string()),
      sourceRef: z.object({ sourceId: z.string(), pdfPages: z.array(z.number()), printedPages: z.array(z.number()) }),
    }),
  ),
  vocabulary: z.array(
    z.object({
      id: z.string().min(1),
      lessonId: z.string().min(1),
      order: z.number(),
      arabic: z.string().min(1),
      meanings: z.array(z.string().min(1)).min(1),
      category: z.string(),
      morphology: z.record(z.string(), z.string()).optional(),
      exampleIds: z.array(z.string()),
      sourceRef: z.object({ sourceId: z.string(), pdfPage: z.number().nullable(), printedPage: z.number().nullable(), label: z.string().nullable() }),
      inheritedVerified: z.boolean(),
      status: statusSchema,
      spellingNotes: z.array(z.object({ code: z.string(), basis: z.string(), note: z.string() })).optional(),
      evidence: z.array(evidenceSchema),
      // From 2026.11.09-1, from the Yaqeen Books lists (scripts/course-merge-yaqeen.mjs). All optional.
      lists: z.array(z.string()).optional(),
      transliteration: z.string().optional(),
      frequency: z
        .object({ sourceId: z.string(), book: z.number().nullable(), counted: z.number().nullable(), countedBy: z.string().nullable() })
        .optional(),
      forms: z.record(z.string(), z.object({ arabic: z.string().min(1), place: z.string().nullable() })).optional(),
      linkAs: z.enum(['over', 'after']).optional(),
    }),
  ),
  examples: z.array(
    z.object({
      id: z.string().min(1),
      surah: z.number().int().min(1).max(114),
      ayah: z.number().int().min(1).max(286),
      arabicText: z.string().min(1),
      translation: z.string().nullable(),
      translationSource: z.string().nullable().optional(),
      segments: z.array(
        z.object({
          text: z.string().min(1),
          vocabularyId: z.string().min(1),
          occurrences: z.number(),
          linkStatus: statusSchema,
          linkNotes: z.array(z.string()),
        }),
      ),
      sourceRef: z.object({ sourceId: z.string(), label: z.string() }),
      inheritedVerified: z.boolean(),
      status: statusSchema,
      evidence: z.array(evidenceSchema),
    }),
  ),
});

const v1Schema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  title: z.string().min(1),
  createdAt: z.string(),
  lessons: z.array(
    z.object({
      id: z.string().min(1),
      partId: z.string().min(1),
      order: z.number(),
      title: z.string().min(1),
      sourcePages: z.array(z.number()).optional(),
      vocabularyItemIds: z.array(z.string()),
      prerequisiteLessonIds: z.array(z.string()),
    }),
  ),
  vocabularyItems: z.array(
    z.object({
      id: z.string().min(1),
      lessonId: z.string().min(1),
      arabic: z.string().min(1),
      englishMeanings: z.array(z.string().min(1)).min(1),
      category: z.string(),
      morphology: z.record(z.string(), z.string()).optional(),
      exampleAyahIds: z.array(z.string()),
      source: z.object({ sourceFile: z.string(), sourcePage: z.number().optional(), sourceLabel: z.string().optional() }),
      verified: z.boolean(),
    }),
  ),
  quranExamples: z.array(
    z.object({
      id: z.string().min(1),
      surahNumber: z.number().int().min(1).max(114),
      ayahNumber: z.number().int().min(1).max(286),
      arabicText: z.string().min(1),
      englishTranslation: z.string().optional(),
      translationSource: z.string().optional(),
      highlightedSegments: z.array(z.object({ text: z.string().min(1), vocabularyItemId: z.string().min(1) })),
      source: z.object({ sourceFile: z.string(), sourceLabel: z.string().optional() }),
      verified: z.boolean(),
    }),
  ),
});

export interface PackIssue {
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  entityId?: string;
}

export interface ParsedPack {
  pack: Omit<PackRow, 'importedAt' | 'activatedAt' | 'fileHash'>;
  lessons: LessonRow[];
  vocabulary: VocabRow[];
  examples: ExampleRow[];
}

export interface PackParseResult {
  ok: boolean;
  parsed: ParsedPack | null;
  issues: PackIssue[];
  summary: PackSummary | null;
}

export interface PackSummary {
  lessons: number;
  outlineSlots: number;
  slotsNotInPack: string[];
  vocabulary: { total: number; eligible: number; quarantined: number; byStatus: Record<string, number>; withSpellingNotes: number; ownerVerified: number };
  examples: { total: number; eligible: number; quarantined: number; byStatus: Record<string, number> };
  segments: { total: number; usable: number };
  wordsWithContext: number;
  byPart: { partId: string; title: string; lessons: number; vocabulary: number; eligible: number; quarantined: number }[];
}

export const MAX_PACK_BYTES = 25 * 1024 * 1024;

export function isVocabEligible(v: Pick<VocabRow, 'status' | 'retired'>): boolean {
  return !v.retired && (v.status === 'source-provided' || v.status === 'source-checked');
}

/** Ayah text is used in practice only after a recorded text comparison. */
export function isExampleEligible(e: Pick<ExampleRow, 'status' | 'retired'>): boolean {
  return !e.retired && e.status === 'source-checked';
}

/** Index of the segment usable to test `vocabId` in this example, or -1. */
export function usableSegmentIndex(e: ExampleRow, vocabId: string): number {
  if (!isExampleEligible(e)) return -1;
  return e.segments.findIndex(
    (s) => s.vocabularyId === vocabId && s.occurrences === 1 && (s.linkStatus === 'source-provided' || s.linkStatus === 'source-checked'),
  );
}

const countBy = <T,>(items: T[], key: (item: T) => string): Record<string, number> =>
  items.reduce<Record<string, number>>((acc, item) => {
    const k = key(item);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

export function summarizePack(parsed: ParsedPack): PackSummary {
  const { pack, lessons, vocabulary, examples } = parsed;
  const vocabById = new Map(vocabulary.map((v) => [v.id, v]));
  const eligibleExamples = examples.filter(isExampleEligible);
  const usableSegments = eligibleExamples.flatMap((e) =>
    e.segments.filter((s, i) => {
      const v = vocabById.get(s.vocabularyId);
      return !!v && isVocabEligible(v) && usableSegmentIndex(e, s.vocabularyId) === i;
    }),
  );
  const partOfLesson = new Map(lessons.map((l) => [l.id, l.partId]));
  const slots = pack.outline.flatMap((p) => p.slots);
  return {
    lessons: lessons.length,
    outlineSlots: slots.length,
    slotsNotInPack: slots.filter((s) => s.status === 'not-in-pack').map((s) => s.slotId),
    vocabulary: {
      total: vocabulary.length,
      eligible: vocabulary.filter(isVocabEligible).length,
      quarantined: vocabulary.filter((v) => !isVocabEligible(v)).length,
      byStatus: countBy(vocabulary, (v) => v.status),
      withSpellingNotes: vocabulary.filter((v) => v.spellingNotes.length > 0).length,
      ownerVerified: vocabulary.filter((v) => v.evidence.some((e) => e.checkedBy === 'owner')).length,
    },
    examples: {
      total: examples.length,
      eligible: eligibleExamples.length,
      quarantined: examples.length - eligibleExamples.length,
      byStatus: countBy(examples, (e) => e.status),
    },
    segments: { total: examples.reduce((n, e) => n + e.segments.length, 0), usable: usableSegments.length },
    wordsWithContext: new Set(usableSegments.map((s) => s.vocabularyId)).size,
    byPart: pack.outline.map((p) => {
      const partVocab = vocabulary.filter((v) => partOfLesson.get(v.lessonId) === p.id);
      return {
        partId: p.id,
        title: p.title,
        lessons: lessons.filter((l) => l.partId === p.id).length,
        vocabulary: partVocab.length,
        eligible: partVocab.filter(isVocabEligible).length,
        quarantined: partVocab.filter((v) => !isVocabEligible(v)).length,
      };
    }),
  };
}

function fromV1(input: z.infer<typeof v1Schema>): ParsedPack {
  const perLesson = new Map<string, number>();
  const partIds = [...new Set(input.lessons.map((l) => l.partId))];
  const outline: OutlinePart[] = partIds.map((partId, i) => ({
    id: partId,
    order: i,
    title: `Part ${i + 1}`,
    slots: input.lessons
      .filter((l) => l.partId === partId)
      .sort((a, b) => a.order - b.order)
      .map((l) => ({ slotId: l.id, kind: 'lesson' as const, lessonId: l.id, status: 'in-pack' as const })),
  }));
  const sourceFile = input.vocabularyItems[0]?.source.sourceFile ?? null;
  const sources: SourceInfo[] = sourceFile
    ? [{ id: 'workbook', title: sourceFile, fileName: sourceFile, sha256: null, bytes: null, pages: null, printedPageOffset: null, role: 'Course source named by the pack', rightsNote: null }]
    : [];
  return {
    pack: {
      id: input.id,
      version: `legacy-${input.createdAt.slice(0, 10)}`,
      title: input.title,
      schemaVersion: 1,
      legacy: true,
      createdAt: input.createdAt,
      derivedFrom: null,
      sources,
      outline,
      counts: { lessons: input.lessons.length, vocabulary: input.vocabularyItems.length, examples: input.quranExamples.length },
    },
    lessons: input.lessons.map((l) => ({
      id: l.id,
      partId: l.partId,
      order: l.order,
      title: l.title,
      prerequisiteIds: l.prerequisiteLessonIds,
      vocabularyIds: l.vocabularyItemIds,
      sourceRef: { sourceId: 'workbook', pdfPages: l.sourcePages ?? [], printedPages: [] },
    })),
    vocabulary: input.vocabularyItems.map((v, i) => {
      const order = (perLesson.get(v.lessonId) ?? 0) + 1;
      perLesson.set(v.lessonId, order);
      return {
        id: v.id,
        lessonId: v.lessonId,
        order,
        courseOrder: i,
        arabic: v.arabic,
        meanings: v.englishMeanings,
        category: v.category,
        ...(v.morphology ? { morphology: v.morphology } : {}),
        exampleIds: v.exampleAyahIds,
        sourceRef: { sourceId: 'workbook', pdfPage: v.source.sourcePage ?? null, printedPage: null, label: v.source.sourceLabel ?? null },
        inheritedVerified: v.verified,
        status: 'source-provided' as ContentStatus,
        spellingNotes: [],
        evidence: [] as Evidence[],
        rev: 1,
      };
    }),
    // Inherited "verified" flags are assertions. Without a recorded comparison
    // the ayah text stays out of practice until it is checked.
    examples: input.quranExamples.map((e) => ({
      id: e.id,
      surah: e.surahNumber,
      ayah: e.ayahNumber,
      arabicText: e.arabicText,
      translation: e.englishTranslation ?? null,
      translationSource: e.translationSource ?? null,
      segments: e.highlightedSegments.map((s) => ({
        text: s.text,
        vocabularyId: s.vocabularyItemId,
        occurrences: e.arabicText.split(s.text).length - 1,
        linkStatus: 'source-provided' as ContentStatus,
        linkNotes: [],
      })),
      sourceRef: { sourceId: e.source.sourceFile, label: e.source.sourceLabel ?? `Qur'an ${e.surahNumber}:${e.ayahNumber}` },
      inheritedVerified: e.verified,
      status: 'source-provided' as ContentStatus,
      evidence: [],
      rev: 1,
    })),
  };
}

function fromV2(input: z.infer<typeof v2Schema>): ParsedPack {
  return {
    pack: {
      id: input.id,
      version: input.version,
      title: input.title,
      schemaVersion: 2,
      legacy: false,
      createdAt: input.createdAt,
      derivedFrom: input.derivedFrom ?? null,
      sources: input.sources,
      outline: input.outline,
      counts: { lessons: input.lessons.length, vocabulary: input.vocabulary.length, examples: input.examples.length },
    },
    lessons: input.lessons,
    vocabulary: input.vocabulary.map((v, i) => ({ ...v, courseOrder: i, spellingNotes: v.spellingNotes ?? [], rev: 1 })),
    examples: input.examples.map((e) => ({ ...e, rev: 1 })),
  };
}

function referentialIssues(parsed: ParsedPack): PackIssue[] {
  const issues: PackIssue[] = [];
  const dup = (ids: string[], kind: string) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) issues.push({ level: 'error', code: 'duplicate-id', message: `Duplicate ${kind} id "${id}".`, entityId: id });
      seen.add(id);
    }
    return seen;
  };
  const lessonIds = dup(parsed.lessons.map((l) => l.id), 'lesson');
  const vocabIds = dup(parsed.vocabulary.map((v) => v.id), 'word');
  const exampleIds = dup(parsed.examples.map((e) => e.id), 'example');

  for (const v of parsed.vocabulary) {
    if (!lessonIds.has(v.lessonId)) issues.push({ level: 'error', code: 'missing-lesson', message: `Word "${v.id}" points to a lesson that is not in the pack.`, entityId: v.id });
    for (const id of v.exampleIds) {
      if (!exampleIds.has(id)) issues.push({ level: 'warning', code: 'missing-example', message: `Word "${v.id}" lists an example that is not in the pack.`, entityId: v.id });
    }
    const source = parsed.pack.sources.find((s) => s.id === v.sourceRef.sourceId);
    if (v.sourceRef.pdfPage !== null && source?.pages && (v.sourceRef.pdfPage < 1 || v.sourceRef.pdfPage > source.pages)) {
      issues.push({ level: 'warning', code: 'page-out-of-range', message: `Word "${v.id}" cites page ${v.sourceRef.pdfPage}, outside its source (${source.pages} pages).`, entityId: v.id });
    }
  }
  for (const l of parsed.lessons) {
    for (const id of l.vocabularyIds) {
      if (!vocabIds.has(id)) issues.push({ level: 'error', code: 'missing-word', message: `Lesson "${l.id}" lists a word that is not in the pack.`, entityId: l.id });
    }
    for (const id of l.prerequisiteIds) {
      if (!lessonIds.has(id)) issues.push({ level: 'warning', code: 'missing-prerequisite', message: `Lesson "${l.id}" names a prerequisite that is not in the pack.`, entityId: l.id });
    }
    if (l.vocabularyIds.length === 0) issues.push({ level: 'warning', code: 'empty-lesson', message: `Lesson "${l.id}" has no words.`, entityId: l.id });
  }
  for (const e of parsed.examples) {
    for (const s of e.segments) {
      if (!vocabIds.has(s.vocabularyId)) issues.push({ level: 'error', code: 'missing-word', message: `Example "${e.id}" highlights a word that is not in the pack.`, entityId: e.id });
      if (!e.arabicText.includes(s.text)) issues.push({ level: 'error', code: 'segment-not-in-text', message: `Example "${e.id}" highlights text that does not occur in its ayah.`, entityId: e.id });
    }
  }
  for (const slot of parsed.pack.outline.flatMap((p) => p.slots)) {
    if (slot.status === 'not-in-pack') {
      issues.push({ level: 'info', code: 'slot-not-in-pack', message: `Course slot "${slot.slotId}"${slot.title ? ` (${slot.title})` : ''} has no lesson in this pack. It is shown as a reference item and not counted.`, entityId: slot.slotId });
    } else if (slot.lessonId && !lessonIds.has(slot.lessonId)) {
      issues.push({ level: 'error', code: 'missing-lesson', message: `Outline slot "${slot.slotId}" points to a lesson that is not in the pack.`, entityId: slot.slotId });
    }
  }
  return issues;
}

/** Validate untrusted pack JSON. Never throws; never mutates text. */
export function parsePack(input: unknown): PackParseResult {
  const issues: PackIssue[] = [];
  if (typeof input !== 'object' || input === null) {
    return { ok: false, parsed: null, summary: null, issues: [{ level: 'error', code: 'not-an-object', message: 'The file is not a course pack (expected a JSON object).' }] };
  }
  const version = (input as { schemaVersion?: unknown }).schemaVersion;
  let parsed: ParsedPack;
  if (version === 2) {
    const r = v2Schema.safeParse(input);
    if (!r.success) {
      return { ok: false, parsed: null, summary: null, issues: r.error.issues.slice(0, 25).map((i) => ({ level: 'error' as const, code: 'schema', message: `${i.path.join('.') || '(root)'}: ${i.message}` })) };
    }
    parsed = fromV2(r.data);
  } else if (version === 1) {
    const r = v1Schema.safeParse(input);
    if (!r.success) {
      return { ok: false, parsed: null, summary: null, issues: r.error.issues.slice(0, 25).map((i) => ({ level: 'error' as const, code: 'schema', message: `${i.path.join('.') || '(root)'}: ${i.message}` })) };
    }
    parsed = fromV1(r.data);
    issues.push({
      level: 'warning',
      code: 'legacy-pack',
      message: 'This is the pack format inherited from the earlier app. Its "verified" flags are kept as inherited claims. Ayah examples stay out of practice until their text is checked; words are usable as source-provided.',
    });
  } else {
    return { ok: false, parsed: null, summary: null, issues: [{ level: 'error', code: 'unsupported-version', message: `Unsupported pack schemaVersion: ${String(version)}. This app reads versions 1 and 2.` }] };
  }
  issues.push(...referentialIssues(parsed));
  const ok = !issues.some((i) => i.level === 'error');
  return { ok, parsed: ok ? parsed : null, summary: ok ? summarizePack(parsed) : null, issues };
}

export interface PackDiff {
  vocabulary: { added: string[]; changed: string[]; removed: string[]; unchanged: number };
  examples: { added: string[]; changed: string[]; removed: string[]; unchanged: number };
  lessons: { added: string[]; changed: string[]; removed: string[]; unchanged: number };
}

const textOfVocab = (v: VocabRow) => JSON.stringify([v.lessonId, v.arabic, v.meanings, v.category, v.morphology ?? null, v.sourceRef]);
const textOfExample = (e: ExampleRow) => JSON.stringify([e.surah, e.ayah, e.arabicText, e.translation, e.segments.map((s) => [s.text, s.vocabularyId])]);
const textOfLesson = (l: LessonRow) => JSON.stringify([l.partId, l.order, l.title, l.prerequisiteIds, l.vocabularyIds]);

function diffRows<T extends { id: string }>(current: T[], next: T[], text: (row: T) => string) {
  const cur = new Map(current.map((r) => [r.id, r]));
  const nxt = new Map(next.map((r) => [r.id, r]));
  const added: string[] = [];
  const changed: string[] = [];
  let unchanged = 0;
  for (const [id, row] of nxt) {
    const prev = cur.get(id);
    if (!prev) added.push(id);
    else if (text(prev) !== text(row)) changed.push(id);
    else unchanged += 1;
  }
  const removed = [...cur.keys()].filter((id) => !nxt.has(id));
  return { added, changed, removed, unchanged };
}

/** What would change if `next` replaced the content currently installed. */
export function diffPack(current: { lessons: LessonRow[]; vocabulary: VocabRow[]; examples: ExampleRow[] }, next: ParsedPack): PackDiff {
  return {
    vocabulary: diffRows(current.vocabulary.filter((v) => !v.retired), next.vocabulary, textOfVocab),
    examples: diffRows(current.examples.filter((e) => !e.retired), next.examples, textOfExample),
    lessons: diffRows(current.lessons, next.lessons, textOfLesson),
  };
}

export const contentText = { vocab: textOfVocab, example: textOfExample, lesson: textOfLesson };
