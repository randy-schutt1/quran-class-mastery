import { describe, expect, it } from 'vitest';
import { ayahToRead } from '@/domain/cards';
import type { CourseData } from '@/domain/planner';
import { buildQuranIndex, LINK_KIND, type LinksFile } from '@/domain/quran';
import type { ExampleRow, VocabRow } from '@/domain/types';

// The ayah shown once a meaning has been chosen. Every "word" here is an
// invented run of letters built from code points, so nothing in this file is
// course text or a word of the Qur'an.

const run = (...points: number[]) => String.fromCodePoint(...points);
const W = run(0x628, 0x62a, 0x62b); // the word
const WITH_PARTICLE = run(0x641) + W; // the word with a letter written onto it
const TWIN = run(0x62c, 0x62d, 0x62e); // a spelling two entries share
const A = run(0x633, 0x634);
const B = run(0x635, 0x636);
const C = run(0x637, 0x638);
const D = run(0x639, 0x63a);

const TEXT = [
  `1|1|${A} ${W} ${B} ${C} ${D}`, // plain, five words
  `1|2|${WITH_PARTICLE} ${A}`, // the shortest, but not the plain form
  `1|3|${W} ${C} ${D}`, // plain, three words
  `2|1|${TWIN} ${A}`,
  '',
].join('\n');

const links: LinksFile = {
  format: 'qcm-ayah-links',
  version: 1,
  sources: { course: { id: 'course-x' }, text: { sha256: 'x' } },
  counts: { ayahs: 4, ayahsLinked: 4, words: 12, wordsLinked: 4, entries: 3, entriesLinked: 2 },
  vocab: ['v-word', 'v-twin-a', 'v-twin-b'],
  ayahs: [
    [0, [[1, 0, LINK_KIND.lemma]]],
    [0, [[0, 0, LINK_KIND.form]]],
    [0, [[0, 0, LINK_KIND.lemma]]],
    [0, [[0, 1, LINK_KIND.lemma]]],
  ],
};

const word = (id: string, arabic: string): VocabRow => ({ id, arabic, meanings: [id], status: 'source-checked' }) as unknown as VocabRow;
const vocab = [word('v-word', W), word('v-twin-a', TWIN), word('v-twin-b', TWIN), word('v-none', run(0x643, 0x644))];
const quran = buildQuranIndex(TEXT, links);
const course: CourseData = { lessons: [], vocab, examples: [], quran };

const own = (id: string, ayah: number, text: string, segment: string): ExampleRow =>
  ({ id, surah: 1, ayah, arabicText: text, translation: null, status: 'source-checked', segments: [{ text: segment, vocabularyId: 'v-word', occurrences: 1, linkStatus: 'source-checked', linkNotes: [] }], sourceRef: { sourceId: 'course', label: 'course' }, inheritedVerified: true, evidence: [], rev: 1 }) as ExampleRow;

describe('the ayah a word is shown in once a meaning has been chosen', () => {
  it('is the shortest ayah where the word stands in its plain form, and the same one each time', () => {
    const shown = ayahToRead(course, vocab[0]);
    expect(shown).toEqual({ exampleId: 'quran:1:3', segmentIndex: 0, mappingId: null });
    expect(ayahToRead(course, vocab[0])).toEqual(shown);
  });

  it('falls back to an ayah where a letter is written onto the word only when there is no plain one', () => {
    const onlyAttached = buildQuranIndex([`1|1|${WITH_PARTICLE} ${A}`, ''].join('\n'), { ...links, ayahs: [[0, [[0, 0, LINK_KIND.form]]]] });
    expect(ayahToRead({ ...course, quran: onlyAttached }, vocab[0])).toEqual({ exampleId: 'quran:1:1', segmentIndex: 0, mappingId: null });
  });

  it('puts an ayah a person has confirmed against the translation first, and carries its link', () => {
    expect(ayahToRead(course, vocab[0], [{ id: 'm1', exampleId: 'quran:1:1', segmentIndex: 0 }])).toEqual({ exampleId: 'quran:1:1', segmentIndex: 0, mappingId: 'm1' });
    // A link to a place this copy does not have is passed over.
    expect(ayahToRead(course, vocab[0], [{ id: 'm0', exampleId: 'quran:9:9', segmentIndex: 0 }, { id: 'm1', exampleId: 'quran:1:1', segmentIndex: 0 }])?.mappingId).toBe('m1');
    expect(ayahToRead(course, vocab[0], [{ id: 'm0', exampleId: 'quran:1:1', segmentIndex: 7 }])?.exampleId).toBe('quran:1:3');
  });

  it('leaves an ayah where the translators word it differently until last', () => {
    expect(ayahToRead(course, vocab[0], [], [{ exampleId: 'quran:1:3' }])?.exampleId).toBe('quran:1:1');
    // Even the form with a letter written on comes before it.
    expect(ayahToRead(course, vocab[0], [], [{ exampleId: 'quran:1:3' }, { exampleId: 'quran:1:1' }])?.exampleId).toBe('quran:1:2');
    expect(ayahToRead(course, vocab[0], [], [{ exampleId: 'quran:1:3' }, { exampleId: 'quran:1:1' }, { exampleId: 'quran:1:2' }])?.exampleId).toBe('quran:1:3');
  });

  it('prefers the course’s own example, and knows it is the same place as the ayah of the wider text', () => {
    const withOwn: CourseData = { ...course, examples: [own('ex-1', 1, `${A} ${W} ${B} ${C} ${D}`, W)] };
    expect(ayahToRead(withOwn, vocab[0])).toEqual({ exampleId: 'ex-1', segmentIndex: 0, mappingId: null });
    // Marked as worded differently under the wider text's id: the course example of the same ayah goes last too.
    expect(ayahToRead(withOwn, vocab[0], [], [{ exampleId: 'quran:1:1' }])?.exampleId).toBe('quran:1:3');
  });

  it('shows none for a spelling the course lists twice, unless a person has confirmed the place', () => {
    expect(ayahToRead(course, vocab[1])).toBeNull();
    expect(ayahToRead(course, vocab[1], [{ id: 'm2', exampleId: 'quran:2:1', segmentIndex: 0 }])).toEqual({ exampleId: 'quran:2:1', segmentIndex: 0, mappingId: 'm2' });
  });

  it('shows none for a word with no ayah, or before the text has loaded', () => {
    expect(ayahToRead(course, vocab[3])).toBeNull();
    expect(ayahToRead({ ...course, quran: null }, vocab[0])).toBeNull();
  });
});
