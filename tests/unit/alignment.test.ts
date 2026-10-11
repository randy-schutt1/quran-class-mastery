import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildTranslationIndex, candidatesFor, findGloss, footnoteFor, glossMatchOf, isCandidatesFile, mappingId, searchable, spanHasGloss, usableMapping, versePieces, type MappingReview, type TranslationFile } from '@/domain/alignment';
import { bilingualCard, spanText } from '@/domain/bilingual';
import { isVocabEligible, parsePack } from '@/domain/content';
import { isIntroduction, isScoringItem } from '@/domain/formats';
import { acceptedAnswers } from '@/domain/grading';
import type { CourseData } from '@/domain/planner';
import { buildQuranIndex, type LinksFile } from '@/domain/quran';
import { syntheticParsed, syntheticToken } from './fixtures';

// Synthetic text only: placeholder tokens for Arabic and invented English
// sentences for verses. No translation text appears in this file.

const parsed = syntheticParsed({ lessons: 2, wordsPerLesson: 6 });
const vocab = parsed.vocabulary;
const ids = vocab.map((v) => v.id);

// Four invented "ayahs". Word n of the course is token syntheticToken(n).
const AYAHS = [
  { tokens: [0, 1, 2], verse: 'Here meaning 0 stands, then meaning 1 and [surely] meaning 2.[7]', notes: '[7] An invented note.' },
  { tokens: [3, 4], verse: 'Meaning 3 comes twice: meaning 3 again, with meaning 4.', notes: '' },
  { tokens: [5, 6], verse: 'Other words entirely [meaning 5] for the first; meaning 6s for the second.', notes: '' },
  { tokens: [7, 8, 9], verse: 'Meaning 7, meaning 8, meaning 9.', notes: '' },
];
const text = AYAHS.map((a, i) => `1|${i + 1}|${a.tokens.map(syntheticToken).join(' ')}`).join('\n');
const links: LinksFile = { format: 'qcm-ayah-links', version: 1, sources: { course: { id: parsed.pack.id }, text: { sha256: 'x' } }, counts: { ayahs: 4, ayahsLinked: 4, words: 10, wordsLinked: 10, entries: 12, entriesLinked: 10 }, vocab: ids, ayahs: AYAHS.map((a) => [0, a.tokens.map((n, t) => [t, n, 1] as [number, number, number])]) };
const quran = buildQuranIndex(text, links);
const file: TranslationFile = { format: 'qcm-translation', version: 1, language: 'en', source: { name: 'Test source', key: 'test_key', title: 'Invented', version: '0.0.1', lastUpdate: '2026-01-01', retrievedAt: '2026-01-01', page: 'https://example.invalid' }, ayahs: AYAHS.map((a, i) => [1, i + 1, a.verse, a.notes]) };
const translation = buildTranslationIndex(file, 'sha-test');
const course: CourseData = { lessons: parsed.lessons, vocab, examples: [], quran };

const review = (n: number, start: number, end: number, over: Partial<MappingReview> = {}): MappingReview => {
  const c = candidatesFor(vocab[n], quran, translation)[0];
  return { id: c.id, vocabId: c.vocabId, exampleId: c.exampleId, segmentIndex: c.segmentIndex, token: c.token, status: 'reviewed', english: { start, end }, reviewedBy: 'owner', reviewedAt: '2026-10-10T12:00:00.000Z', translationVersion: '0.0.1', translationSha256: 'sha-test', ...over };
};

