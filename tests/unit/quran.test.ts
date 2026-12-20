import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { usableSegmentIndex } from '@/domain/content';
import { highlightRanges } from '@/domain/ayahs';
import { contextExampleFor } from '@/domain/planner';
import { ayahByExampleId, buildQuranIndex, contextChoices, exampleFromAyah, isLinksFile, LINK_KIND, quranOverview, readAyah, type LinksFile } from '@/domain/quran';
import { COURSE_FILES } from '../../scripts/course-files.mjs';

// The first half uses a made-up "text" of Latin tokens, so nothing here can be
// mistaken for an ayah. The second half checks the real files that ship.

const TEXT = ['1|1|open one two three', '1|2|four \u06D6 five', '2|1|open one two three six seven', '2|2|eight nine', '# a notice line that is not an ayah', ''].join('\n');
const links = (over: Partial<LinksFile> = {}): LinksFile => ({
  format: 'qcm-ayah-links',
  version: 1,
  sources: { course: { id: 'course-x' }, text: { sha256: 'x' } },
  counts: { ayahs: 4, ayahsLinked: 3, words: 10, wordsLinked: 5, entries: 4, entriesLinked: 4 },
  vocab: ['v-and', 'v-one', 'v-two', 'v-six'],
  ayahs: [
    [0, [[1, 1, LINK_KIND.lemma], [2, 2, LINK_KIND.form]]],
    [0, [[2, 0, LINK_KIND.attached]]],
    // The first four tokens are a printed opening that is not part of the ayah.
    [4, [[4, 3, LINK_KIND.lemma], [4, 0, LINK_KIND.attached], [5, 1, LINK_KIND.shared], [5, 2, LINK_KIND.shared]]],
    [0, []],
  ],
  ...over,
});

describe('the Qur’an index', () => {
  const index = buildQuranIndex(TEXT, links());

  it('reads one ayah per line and sets aside a printed opening', () => {
    expect(index.ayahs.map((a) => `${a.surah}:${a.ayah}`)).toEqual(['1:1', '1:2', '2:1', '2:2']);
    expect(index.ayahs[2].text).toBe('six seven');
    expect(index.ayahs[2].links.map((l) => [l.token, l.vocabId])).toEqual([[0, 'v-six'], [0, 'v-and'], [1, 'v-one'], [1, 'v-two']]);
  });

  it('does not count a pause sign as a word', () => {
    expect(index.ayahs[1].tokens).toHaveLength(3);
    expect(index.ayahs[1].words).toBe(2);
    expect(index.ayahs[1].isWord).toEqual([true, false, true]);
  });

  it('keeps every token exactly as written and knows where each starts', () => {
    for (const a of index.ayahs) {
      expect(a.tokens.join(' ')).toBe(a.text);
      a.tokens.forEach((t, i) => expect(a.text.slice(a.starts[i], a.starts[i] + t.length)).toBe(t));
    }
  });

  it('refuses a links file that does not fit the text', () => {
    expect(() => buildQuranIndex('1|1|only one', links())).toThrow(/ayahs/);
    expect(() => buildQuranIndex(TEXT, links({ ayahs: [[0, [[9, 1, 2]]], [0, []], [4, []], [0, []]] }))).toThrow(/outside/);
    expect(isLinksFile({ format: 'something else' })).toBe(false);
    expect(isLinksFile(links())).toBe(true);
  });

  it('lists an entry’s ayahs only where it is the word itself', () => {
    expect(index.byVocab.get('v-one')).toEqual([0, 2]);
    expect(index.byVocab.get('v-and')).toBeUndefined();
  });

  it('counts a word as readable only when the word itself is known', () => {
    const none = readAyah(index.ayahs[0], () => false);
    expect(none.readable).toBe(0);
    expect(none.known.size).toBe(0);
    // Knowing only a particle written onto a word does not make the word readable.
    const particle = readAyah(index.ayahs[2], (id) => id === 'v-and');
    expect(particle.readable).toBe(0);
    expect(particle.known.get(0)).toEqual(['v-and']);
    const both = readAyah(index.ayahs[2], (id) => id === 'v-and' || id === 'v-six');
    expect(both.readable).toBe(1);
    expect(both.known.get(0)).toEqual(['v-six', 'v-and']);
    // A spelling listed under two entries is readable once either is known, and shows only what is known.
    const shared = readAyah(index.ayahs[2], (id) => id === 'v-two');
    expect(shared.readable).toBe(1);
    expect(shared.known.get(1)).toEqual(['v-two']);
  });

  it('never reveals a word the learner has not started', () => {
    const overview = quranOverview(index, () => false);
    expect(overview).toMatchObject({ open: [], all: 0, half: 0, readableWords: 0, total: 4, words: 10 });
  });

  it('puts the ayahs the learner can read most of first', () => {
    const overview = quranOverview(index, (id) => id === 'v-one' || id === 'v-six' || id === 'v-two');
    // 2:1 is fully readable (2 of 2), 1:1 two of four.
    expect(overview.open.map((r) => `${r.ayah.surah}:${r.ayah.ayah} ${r.readable}/${r.ayah.words}`)).toEqual(['2:1 2/2', '1:1 2/4']);
    expect(overview).toMatchObject({ all: 1, half: 2, readableWords: 4 });
  });

  it('turns an ayah into a practice example with each word at its exact place', () => {
    const a = index.ayahs[0];
    const example = exampleFromAyah(a);
    expect(example).toMatchObject({ id: 'quran:1:1', surah: 1, ayah: 1, arabicText: 'open one two three', status: 'source-checked', translation: null });
    expect(example.segments.map((s) => [s.text, s.vocabularyId, s.at])).toEqual([['one', 'v-one', 5], ['two', 'v-two', 9]]);
    expect(highlightRanges(example, [0, 1])).toEqual([{ index: 0, start: 5, end: 8 }, { index: 1, start: 9, end: 12 }]);
    expect(usableSegmentIndex(example, 'v-two')).toBe(1);
    expect(ayahByExampleId(index, 'quran:1:1')).toBe(a);
    expect(ayahByExampleId(index, 'some-course-example')).toBeUndefined();
  });

  it('does not ask a meaning in context where the spelling belongs to several entries, or is only an attached particle', () => {
    expect(contextChoices(index, 'v-one').map((c) => c.exampleId)).toEqual(['quran:1:1']);
    expect(contextChoices(index, 'v-two').map((c) => c.exampleId)).toEqual(['quran:1:1']);
    expect(contextChoices(index, 'v-and')).toEqual([]);
    const shared = exampleFromAyah(index.ayahs[2]);
    expect(usableSegmentIndex(shared, 'v-one')).toBe(-1);
    expect(usableSegmentIndex(shared, 'v-six')).toBe(0);
  });

  it('lets context practice draw on these ayahs when the course has no example of its own', () => {
    const course = { lessons: [], vocab: [], examples: [], quran: index };
    expect(contextExampleFor(course, 'v-six', 'seed')).toEqual({ exampleId: 'quran:2:1', segmentIndex: 0 });
    expect(contextExampleFor(course, 'v-and', 'seed')).toBeNull();
    expect(contextExampleFor({ ...course, quran: null }, 'v-six', 'seed')).toBeNull();
  });
});

