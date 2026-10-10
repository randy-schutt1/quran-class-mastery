// Synthetic course pack generator shared by unit and browser tests.
// No course text and no Qur'an text appears here: "Arabic" fields hold
// generated placeholder tokens, and example text is a Latin placeholder so it
// can never be mistaken for an ayah.

const LETTERS = ['ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ'];

export function syntheticToken(n: number): string {
  // Three-letter placeholder with marks, unique per n.
  const a = LETTERS[n % 16];
  const b = LETTERS[Math.floor(n / 16) % 16];
  const c = LETTERS[Math.floor(n / 256) % 16];
  return `${a}َ${b}ِ${c}ُ${n >= 4096 ? LETTERS[Math.floor(n / 4096) % 16] : ''}`;
}

export interface SyntheticOptions {
  lessons?: number;
  wordsPerLesson?: number;
  withExamples?: boolean;
  version?: string;
  /** Adds one example that contains a word from lesson 1 and a word from lesson 2. */
  sharedExample?: boolean;
  schemaVersion?: 1 | 2;
}

export function syntheticPackJson(opts: SyntheticOptions = {}): Record<string, unknown> {
  const lessonCount = opts.lessons ?? 3;
  const per = opts.wordsPerLesson ?? 6;
  const lessons: { id: string; partId: string; order: number; title: string; prerequisiteIds: string[]; vocabularyIds: string[]; sourceRef: unknown }[] = [];
  const vocabulary: unknown[] = [];
  const examples: unknown[] = [];
  let n = 0;
  for (let l = 0; l < lessonCount; l += 1) {
    const lessonId = `syn-l${String(l + 1).padStart(2, '0')}`;
    const ids: string[] = [];
    for (let w = 0; w < per; w += 1) {
      const id = `syn-${lessonId}-${String(w + 1).padStart(3, '0')}`;
      ids.push(id);
      const exampleIds = opts.withExamples && w % 2 === 0 ? [`syn-ex-${n}`] : [];
      vocabulary.push({
        id,
        lessonId,
        order: w + 1,
        arabic: syntheticToken(n),
        meanings: [`meaning ${n}`],
        category: `Category ${l + 1}`,
        exampleIds,
        sourceRef: { sourceId: 'synthetic-source', pdfPage: 10 + l, printedPage: l, label: `List ${l + 1}` },
        inheritedVerified: true,
        status: 'source-provided',
        spellingNotes: [],
        evidence: [],
      });
      if (exampleIds.length) {
        examples.push({
          id: exampleIds[0],
          surah: 1,
          ayah: 1,
          arabicText: `PLACEHOLDER ${syntheticToken(n)} TEXT`,
          translation: null,
          segments: [{ text: syntheticToken(n), vocabularyId: id, occurrences: 1, linkStatus: 'source-provided', linkNotes: [] }],
          sourceRef: { sourceId: 'synthetic-source', label: 'Synthetic placeholder, not Qur’an text' },
          inheritedVerified: true,
          status: 'source-checked',
          evidence: [{ checkedBy: 'agent-automated', checkedAt: '2026-01-01T00:00:00.000Z', scope: 'fixture', method: 'synthetic', outcome: 'exact' }],
        });
      }
      n += 1;
    }
    lessons.push({ id: lessonId, partId: l < Math.ceil(lessonCount / 2) ? 'syn-part-1' : 'syn-part-2', order: l, title: `Synthetic lesson ${l + 1}`, prerequisiteIds: l === 0 ? [] : [`syn-l${String(l).padStart(2, '0')}`], vocabularyIds: ids, sourceRef: { sourceId: 'synthetic-source', pdfPages: [10 + l], printedPages: [l] } });
  }
  if (opts.sharedExample && lessonCount >= 2 && per >= 2) {
    const first = vocabulary[1] as { id: string; exampleIds: string[] };
    const second = vocabulary[per + 1] as { id: string; exampleIds: string[] };
    first.exampleIds.push('syn-ex-shared');
    second.exampleIds.push('syn-ex-shared');
    examples.push({
      id: 'syn-ex-shared',
      surah: 2,
      ayah: 2,
      arabicText: `PLACEHOLDER ${syntheticToken(1)} AND ${syntheticToken(per + 1)} TEXT`,
      translation: null,
      segments: [
        { text: syntheticToken(1), vocabularyId: first.id, occurrences: 1, linkStatus: 'source-provided', linkNotes: [] },
        { text: syntheticToken(per + 1), vocabularyId: second.id, occurrences: 1, linkStatus: 'source-provided', linkNotes: [] },
      ],
      sourceRef: { sourceId: 'synthetic-source', label: 'Synthetic placeholder, not Qur\u2019an text' },
      inheritedVerified: true,
      status: 'source-checked',
      evidence: [{ checkedBy: 'agent-automated', checkedAt: '2026-01-01T00:00:00.000Z', scope: 'fixture', method: 'synthetic', outcome: 'exact' }],
    });
  }
  const partIds = [...new Set(lessons.map((l) => l.partId))];
  return {
    format: 'qcm-content-pack',
    schemaVersion: 2,
    id: 'synthetic-pack',
    version: opts.version ?? 'test-1',
    title: 'Synthetic test pack',
    createdAt: '2026-01-01T00:00:00.000Z',
    derivedFrom: null,
    sources: [{ id: 'synthetic-source', title: 'Synthetic source', fileName: 'synthetic.pdf', sha256: null, bytes: null, pages: 50, printedPageOffset: 10, role: 'fixture', rightsNote: null }],
    outline: partIds.map((id, i) => ({ id, order: i, title: `Part ${i + 1}`, slots: lessons.filter((l) => l.partId === id).map((l) => ({ slotId: l.id, kind: 'lesson', lessonId: l.id, status: 'in-pack' })) })),
    lessons,
    vocabulary,
    examples,
  };
}
