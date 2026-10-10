import { describe, expect, it } from 'vitest';
import { ayahOverview, highlightRanges, usableSegments } from '@/domain/ayahs';
import { EMPTY_STATS } from '@/domain/scheduler';
import type { ScheduleRow, VocabRow } from '@/domain/types';
import { syntheticParsed } from './fixtures';

const course = () => syntheticParsed({ lessons: 3, wordsPerLesson: 6, withExamples: true, sharedExample: true });
const started = (ids: string[], at = '2026-10-09T16:00:00.000Z') =>
  new Map(ids.map((id, i) => [id, { cardId: `${id}|recall`, vocabId: id, skill: 'recall', introducedAt: new Date(new Date(at).getTime() + i * 1000).toISOString(), stats: EMPTY_STATS } as unknown as ScheduleRow]));

describe('words in ayahs', () => {
  it('opens nothing before any word is learned', () => {
    const c = course();
    const o = ayahOverview(c.examples, new Map(c.vocabulary.map((v) => [v.id, v])), new Map());
    expect(o).toMatchObject({ total: 10, closed: 10, knownWords: 0, complete: 0 });
    expect(o.open).toEqual([]);
  });

  it('opens an ayah with its first learned word and lights up more as more are learned', () => {
    const c = course();
    const byId = new Map(c.vocabulary.map((v) => [v.id, v]));
    const lesson1 = c.vocabulary.slice(0, 6).map((v) => v.id);
    const first = ayahOverview(c.examples, byId, started(lesson1));
    expect(first.open.length).toBe(4);
    expect(first.knownWords).toBe(4);
    const shared = first.open.find((a) => a.example.id === 'syn-ex-shared')!;
    expect([shared.known.length, shared.usable.length]).toEqual([1, 2]);
    expect(first.complete).toBe(3);

    const more = ayahOverview(c.examples, byId, started([...lesson1, c.vocabulary[6].id, c.vocabulary[7].id]));
    expect(more.open.length).toBe(5);
    expect(more.knownWords).toBe(6);
    const grown = more.open.find((a) => a.example.id === 'syn-ex-shared')!;
    expect(grown.known.length).toBe(2);
    expect(more.complete).toBe(5);
    // Never fewer than before: learning only adds.
    expect(more.open.length).toBeGreaterThanOrEqual(first.open.length);
  });

  it('never uses a held-back word, a held-back link or an unchecked ayah', () => {
    const c = course();
    const byId = new Map<string, VocabRow>(c.vocabulary.map((v) => [v.id, v]));
    const shared = c.examples.find((e) => e.id === 'syn-ex-shared')!;
    expect(usableSegments(shared, byId)).toEqual([0, 1]);
    byId.set(shared.segments[0].vocabularyId, { ...byId.get(shared.segments[0].vocabularyId)!, status: 'needs-review' });
    expect(usableSegments(shared, byId)).toEqual([1]);
    const linkHeld = { ...shared, segments: shared.segments.map((s, i) => (i === 1 ? { ...s, linkStatus: 'needs-review' as const } : s)) };
    expect(usableSegments(linkHeld, new Map(c.vocabulary.map((v) => [v.id, v])))).toEqual([0]);
    expect(usableSegments({ ...shared, status: 'source-provided' }, new Map(c.vocabulary.map((v) => [v.id, v])))).toEqual([]);
  });

  it('highlights by slicing the stored text, so the pieces rebuild it exactly', () => {
    const c = course();
    const shared = c.examples.find((e) => e.id === 'syn-ex-shared')!;
    const ranges = highlightRanges(shared, [1, 0]);
    expect(ranges.map((r) => r.index)).toEqual([0, 1]);
    let at = 0;
    let rebuilt = '';
    for (const r of ranges) {
      rebuilt += shared.arabicText.slice(at, r.start) + shared.arabicText.slice(r.start, r.end);
      at = r.end;
    }
    expect(rebuilt + shared.arabicText.slice(at)).toBe(shared.arabicText);
    expect(shared.arabicText.slice(ranges[0].start, ranges[0].end)).toBe(shared.segments[0].text);
  });
});