describe('finding the course meaning in a verse', () => {
  it('keeps every position while blanking brackets and folding letters', () => {
    const verse = 'Allāh [the One] said.[12]';
    const s = searchable(verse);
    expect(s.length).toBe(verse.length);
    expect(s.startsWith('allah ')).toBe(true);
    expect(s.includes('the one')).toBe(false);
    expect(s.includes('12')).toBe(false);
    expect(s.slice(verse.indexOf('said'), verse.indexOf('said') + 4)).toBe('said');
  });

  it('finds whole words only, outside brackets, with plain inflections', () => {
    const one = findGloss(AYAHS[0].verse, ['meaning 2']);
    expect(one.map((s) => AYAHS[0].verse.slice(s.start, s.end))).toEqual(['meaning 2']);
    // Twice in the verse: both are reported, and a person must say which.
    expect(findGloss(AYAHS[1].verse, ['meaning 3']).length).toBe(2);
    // Only inside brackets: not found. Supplied words stand for no Arabic word.
    expect(findGloss(AYAHS[2].verse, ['meaning 5'])).toEqual([]);
    // A plural of the last word counts.
    expect(findGloss(AYAHS[2].verse, ['meaning 6']).map((s) => AYAHS[2].verse.slice(s.start, s.end))).toEqual(['meaning 6s']);
    // Not as part of a longer word.
    expect(findGloss('The hand of a handsome man.', ['hand']).length).toBe(1);
    expect(findGloss('He went away.', ['to go'])).toEqual([]);
    expect(findGloss('They believed and were believing.', ['to believe']).length).toBe(2);
  });

  it('sorts each candidate into once, more than once, or not at all', () => {
    const kinds = (n: number) => candidatesFor(vocab[n], quran, translation).map((c) => c.kind);
    expect(kinds(2)).toEqual(['unique']);
    expect(kinds(3)).toEqual(['ambiguous']);
    expect(kinds(5)).toEqual(['divergent']);
    const c = candidatesFor(vocab[1], quran, translation)[0];
    expect(c).toMatchObject({ exampleId: 'quran:1:1', token: 1, segmentIndex: 1, id: mappingId({ surah: 1, ayah: 1 }, 1, ids[1]) });
    // A word the Qur'an text does not hold has no candidates, rather than an invented one.
    expect(candidatesFor(vocab[11], quran, translation)).toEqual([]);
  });

  it('splits a verse into text, the translators’ bracketed words and footnote marks, and finds the note', () => {
    const pieces = versePieces(AYAHS[0].verse);
    expect(pieces.map((p) => p.kind)).toEqual(['text', 'supplied', 'text', 'note']);
    expect(pieces.map((p) => p.text).join('')).toBe(AYAHS[0].verse);
    expect(footnoteFor(AYAHS[0].notes, '[7]')).toBe('An invented note.');
    expect(footnoteFor('[1] First. [2] Second.', '[1]')).toBe('First.');
    expect(footnoteFor(AYAHS[0].notes, '[9]')).toBeNull();
    // A bracket inside a bracket stays part of the outer one, and nothing inside can be matched.
    const nested = 'Plain [added [more] words] plain.';
    expect(versePieces(nested).map((p) => [p.kind, p.text])).toEqual([['text', 'Plain '], ['supplied', '[added [more] words]'], ['text', ' plain.']]);
    expect(findGloss(nested, ['words'])).toEqual([]);
    expect(findGloss(nested, ['plain']).length).toBe(2);
  });
});

describe('only a confirmed link that still fits the text is used', () => {
  const span = (n: number, phrase: string) => {
    const verse = AYAHS.find((a) => a.tokens.includes(n))!.verse;
    const start = verse.toLowerCase().indexOf(phrase);
    return [start, start + phrase.length] as const;
  };

  it('accepts a confirmed span and refuses one that is rejected, stale, out of range or inside brackets', () => {
    const ok = review(2, ...span(2, 'meaning 2'));
    expect(usableMapping(ok, quran, translation)).toBe(true);
    expect(spanText(translation, ok)).toBe('meaning 2');
    expect(usableMapping({ ...ok, status: 'rejected' }, quran, translation)).toBe(false);
    expect(usableMapping({ ...ok, translationSha256: 'another-version' }, quran, translation)).toBe(false);
    expect(usableMapping({ ...ok, english: { start: 10, end: 9999 } }, quran, translation)).toBe(false);
    expect(usableMapping({ ...ok, english: null }, quran, translation)).toBe(false);
    const inBrackets = review(2, AYAHS[0].verse.indexOf('[surely]'), AYAHS[0].verse.indexOf('[surely]') + 8);
    expect(usableMapping(inBrackets, quran, translation)).toBe(false);
    // Pointing at a word that is not this entry.
    expect(usableMapping({ ...ok, segmentIndex: 0 }, quran, translation)).toBe(false);
  });

  it('builds two-language cards only from confirmed links, with one right answer among the choices', () => {
    const mappings = new Map<string, MappingReview[]>();
    for (const n of [0, 1, 2, 4, 7, 8]) {
      const m = review(n, ...span(n, `meaning ${n}`));
      mappings.set(m.vocabId, [m]);
    }
    const input = { course, translation, mappings };
    // No confirmed link: no card, whatever the kind.
    expect(bilingualCard(input, vocab[3], 's', 'meaning')).toBeNull();
    expect(bilingualCard(input, vocab[3], 's', 'wording')).toBeNull();

    const meaning = bilingualCard(input, vocab[1], 's', 'meaning')!;
    expect(meaning).toMatchObject({ format: 'context-typed', taskType: 'context', skill: 'context', exampleId: 'quran:1:1', segmentIndex: 1, mappingId: mappings.get(ids[1])![0].id });
    expect(meaning.practiceOnly).toBeUndefined();

    const wording = bilingualCard(input, vocab[1], 's', 'wording')!;
    expect(wording).toMatchObject({ format: 'cloze-en', taskType: 'recognition' });
    expect(wording.options!.length).toBe(wording.choices!.length);
    expect(wording.options![wording.choices!.indexOf(ids[1])]).toBe('meaning 1');
    // No other choice is a wording the course would accept for this word.
    const accepted = acceptedAnswers(vocab[1].meanings);
    for (const [i, id] of wording.choices!.entries()) if (id !== ids[1]) expect(accepted.has(wording.options![i].toLowerCase())).toBe(false);
    expect(new Set(wording.options!.map((o) => o.toLowerCase())).size).toBe(wording.options!.length);

    const arabic = bilingualCard(input, vocab[1], 's', 'arabic')!;
    expect(arabic).toMatchObject({ format: 'cloze-en-ar', skill: 'produce' });
    expect(arabic.options![arabic.choices!.indexOf(ids[1])]).toBe(syntheticToken(1));
    expect(new Set(arabic.options).size).toBe(arabic.options!.length);

    // Too few other confirmed links to offer real choices: no card rather than a give-away.
    const thin = { course, translation, mappings: new Map([[ids[1], mappings.get(ids[1])!]]) };
    expect(bilingualCard(thin, vocab[1], 's', 'wording')).toBeNull();

    // With writing Arabic switched on, the English-to-Arabic gap is written: production, with nothing to choose from,
    // and it needs no other confirmed links.
    const written = bilingualCard({ ...thin, writeArabic: true }, vocab[1], 's', 'arabic')!;
    expect(written).toMatchObject({ format: 'cloze-en-ar-typed', taskType: 'production', skill: 'produce', cardId: `${ids[1]}|produce`, mappingId: mappings.get(ids[1])![0].id });
    expect(written.choices).toBeUndefined();
    expect(isScoringItem(written)).toBe(true);
    // The other two kinds are unchanged by that setting.
    expect(bilingualCard({ ...input, writeArabic: true }, vocab[1], 's', 'wording')!.format).toBe('cloze-en');
    expect(bilingualCard({ ...input, writeArabic: true }, vocab[1], 's', 'meaning')!.format).toBe('context-typed');
  });
});

