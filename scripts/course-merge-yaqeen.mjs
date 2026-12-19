#!/usr/bin/env node
// Adds the three Yaqeen Books lists to the built-in course.
//
// Reads what scripts/extract-yaqeen.mjs wrote to private-content/ and changes (in private-content/course/, not tracked):
//   pack.json                   Part IV (common words not already in the course), Part V (common phrases), the
//                               book's transliteration and counts on course words it lists, and the three PDFs as sources
//   repeated-ayahs.json         the 50 ayahs the Qur'an repeats word for word: places only, no Arabic text
//
// Every word's Arabic comes from the Qur'an text or the grammar file (see extract-yaqeen.mjs); the book gives which
// words, their order, meanings, transliteration and counts. A record a person has to look at first is left out.
// The script first takes out anything an earlier run added, so it can be run again after a new extraction.
//
//   node scripts/course-merge-yaqeen.mjs           write both files
//   node scripts/course-merge-yaqeen.mjs --check   fail if either is out of date
//
// Then run `npm run link:ayahs` so the links file covers the new entries.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agrees, sameLetters, shape } from '../src/lib/arabic-forms.mjs';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (p) => join(ROOT, p);
const readJson = (p) => JSON.parse(readFileSync(at(p), 'utf8'));
const check = process.argv.includes('--check');

const VERSION = '2026.11.09-1';
const LIST = { words: 'yaqeen-top-500-words', phrases: 'yaqeen-top-500-phrases', verses: 'yaqeen-top-50-verses' };
const PER_LESSON = 10;
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const RIGHTS = 'Yaqeen Books / Quran Memorization Guide, all rights reserved; the owner’s own copy, for personal study';

const packText = readFileSync(at(COURSE_FILES.pack), 'utf8');
const pack = JSON.parse(packText);
const words = readJson('private-content/yaqeen-words.json');
const phrases = readJson('private-content/yaqeen-phrases.json');
const verses = readJson('private-content/yaqeen-verses.json');

// ---------------------------------------------------------------- take out an earlier run

const ADDED_PARTS = new Set(['part-4', 'part-5']);
const isAdded = (id) => id.startsWith('yq-');
pack.outline = pack.outline.filter((p) => !ADDED_PARTS.has(p.id));
pack.lessons = pack.lessons.filter((l) => !ADDED_PARTS.has(l.partId));
pack.vocabulary = pack.vocabulary.filter((v) => !isAdded(v.id));
pack.sources = pack.sources.filter((s) => !Object.values(LIST).includes(s.id));
for (const v of pack.vocabulary) {
  delete v.transliteration;
  delete v.frequency;
  delete v.lists;
  delete v.forms;
}

// ---------------------------------------------------------------- shared parts

/** Evidence in the pack's shape: the extraction's records, with nothing the schema does not know. */
const evidenceOf = (record) =>
  record.evidence.map((e) => ({
    checkedBy: e.checkedBy,
    checkedAt: e.checkedAt,
    sourceId: e.sourceId,
    pdfPage: e.pdfPage,
    printedPage: null,
    scope: e.scope,
    method: e.method,
    outcome: e.outcome,
    ...(e.note ? { note: String(e.note) } : {}),
  }));

const frequencyOf = (sourceId, record, countedBy) => ({
  sourceId,
  book: record.bookCount ?? null,
  counted: record.countedCount ?? null,
  countedBy,
});

const splitMeanings = (list) => [...new Set(list.flatMap((m) => m.split(/\s*;\s*/)).map((m) => m.replace(/\s+/g, ' ').trim()).filter(Boolean))];

const sameWord = (a, b) => agrees(shape(a), shape(b));
/** Every spelling a course entry lists: the whole, and each alternative between its separators. */
const courseSpellings = (v) => {
  const parts = [v.arabic, ...v.arabic.split(/[/۞←(){}]|\.\.\./)].map((x) => x.trim()).filter(Boolean);
  // A word the course lists with the article ("the Hereafter") is the same word without it.
  // The doubling the article puts on a following "sun" letter goes with it.
  const bare = (x) => x.replace(/^[اٱ]ل[\u064b-\u0652\u06e1]*/, '').replace(/^(\S)([\u064b-\u0650\u0652]*)\u0651/, '$1$2');
  return [...parts, ...parts.filter((x) => /^[اٱ]ل/.test(x) && !/\s/.test(x)).map(bare)];
};

