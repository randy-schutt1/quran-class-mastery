import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { isVocabEligible, parsePack } from '@/domain/content';
import { isScoringItem } from '@/domain/formats';
import { buildQuranIndex, contextChoices, corpusCoverage, exampleFromAyah, LINK_KIND, mainLinks, phraseSpans, readAyah, type LinksFile } from '@/domain/quran';
import { isRepeatedFile, repeatedAyahs, repeatedSummary } from '@/domain/repeated';
import type { VocabRow } from '@/domain/types';
import { hasVerbForms, verbFormItem, verbFormsOf } from '@/domain/verb-forms';
import { baseLetters, sameLetters } from '@/lib/arabic-forms.mjs';
import { COURSE_FILES } from '../../scripts/course-files.mjs';

// The common words, phrases and repeated ayahs added from the Yaqeen Books lists (2026.11.09-1). The first part uses
// a made-up text of Latin tokens; the second checks the files that ship. No course text appears here.

const TEXT = ['1|1|alpha beta gamma delta', '1|2|beta ۖ gamma epsilon', ''].join('\n');
const links = (): LinksFile => ({
  format: 'qcm-ayah-links',
  version: 1,
  sources: { course: { id: 'course-x' }, text: { sha256: 'x' } },
  counts: { ayahs: 2, ayahsLinked: 2, words: 7, wordsLinked: 5, entries: 4, entriesLinked: 4 },
  vocab: ['w-beta', 'w-gamma', 'p-beta-gamma', 'w-alpha'],
  ayahs: [
    [0, [[0, 3, LINK_KIND.form], [1, 0, LINK_KIND.form], [1, 2, LINK_KIND.over], [2, 1, LINK_KIND.lemma], [2, 2, LINK_KIND.over]]],
    // The phrase runs over a pause sign.
    [0, [[0, 0, LINK_KIND.form], [0, 2, LINK_KIND.over], [2, 2, LINK_KIND.over], [2, 1, LINK_KIND.form]]],
  ],
});

describe('a phrase laid over its words', () => {
  const index = buildQuranIndex(TEXT, links());

  it('is never one of the words’ own links, so no word’s position moves', () => {
    expect(mainLinks(index.ayahs[0]).map((l) => l.vocabId)).toEqual(['w-alpha', 'w-beta', 'w-gamma']);
    expect(mainLinks(index.ayahs[1]).map((l) => l.vocabId)).toEqual(['w-beta', 'w-gamma']);
  });

  it('is one run of tokens, a pause sign inside it included', () => {
    expect(phraseSpans(index.ayahs[0])).toEqual([{ vocabId: 'p-beta-gamma', token: 1, length: 2 }]);
    expect(phraseSpans(index.ayahs[1])).toEqual([{ vocabId: 'p-beta-gamma', token: 0, length: 3 }]);
  });

  it('is a segment after the words’ own, covering its words', () => {
    const example = exampleFromAyah(index.ayahs[0]);
    expect(example.segments.map((s) => s.vocabularyId)).toEqual(['w-alpha', 'w-beta', 'w-gamma', 'p-beta-gamma']);
    const phrase = example.segments[3];
    expect(phrase.over).toBe(true);
    expect(phrase.text).toBe('beta gamma');
    expect(example.arabicText.slice(phrase.at!, phrase.at! + phrase.text.length)).toBe('beta gamma');
    expect(example.segments.slice(0, 3).every((s) => !s.over)).toBe(true);
  });

  it('adds no word to any count of linked words', () => {
    expect(readAyah(index.ayahs[0], () => true).readable).toBe(3);
    expect(readAyah(index.ayahs[0], (id) => id === 'p-beta-gamma').readable).toBe(0);
    expect(corpusCoverage(index, (id) => id === 'p-beta-gamma').wholeLinked).toBe(0);
  });

  it('is found in the ayahs it stands in, and asked there by its own segment', () => {
    expect(index.byVocab.get('p-beta-gamma')).toEqual([0, 1]);
    const choices = contextChoices(index, 'p-beta-gamma');
    expect(choices).toHaveLength(2);
    for (const c of choices) {
      const a = index.ayahs.find((x) => `quran:${x.surah}:${x.ayah}` === c.exampleId)!;
      expect(c.segmentIndex).toBe(mainLinks(a).length);
      expect(exampleFromAyah(a).segments[c.segmentIndex].vocabularyId).toBe('p-beta-gamma');
    }
  });
});

describe('verb forms', () => {
  // Invented letter sequences, from code points.
  const cp = (...points: number[]) => String.fromCodePoint(...points);
  const form = (a: number, b: number) => ({ arabic: cp(a, 0x64e, b, 0x64e), place: '1:1' });
  const verb = (forms: VocabRow['forms']): VocabRow => ({
    id: 'v1', lessonId: 'l1', order: 1, courseOrder: 0, arabic: cp(0x628, 0x62a), meanings: ['to test'], category: 'Common verbs', exampleIds: [],
    sourceRef: { sourceId: 's', pdfPage: 1, printedPage: null, label: null }, inheritedVerified: false, status: 'source-provided', spellingNotes: [], evidence: [], rev: 1, forms,
  });

  it('asks only forms that are written differently, and only with three or more to choose from', () => {
    const v = verb({ past: form(0x628, 0x62a), present: form(0x62c, 0x62d), imperative: form(0x62c, 0x62d), activeParticiple: form(0x62e, 0x62f), verbalNoun: form(0x631, 0x632) });
    // The present and the imperative are written alike here: neither is asked.
    expect(verbFormsOf(v).map((f) => f.name)).toEqual(['past', 'activeParticiple', 'verbalNoun']);
    expect(hasVerbForms(v)).toBe(true);
    expect(hasVerbForms(verb({ past: form(0x628, 0x62a), present: form(0x62c, 0x62d) }))).toBe(false);
    expect(verbFormItem(verb({ past: form(0x628, 0x62a) }), 's')).toBeNull();
  });

  it('is a card chosen from names: the asked form among the options, the same for the same seed, never moving a schedule', () => {
    const v = verb({ past: form(0x628, 0x62a), present: form(0x62c, 0x62d), activeParticiple: form(0x62e, 0x62f), verbalNoun: form(0x631, 0x632) });
    const item = verbFormItem(v, 'seed-a')!;
    expect(item.format).toBe('verb-form');
    expect(item.taskType).toBe('recognition');
    expect(isScoringItem(item)).toBe(false);
    expect(item.options).toContain(item.verbForm);
    expect(new Set(item.options).size).toBe(4);
    expect(verbFormItem(v, 'seed-a')).toEqual(item);
  });
});

