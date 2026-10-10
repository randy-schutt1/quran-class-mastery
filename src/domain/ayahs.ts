import { isExampleEligible, isVocabEligible, usableSegmentIndex } from './content';
import type { ExampleRow, ScheduleRow, VocabRow } from './types';

// "Words in ayahs" grows with the learner. An ayah opens when the first of its
// course words has been introduced, and shows more highlighted words as more
// of them are learned. Words not yet learned are never highlighted or revealed.

export interface AyahProgress {
  example: ExampleRow;
  /** Segment indexes that can be used at all (checked ayah, usable link, usable word). */
  usable: number[];
  /** Usable segments whose word the learner has started. */
  known: number[];
  /** When its first word was introduced; null while still closed. */
  openedAt: string | null;
}

export interface AyahOverview {
  open: AyahProgress[];
  closed: number;
  total: number;
  /** Highlighted words across open ayahs. */
  knownWords: number;
  /** Ayahs in which every usable course word is known. */
  complete: number;
}

export function usableSegments(example: ExampleRow, vocabById: Map<string, VocabRow>): number[] {
  if (!isExampleEligible(example)) return [];
  const out: number[] = [];
  example.segments.forEach((s, i) => {
    const v = vocabById.get(s.vocabularyId);
    if (v && isVocabEligible(v) && usableSegmentIndex(example, s.vocabularyId) === i) out.push(i);
  });
  return out;
}

export function ayahOverview(examples: ExampleRow[], vocabById: Map<string, VocabRow>, recallByVocab: Map<string, ScheduleRow>): AyahOverview {
  const open: AyahProgress[] = [];
  let total = 0;
  for (const example of examples) {
    const usable = usableSegments(example, vocabById);
    if (usable.length === 0) continue;
    total += 1;
    const known = usable.filter((i) => recallByVocab.has(example.segments[i].vocabularyId));
    if (known.length === 0) continue;
    const openedAt = known.map((i) => (recallByVocab.get(example.segments[i].vocabularyId) as ScheduleRow).introducedAt).sort()[0];
    open.push({ example, usable, known, openedAt });
  }
  // Newest first, so growth is the first thing seen.
  open.sort((a, b) => (b.openedAt ?? '').localeCompare(a.openedAt ?? '') || a.example.surah - b.example.surah || a.example.ayah - b.example.ayah);
  return {
    open,
    closed: total - open.length,
    total,
    knownWords: open.reduce((n, a) => n + a.known.length, 0),
    complete: open.filter((a) => a.known.length === a.usable.length).length,
  };
}

/** Where each highlighted segment sits in the ayah text, in reading order, without overlaps. */
export function highlightRanges(example: ExampleRow, indexes: number[]): { index: number; start: number; end: number }[] {
  const ranges = indexes
    .map((index) => {
      const start = example.segments[index].at ?? example.arabicText.indexOf(example.segments[index].text);
      return { index, start, end: start + example.segments[index].text.length };
    })
    .filter((r) => r.start >= 0)
    .sort((a, b) => a.start - b.start);
  const out: typeof ranges = [];
  for (const r of ranges) if (out.length === 0 || r.start >= out[out.length - 1].end) out.push(r);
  return out;
}