/** Verb forms found as written in the Qur'an; any other is left out. */
function formsOf(item) {
  if (!item.forms) return undefined;
  const out = {};
  for (const [name, f] of Object.entries(item.forms)) if (f.arabic && f.inQuran) out[name] = { arabic: f.arabic, place: f.inQuran === 'lemma' ? null : f.inQuran };
  return Object.keys(out).length ? out : undefined;
}

// ---------------------------------------------------------------- words already in the course

const course = new Map(pack.vocabulary.map((v) => [v.id, v]));
let annotated = 0;
function annotate(v, item) {
  v.lists = [...(v.lists ?? []), LIST.words];
  if (item.transliteration) v.transliteration = item.transliteration;
  v.frequency = frequencyOf(LIST.words, item, item.countedBy ?? null);
  // A verb's forms, where the course entry is that verb (not one of its forms the course lists on its own).
  const forms = item.section === 'verbs' ? formsOf(item) : undefined;
  if (forms && Object.values(forms).some((f) => sameWord(f.arabic, v.arabic.split(/[/(]/)[0].trim()))) v.forms = forms;
  annotated += 1;
}
for (const item of words.items) {
  for (const id of item.course) {
    const v = course.get(id);
    if (!v || v.lists?.includes(LIST.words)) continue;
    annotate(v, item);
  }
}

// ---------------------------------------------------------------- Part IV: common words

const newWords = [];
const leftOut = [];
for (const item of words.items) {
  if (item.course.length || item.status !== 'source-provided' || !item.arabic || !item.meanings.length) continue;
  // The same word listed twice in the book ("they", "them") is one entry with both meanings.
  const twin = newWords.find((w) => sameWord(w.arabic, item.arabic) && w.section === item.section);
  if (twin) {
    twin.meanings = splitMeanings([...twin.meanings, ...item.meanings]);
    twin.alsoNumbers.push(item.number);
    continue;
  }
  // Never a second entry with the letters of a course word, or of any spelling a course entry lists. With the same
  // vowels it is the course's word; with other vowels ("another" beside "last") a written answer could not tell
  // the two apart, so it is left for a person (work/yaqeen/merge-report.md).
  const clash = pack.vocabulary.find((v) => courseSpellings(v).some((alt) => sameLetters(alt, item.arabic)));
  if (clash) {
    if (!courseSpellings(clash).some((alt) => sameWord(alt, item.arabic))) leftOut.push(`${item.id} (PDF p${item.pdfPage}) ${item.transliteration}: same letters as ${clash.id}, other vowels`);
    // The course's own word, written there with the article or as one of its spellings: it gets the list's data.
    else if (!clash.lists?.includes(LIST.words)) annotate(clash, item);
    continue;
  }
  newWords.push({ ...item, meanings: splitMeanings(item.meanings), alsoNumbers: [] });
}

const lessons = [];
const outlinePart = (id, order, title, range, ids) => ({
  id,
  order,
  title,
  range,
  slots: ids.map((lessonId) => ({ slotId: lessonId, kind: 'lesson', lessonId, status: 'in-pack' })),
});

function addLessons(partId, idPrefix, title, items, makeEntry, prerequisitesOf) {
  const ids = [];
  for (let i = 0; i < items.length; i += PER_LESSON) {
    const chunk = items.slice(i, i + PER_LESSON);
    const n = ids.length + 1;
    const lessonId = `${idPrefix}${String(n).padStart(2, '0')}`;
    const vocab = chunk.map((item, k) => makeEntry(item, lessonId, k + 1));
    pack.vocabulary.push(...vocab);
    lessons.push({
      id: lessonId,
      partId,
      order: pack.lessons.length + lessons.length,
      title: `${title} ${n}`,
      prerequisiteIds: prerequisitesOf(chunk, ids),
      vocabularyIds: vocab.map((v) => v.id),
      sourceRef: { sourceId: vocab[0].sourceRef.sourceId, pdfPages: [...new Set(chunk.map((c) => c.pdfPage))].sort((a, b) => a - b), printedPages: [] },
    });
    ids.push(lessonId);
  }
  return ids;
}

const wordEntry = (item, lessonId, order) => ({
  id: item.id,
  lessonId,
  order,
  arabic: item.arabic,
  meanings: item.meanings,
  category: item.section === 'verbs' ? 'Common verbs' : 'Common nouns and particles',
  ...(item.section === 'verbs' && item.lemma?.verbForm ? { morphology: { measure: `Measure ${ROMAN[item.lemma.verbForm] ?? item.lemma.verbForm}` } } : {}),
  exampleIds: [],
  sourceRef: { sourceId: LIST.words, pdfPage: item.pdfPage, printedPage: null, label: `#${[item.number, ...item.alsoNumbers].join(', #')}` },
  inheritedVerified: false,
  status: 'source-provided',
  evidence: evidenceOf(item),
  lists: [LIST.words],
  // Linked only to words of the Qur'an no course entry has, or, for more than one word, laid over them: see
  // scripts/link-ayahs.mjs.
  linkAs: /\s/.test(item.arabic.trim()) ? 'over' : 'after',
  ...(item.transliteration ? { transliteration: item.transliteration } : {}),
  frequency: frequencyOf(LIST.words, item, item.countedBy ?? null),
  ...(formsOf(item) ? { forms: formsOf(item) } : {}),
});

// Part IV is open from the start, beside the course: its first lesson needs nothing, each later one the one before.
const chain = (_chunk, ids) => (ids.length ? [ids[ids.length - 1]] : []);
const nouns = newWords.filter((w) => w.section === 'nouns');
const verbs = newWords.filter((w) => w.section === 'verbs');
const part4Ids = addLessons('part-4', 'part-4-l', 'Common words', nouns, wordEntry, chain);
const lastNounLesson = part4Ids[part4Ids.length - 1];
part4Ids.push(...addLessons('part-4', 'part-4-v', 'Common verbs', verbs, wordEntry, (chunk, ids) => (ids.length ? [ids[ids.length - 1]] : lastNounLesson ? [lastNounLesson] : [])));

// ---------------------------------------------------------------- Part V: common phrases

const links = readJson(COURSE_FILES.links);
const ayahIndex = new Map();
readFileSync(at('quran/text/quran-uthmani.txt'), 'utf8')
  .split('\n')
  .filter((l) => l && !l.startsWith('#'))
  .forEach((l, i) => ayahIndex.set(l.split('|').slice(0, 2).join(':'), i));
const lessonOf = new Map(pack.vocabulary.map((v) => [v.id, v.lessonId]));
const lessonOrder = new Map(pack.lessons.map((l, i) => [l.id, i]));

/** The course lesson that teaches the last of a phrase's words, by the links at the place the book cites. */
function lastLessonFor(place) {
  const i = ayahIndex.get(place.ref);
  if (i === undefined) return null;
  const [, list] = links.ayahs[i];
  let best = null;
  for (const [token, vocabIndex, kind] of list) {
    if (token < place.at || token >= place.at + place.length || kind === 3) continue;
    const lesson = lessonOf.get(links.vocab[vocabIndex]);
    if (lesson && lessonOrder.has(lesson) && (best === null || lessonOrder.get(lesson) > lessonOrder.get(best))) best = lesson;
  }
  return best;
}

const newPhrases = [];
for (const item of phrases.items) {
  if (item.status !== 'source-provided' || !item.arabic || !item.meaning) continue;
  if (newPhrases.some((p) => sameWord(p.arabic, item.arabic))) continue;
  if (pack.vocabulary.some((v) => sameWord(v.arabic, item.arabic))) continue;
  const needs = lastLessonFor(item.place);
  newPhrases.push({ ...item, needs, level: needs === null ? -1 : lessonOrder.get(needs) });
}
// A phrase comes after the course lesson that teaches its last word; among those, the most frequent first.
newPhrases.sort((a, b) => a.level - b.level || a.rank - b.rank);

const phraseEntry = (item, lessonId, order) => ({
  id: item.id,
  lessonId,
  order,
  arabic: item.arabic,
  meanings: [item.meaning.replace(/\s+/g, ' ').trim()],
  category: 'Common phrases',
  exampleIds: [],
  sourceRef: { sourceId: LIST.phrases, pdfPage: item.pdfPage, printedPage: null, label: `#${item.rank}` },
  inheritedVerified: false,
  status: 'source-provided',
  evidence: evidenceOf(item),
  lists: [LIST.phrases],
  // Linked over the words' own links, never in place of them: see scripts/link-ayahs.mjs.
  linkAs: 'over',
  ...(item.transliteration ? { transliteration: item.transliteration } : {}),
  frequency: frequencyOf(LIST.phrases, item, 'whole-words'),
});

// A phrase lesson opens when the course lessons its words come from are open; it does not wait for other phrase lessons.
const part5Ids = addLessons('part-5', 'part-5-l', 'Common phrases', newPhrases, phraseEntry, (chunk) => {
  const needs = chunk.map((c) => c.needs).filter(Boolean);
  const last = needs.sort((a, b) => lessonOrder.get(b) - lessonOrder.get(a))[0];
  return last ? [last] : [];
});

pack.lessons.push(...lessons);
pack.outline.push(outlinePart('part-4', 3, 'Part IV', 'Common words (Yaqeen Books, Top 500 Words)', part4Ids));
pack.outline.push(outlinePart('part-5', 4, 'Part V', 'Common phrases (Yaqeen Books, Top 500 Phrases)', part5Ids));

// ---------------------------------------------------------------- sources

const source = (book, title, role) => ({
  id: book.source.sourceId,
  title,
  fileName: null,
  sha256: book.source.sha256,
  bytes: book.source.bytes,
  pages: book.source.pages,
  printedPageOffset: null,
  role,
  rightsNote: RIGHTS,
});
// The file names as they are kept in private-materials/ (scripts/private-files.mjs looks them up by name and checksum).
const FILES = { [LIST.words]: 'yaqeen-top-500-words-2024.pdf', [LIST.phrases]: 'yaqeen-top-500-phrases.pdf', [LIST.verses]: 'yaqeen-top-50-verses.pdf' };
const fileOf = (sha) => FILES[[words, phrases, verses].find((b) => b.source.sha256 === sha).source.sourceId];
pack.sources.push(
  { ...source(words, 'Top 500 Words (2024)', 'Word list: source of Part IV and of the transliteration and counts on course words it lists'), fileName: fileOf(words.source.sha256) },
  { ...source(phrases, 'Top 500 Phrases in the Quran', 'Phrase list: source of Part V'), fileName: fileOf(phrases.source.sha256) },
  { ...source(verses, 'Top 50 Verses', 'List of ayahs the Qur’an repeats word for word: course/repeated-ayahs.json'), fileName: fileOf(verses.source.sha256) },
);

pack.version = VERSION;
pack.title = 'How to understand 85% of the Qur’an — Parts I–III, with common words and phrases';

// ---------------------------------------------------------------- the repeated ayahs

const repeated = {
  format: 'qcm-repeated-ayahs',
  version: 1,
  note: 'Made by scripts/course-merge-yaqeen.mjs from the Top 50 Verses list. Places only: the text is read from quran/text. Do not edit by hand.',
  source: { id: verses.source.sourceId, sha256: verses.source.sha256 },
  quran: verses.quran,
  items: verses.items.map((v) => ({
    rank: v.rank,
    refs: v.refs,
    inside: v.inside.map((x) => ({ ref: x.ref, at: x.at, length: x.length })),
    bookCount: v.bookCount,
    ...(v.transliteration ? { transliteration: v.transliteration } : {}),
  })),
};

// ---------------------------------------------------------------- write

const packOut = packText.startsWith('{\n') ? `${JSON.stringify(pack, null, 2)}\n` : JSON.stringify(pack);
const repeatedOut = `${JSON.stringify(repeated)}\n`;
if (check) {
  const stale = [];
  if (packOut !== packText) stale.push(COURSE_FILES.pack);
  if (readFileSync(at(COURSE_FILES.repeated), 'utf8') !== repeatedOut) stale.push(COURSE_FILES.repeated);
  if (stale.length) {
    console.error(`Out of date: ${stale.join(', ')}. Run: node scripts/course-merge-yaqeen.mjs && npm run link:ayahs`);
    process.exit(1);
  }
  console.log('Up to date.');
} else {
  writeFileSync(at(COURSE_FILES.pack), packOut);
  writeFileSync(at(COURSE_FILES.repeated), repeatedOut);
  writeFileSync(at('work/yaqeen/merge-report.md'), ['# Left out of Part IV for a person to decide', '', ...leftOut.map((l) => `- ${l}`), ''].join('\n'));
  console.log(
    [
      `Course ${pack.version}: ${pack.lessons.length} lessons, ${pack.vocabulary.length} entries.`,
      `Course words given the book's transliteration and counts: ${annotated}.`,
      `Part IV: ${nouns.length} words and ${verbs.length} verbs in ${part4Ids.length} lessons; left out for a person: ${leftOut.length}.`,
      `Part V: ${newPhrases.length} phrases in ${part5Ids.length} lessons (${newPhrases.filter((p) => p.needs === null).length} need no course lesson).`,
      `Repeated ayahs: ${repeated.items.length}.`,
    ].join('\n'),
  );
}