describe('the built-in course with the common words and phrases', () => {
  const pack = parsePack(JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8'))).parsed!;
  const links = JSON.parse(readFileSync(COURSE_FILES.links, 'utf8')) as LinksFile;
  const text = readFileSync('quran/text/quran-uthmani.txt', 'utf8');
  const quran = buildQuranIndex(text, links);
  const workbook = pack.vocabulary.filter((v) => !v.linkAs);
  const added = pack.vocabulary.filter((v) => v.linkAs);

  it('keeps the workbook as it was: its parts, lessons and entries first and unchanged in number', () => {
    expect(workbook).toHaveLength(467);
    expect(pack.lessons.filter((l) => ['part-1', 'part-2', 'part-3'].includes(l.partId))).toHaveLength(35);
    expect(pack.pack.outline.map((p) => p.id)).toEqual(['part-1', 'part-2', 'part-3', 'part-4', 'part-5']);
    expect(added.every((v) => v.id.startsWith('yq-'))).toBe(true);
    expect(added.every((v) => v.lessonId.startsWith('part-4') || v.lessonId.startsWith('part-5'))).toBe(true);
  });

  it('never adds a second entry with the letters of a workbook entry', () => {
    const clashes = added.filter((a) => !/\s/.test(a.arabic.trim()) && workbook.some((w) => sameLetters(w.arabic, a.arabic)));
    expect(clashes.map((v) => v.id)).toEqual([]);
  });

  it('gives every added entry its list, a source in the pack, and its checks', () => {
    const sources = new Set(pack.pack.sources.map((s) => s.id));
    for (const v of added) {
      expect(v.lists?.length).toBe(1);
      expect(sources.has(v.sourceRef.sourceId)).toBe(true);
      expect(v.evidence.length).toBeGreaterThan(0);
      expect(isVocabEligible(v)).toBe(true);
    }
    const lessonIds = new Set(pack.lessons.map((l) => l.id));
    for (const l of pack.lessons) for (const p of l.prerequisiteIds) expect(lessonIds.has(p)).toBe(true);
  });

  it('stands every phrase somewhere in the text, laid over its words', () => {
    const phrases = added.filter((v) => v.linkAs === 'over');
    expect(phrases.length).toBeGreaterThan(480);
    expect(phrases.filter((v) => (quran.byVocab.get(v.id) ?? []).length === 0).map((v) => v.id)).toEqual([]);
  });

  it('keeps verb forms only as found in the text, and drills them only where three differ', () => {
    const verbs = pack.vocabulary.filter((v) => v.forms);
    expect(verbs.length).toBeGreaterThan(150);
    expect(verbs.filter(hasVerbForms).length).toBeGreaterThan(100);
  });
});

describe('the repeated ayahs', () => {
  const raw = readFileSync(COURSE_FILES.repeated, 'utf8');
  const file: unknown = JSON.parse(raw);
  const links = JSON.parse(readFileSync(COURSE_FILES.links, 'utf8')) as LinksFile;
  const quran = buildQuranIndex(readFileSync('quran/text/quran-uthmani.txt', 'utf8'), links);

  it('holds places only, never the text', () => {
    expect(isRepeatedFile(file)).toBe(true);
    expect(/[؀-ۿ]/.test(raw)).toBe(false);
  });

  it('are fifty, each the same letters in every place it stands (two stand whole in one place; the list counts a near twin)', () => {
    if (!isRepeatedFile(file)) throw new Error('not a repeated-ayahs file');
    const list = repeatedAyahs(file, quran, () => false);
    expect(list).toHaveLength(50);
    const byRef = new Map(quran.ayahs.map((a) => [`${a.surah}:${a.ayah}`, a]));
    for (const r of list) {
      expect(r.places.length).toBeGreaterThanOrEqual(1);
      const letters = new Set(r.places.map((p) => baseLetters(byRef.get(p)!.text)));
      expect(letters.size).toBe(1);
      expect(r.linked).toBe(0);
    }
    const all = repeatedSummary(repeatedAyahs(file, quran, () => true));
    expect(all.total).toBe(50);
    expect(list.filter((r) => r.places.length < 2)).toHaveLength(2);
    expect(all.places).toBeGreaterThan(100);
  });
});

describe('the merge and the links are up to date', () => {
  it.skipIf(!existsSync('private-content/yaqeen-words.json'))('course-merge-yaqeen --check', () => {
    expect(() => execFileSync('node', ['scripts/course-merge-yaqeen.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