describe('a link whose words are not the course meaning', () => {
  const span = (n: number, phrase: string) => {
    const verse = AYAHS.find((a) => a.tokens.includes(n))!.verse;
    const start = verse.toLowerCase().indexOf(phrase);
    return [start, start + phrase.length] as const;
  };

  it('is the course meaning only when that meaning stands in the marked words; otherwise it is what a person said, and a different wording if nobody said', () => {
    const exact = review(2, ...span(2, 'meaning 2'));
    expect(glossMatchOf(exact, vocab[2].meanings, translation)).toBe('exact');
    // Wider words that still hold the course meaning.
    const wide = review(0, ...span(0, 'here meaning 0 stands'));
    expect(spanHasGloss(AYAHS[0].verse, wide.english!, vocab[0].meanings)).toBe(true);
    expect(glossMatchOf(wide, vocab[0].meanings, translation)).toBe('exact');
    // Entry 5's meaning stands in this verse only inside brackets, so any words marked for it are other words.
    const other = review(5, ...span(5, 'other words entirely'));
    expect(usableMapping(other, quran, translation)).toBe(true);
    expect(glossMatchOf(other, vocab[5].meanings, translation)).toBe('divergent');
    expect(glossMatchOf({ ...other, glossMatch: 'synonym' }, vocab[5].meanings, translation)).toBe('synonym');
    expect(glossMatchOf({ ...other, glossMatch: 'divergent' }, vocab[5].meanings, translation)).toBe('divergent');
    // A record cannot claim the course meaning for words that do not hold it.
    expect(glossMatchOf({ ...other, glossMatch: 'exact' }, vocab[5].meanings, translation)).toBe('divergent');
  });

  it('marked as a different wording, it is shown as a note and can never be asked or scored', () => {
    const mappings = new Map<string, MappingReview[]>();
    for (const n of [0, 1, 2, 4, 7, 8]) {
      const m = review(n, ...span(n, `meaning ${n}`));
      mappings.set(m.vocabId, [m]);
    }
    const other = review(5, ...span(5, 'other words entirely'), { glossMatch: 'divergent' });
    const input = { course, translation, mappings, notices: new Map([[ids[5], [other]]]) };
    for (const kind of ['meaning', 'wording', 'arabic'] as const) expect(bilingualCard(input, vocab[5], 's', kind)).toBeNull();
    const note = bilingualCard(input, vocab[5], 's', 'notice')!;
    expect(note).toMatchObject({ format: 'notice', taskType: 'teach', practiceOnly: true, mappingId: other.id, exampleId: 'quran:1:3', segmentIndex: 0 });
    expect(isScoringItem(note)).toBe(false);
    // It is stored as a card that was shown, but it introduces nothing.
    expect(isIntroduction(note)).toBe(false);
    // No note for a word whose links carry the course meaning.
    expect(bilingualCard(input, vocab[1], 's', 'notice')).toBeNull();
    // Its wording is never offered as a choice in another word's card either.
    const wording = bilingualCard(input, vocab[1], 's', 'wording')!;
    expect(wording.options!.map((o) => o.toLowerCase())).not.toContain('other words entirely');
  });
});