describe('the files that ship', () => {
  const root = process.cwd();
  const text = readFileSync(join(root, 'quran', 'text', 'quran-uthmani.txt'), 'utf8');
  const file = JSON.parse(readFileSync(join(root, COURSE_FILES.links), 'utf8')) as LinksFile;
  const pack = JSON.parse(readFileSync(join(root, COURSE_FILES.pack), 'utf8')) as { id: string; vocabulary: { id: string }[]; examples: { surah: number; ayah: number; arabicText: string }[] };

  it('the links file is exactly what the script makes from the text, the grammar file, the course and the rules', () => {
    expect(execFileSync(process.execPath, ['scripts/link-ayahs.mjs', '--check'], { cwd: root, encoding: 'utf8' })).toContain('matches its sources');
  });

  it('fits the text, and every link points at a real course entry', () => {
    expect(isLinksFile(file)).toBe(true);
    const index = buildQuranIndex(text, file);
    expect(index.ayahs).toHaveLength(6236);
    expect(index.courseId).toBe(pack.id);
    const ids = new Set(pack.vocabulary.map((v) => v.id));
    expect(file.vocab.every((id) => ids.has(id))).toBe(true);
    expect(index.ayahs.every((a) => a.links.every((l) => a.isWord[l.token]))).toBe(true);
  });

  it('shows each of the course’s own example ayahs with the same wording the course stored', () => {
    const index = buildQuranIndex(text, file);
    const byRef = new Map(index.ayahs.map((a) => [`${a.surah}:${a.ayah}`, a.text]));
    // Three stored examples begin with a stray space left by the site they were checked against.
    const same = pack.examples.filter((e) => byRef.get(`${e.surah}:${e.ayah}`) === e.arabicText.trim()).length;
    expect(same).toBe(pack.examples.length);
  });
});