describe('the real course against the translation on this machine', () => {
  const path = 'quran/translation/en-saheeh.json';
  it.skipIf(!existsSync(path))('reports how often the course meaning appears in the verse, for Part I', () => {
    const raw = readFileSync(path, 'utf8');
    const real = buildTranslationIndex(JSON.parse(raw) as TranslationFile, 'local');
    const pack = parsePack(JSON.parse(readFileSync('course/pack.json', 'utf8'))).parsed!;
    const index = buildQuranIndex(readFileSync('quran/text/quran-uthmani.txt', 'utf8'), JSON.parse(readFileSync('course/ayah-links.json', 'utf8')) as LinksFile);
    expect(real.byAyah.size).toBe(6236);
    const part1 = new Set(pack.lessons.filter((l) => l.partId === pack.lessons[0].partId).map((l) => l.id));
    const words = pack.vocabulary.filter((v) => part1.has(v.lessonId) && v.status !== 'needs-review');
    const counts = { unique: 0, ambiguous: 0, divergent: 0 };
    let withUnique = 0;
    let withAny = 0;
    for (const v of words) {
      const cs = candidatesFor(v, index, real);
      for (const c of cs) counts[c.kind] += 1;
      if (cs.length > 0) withAny += 1;
      if (cs.some((c) => c.kind === 'unique')) withUnique += 1;
    }
    const total = counts.unique + counts.ambiguous + counts.divergent;
    console.info(`Part I alignment yield: ${words.length} words, ${withAny} with a short ayah, ${total} candidate links; meaning appears once in ${counts.unique}, more than once in ${counts.ambiguous}, not at all in ${counts.divergent}. Words with at least one single-hit candidate: ${withUnique}.`);
    expect(total).toBeGreaterThan(100);
    // Every span lies in plain text of its verse, never in brackets.
    for (const v of words.slice(0, 30)) for (const c of candidatesFor(v, index, real)) for (const s of c.spans) expect(/[[\]]/.test(real.byAyah.get(c.exampleId.slice(6))!.text.slice(s.start, s.end))).toBe(false);
  });
  it('recognises a proposals file and refuses anything else', () => {
    const good = { format: 'qcm-translation-candidates', version: 1, sources: { course: { id: 'c', version: '1', sha256: 'a' }, links: { sha256: 'b' }, translation: { key: 'k', version: '1', sha256: 'c' } }, counts: {}, candidates: [] };
    expect(isCandidatesFile(good)).toBe(true);
    expect(isCandidatesFile({ ...good, format: 'qcm-translation-links' })).toBe(false);
    expect(isCandidatesFile({ ...good, candidates: undefined })).toBe(false);
    expect(isCandidatesFile({ ...good, sources: { translation: {} } })).toBe(false);
    expect(isCandidatesFile(null)).toBe(false);
  });

  // The script loads the app's own code, so what it writes is what the review screen would work out for itself.
  it.skipIf(!existsSync(path))('the alignment script writes exactly the proposals the app makes, for the whole course', () => {
    execFileSync('node', ['scripts/align-translation.mjs'], { stdio: 'pipe' });
    const written: unknown = JSON.parse(readFileSync('work/translation-candidates.json', 'utf8'));
    expect(isCandidatesFile(written)).toBe(true);
    if (!isCandidatesFile(written)) return;
    const raw = readFileSync(path, 'utf8');
    const real = buildTranslationIndex(JSON.parse(raw) as TranslationFile, written.sources.translation.sha256);
    const pack = parsePack(JSON.parse(readFileSync('course/pack.json', 'utf8'))).parsed!;
    const index = buildQuranIndex(readFileSync('quran/text/quran-uthmani.txt', 'utf8'), JSON.parse(readFileSync('course/ayah-links.json', 'utf8')) as LinksFile);
    const mine = pack.vocabulary.filter(isVocabEligible).flatMap((v) => candidatesFor(v, index, real));
    const key = (c: { id: string }) => c.id;
    expect([...written.candidates].sort((a, b) => key(a).localeCompare(key(b)))).toEqual([...mine].sort((a, b) => key(a).localeCompare(key(b))));
    expect(written.counts.candidates).toBe(mine.length);
    // Positions only: the file holds none of the translation's words.
    const text = JSON.stringify(written.candidates);
    expect(/[A-Za-z]{4,}\s[A-Za-z]{4,}\s[A-Za-z]{4,}/.test(text)).toBe(false);
    // And it says it is up to date.
    expect(execFileSync('node', ['scripts/align-translation.mjs', '--check'], { stdio: 'pipe' }).toString()).toContain('up to date');
  });
});
