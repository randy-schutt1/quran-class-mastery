#!/usr/bin/env node
// Reads the three Yaqeen Books lists (private-materials/yaqeen-*.pdf) and ties
// every item to the Qur'an text in quran/.
//
// The PDFs are Canva exports: their Arabic is stored as letters in visual
// order, often twice over, and cannot be shown as text. What the text layer
// holds reliably is the number, the transliteration, the meaning, the count
// the book gives and, on most pages, an ayah reference. So the Arabic of every
// item is taken from Tanzil's text, found by comparing letters only (through
// src/lib/arabic-forms.mjs), and the PDF's letters are used for nothing else.
// Nothing found here corrects the book; a difference is recorded as evidence.
//
//   node scripts/extract-yaqeen.mjs verses|words|phrases|all
//
// Reads, and never changes: private-materials/yaqeen-*.pdf, quran/text, quran/morphology, private-content/course/pack.json.
// Writes (all ignored by Git):
//   work/yaqeen/pages/<book>/<n>.txt         the text layer of each page, saved as it is read
//   private-content/yaqeen-<book>.json       one record per item
//   work/yaqeen/<book>-report.md             counts and the items that need a person
//
// Pages are read one at a time and kept, so a stopped run picks up where it left off.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agrees, baseLetters, letterDistance, sameLetters, shape } from '../src/lib/arabic-forms.mjs';
import { COURSE_FILES } from './course-files.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => join(ROOT, ...p);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
// The day the lists were read, fixed so that a second run writes the same files.
const now = process.env.YAQEEN_CHECKED_AT ?? '2026-11-09';

export const BOOKS = {
  verses: { file: 'private-materials/yaqeen-top-50-verses.pdf', id: 'yaqeen-top-50-verses', title: 'Top 50 Verses' },
  words: { file: 'private-materials/yaqeen-top-500-words-2024.pdf', id: 'yaqeen-top-500-words', title: 'Top 500 Words (2024)' },
  phrases: { file: 'private-materials/yaqeen-top-500-phrases.pdf', id: 'yaqeen-top-500-phrases', title: 'Top 500 Phrases in the Quran' },
};

// ---------------------------------------------------------------- the PDF, one page at a time

function pageCount(file) {
  const info = execFileSync('pdfinfo', [at(file)], { encoding: 'utf8' });
  return Number(/Pages:\s+(\d+)/.exec(info)[1]);
}

/** The text layer of one page, read once and kept. */
export function pageText(book, n) {
  const dir = at('work/yaqeen/pages', book);
  const path = join(dir, `${n}.txt`);
  if (existsSync(path)) return readFileSync(path, 'utf8');
  mkdirSync(dir, { recursive: true });
  const text = execFileSync('pdftotext', ['-raw', '-f', String(n), '-l', String(n), at(BOOKS[book].file), '-'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
  return text;
}

const RUN = /‫([^‬]*)‬/g;
const ARABIC = /[؀-ۿ࣓-ࣿ]/;

// Letters, and the Arabic comma, which stands on its own between words like a letter.
const LETTER = /[\u060c\u0621-\u064a\u0671-\u06d3\u06fa-\u06ff]/;

/** One run of the PDF's Arabic: each letter's marks are stored in front of it. */
function runText(run) {
  const out = [];
  let pending = '';
  for (const ch of run) {
    if (LETTER.test(ch)) {
      out.push(ch + pending);
      pending = '';
    } else pending += ch;
  }
  // The lam-alef ligature is stored in the order it is drawn: alef, then lam with the lam's vowel. The article is
  // also alef then lam, but its alef is a wasla or its lam has a sukun or no mark; a lam before alef never has a sukun.
  for (let i = 0; i + 1 < out.length; i += 1) {
    if (/^[اأإآ]$/.test(out[i]) && /^ل[^\u0652\u06e1]+$/.test(out[i + 1])) {
      [out[i], out[i + 1]] = [out[i + 1], out[i]];
      i += 1;
    }
  }
  return out.join('') + pending;
}

/**
 * A line of the PDF's Arabic in reading order, marks included. Used only to find the same words in the
 * Qur'an text or the grammar file; never shown, never stored as the item's Arabic unless a form there agrees.
 */
export function lineText(line) {
  const pieces = line.split(/(\u202b[^\u202c]*\u202c)/).filter((p) => p !== '');
  return pieces
    .reverse()
    .map((p) => (p.startsWith('\u202b') ? runText(p.slice(1, -1)) : p.replace(/[\u202a-\u202e]/g, '')))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The letters of one line of the PDF's Arabic, in reading order: its runs are stored right to left. */
export function lineLetters(line) {
  const runs = [...line.matchAll(RUN)].map((m) => m[1]);
  return baseLetters(runs.reverse().join(''));
}

// ---------------------------------------------------------------- the Qur'an text

const quranText = readFileSync(at('quran/text/quran-uthmani.txt'), 'utf8');
export const AYAHS = [];
for (const line of quranText.split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [s, a, text] = line.split('|');
  AYAHS.push({ surah: Number(s), ayah: Number(a), text, tokens: text.split(' ') });
}
const BASMALA = AYAHS[0].tokens.map((t) => baseLetters(t));
for (const y of AYAHS) {
  // Tanzil prints the basmala in front of the first ayah of every surah but 1 and 9.
  const opens = y.ayah === 1 && y.surah !== 1 && y.surah !== 9 && BASMALA.every((b, i) => baseLetters(y.tokens[i] ?? '') === b);
  y.skip = opens ? BASMALA.length : 0;
  y.tokenLetters = y.tokens.map((t) => baseLetters(t));
  y.letters = y.tokenLetters.slice(y.skip).join('');
}
export const ayahAt = new Map(AYAHS.map((y) => [`${y.surah}:${y.ayah}`, y]));
const quranSha = sha(quranText);

/**
 * The run of tokens in an ayah whose letters are `target`, or the nearest one.
 * Returns { at, length, distance } in token positions of the ayah (basmala included, as the links file counts them).
 */
export function findSpan(y, target, maxDistance) {
  let best = null;
  for (let i = y.skip; i < y.tokens.length; i += 1) {
    if (!y.tokenLetters[i]) continue; // a pause mark is not a word
    let joined = '';
    for (let j = i; j < y.tokens.length && joined.length < target.length + maxDistance + 1; j += 1) {
      if (!y.tokenLetters[j]) continue;
      joined += y.tokenLetters[j];
      const distance = joined === target ? 0 : Math.abs(joined.length - target.length) > maxDistance ? Infinity : letterDistance(joined, target);
      if (distance <= maxDistance && (!best || distance < best.distance || (distance === best.distance && j - i + 1 < best.length))) {
        best = { at: i, length: j - i + 1, distance };
      }
      if (distance === 0) return best;
    }
  }
  return best;
}

/** Every place the letters occur in the Qur'an as a whole run of words. */
export function occurrences(target) {
  const out = [];
  for (const y of AYAHS) {
    if (!y.letters.includes(target)) continue;
    const span = findSpan(y, target, 0);
    if (span) out.push({ ref: `${y.surah}:${y.ayah}`, at: span.at, length: span.length, whole: y.letters === target });
  }
  return out;
}

/** Whole ayahs whose letters are within `max` of the target, other than those already found. */
function nearAyahs(target, max, except) {
  const out = [];
  for (const y of AYAHS) {
    const ref = `${y.surah}:${y.ayah}`;
    if (except.has(ref) || Math.abs(y.letters.length - target.length) > max) continue;
    const distance = letterDistance(y.letters, target);
    if (distance > 0 && distance <= max) out.push({ ref, distance });
  }
  return out;
}

// ---------------------------------------------------------------- shared record parts

function sourceInfo(book) {
  const buf = readFileSync(at(BOOKS[book].file));
  return { sourceId: BOOKS[book].id, sha256: sha(buf), bytes: buf.length, pages: pageCount(BOOKS[book].file) };
}

const evidence = (sourceId, pdfPage, scope, method, outcome, note) => ({
  checkedBy: 'agent-automated',
  checkedAt: now,
  sourceId,
  pdfPage,
  scope,
  method,
  outcome,
  ...(note ? { note } : {}),
});

function writeJson(path, value) {
  mkdirSync(dirname(at(path)), { recursive: true });
  writeFileSync(at(`${path}.tmp`), `${JSON.stringify(value, null, 2)}\n`);
  renameSync(at(`${path}.tmp`), at(path));
}

/** @template T @param {T[]} xs @returns {T[][]} */
function permutations(xs) {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

const clean = (s) => s.replace(/\s+/g, ' ').trim();
const latin = (line) => !ARABIC.test(line) && /[A-Za-z]/.test(line);
// ---------------------------------------------------------------- Top 50 Verses

function verses() {
  const source = sourceInfo('verses');
  const items = [];
  for (let n = 1; n <= source.pages; n += 1) {
    const lines = pageText('verses', n).split('\n').map((l) => l.trim()).filter(Boolean);
    const number = Number(/NO #(\d+)/.exec(lines.join(' '))?.[1]);
    const bookCount = Number(/Mentioned (\d+) times?/.exec(lines.join(' '))?.[1]);
    // A verse broken over lines can come out of the text layer with its lines in another order, and a line
    // repeated. Every order of the distinct lines is tried; the first that is a run of words in the text wins.
    const arabicLines = [...new Set(lines.filter((l) => ARABIC.test(l)).map(lineLetters))];
    const orders = permutations(arabicLines).map((p) => p.join(''));
    const target = orders.find((t) => occurrences(t).some((o) => o.whole)) ?? orders.find((t) => occurrences(t).length) ?? orders[0];
    const tIdx = lines.findIndex((l) => /^Transliteration/.test(l));
    const after = lines.slice(tIdx + 1).filter(latin);
    const transliteration = clean(after[0] ?? '');
    const meaning = clean(after.slice(1).join(' '));

    const found = occurrences(target);
    const whole = found.filter((o) => o.whole);
    const record = {
      id: `yq-v-${String(number).padStart(2, '0')}`,
      rank: number,
      pdfPage: n,
      transliteration,
      meaning,
      bookCount,
      refs: whole.map((o) => o.ref),
      // The same words inside a longer ayah, and ayahs one or two letters away: how a count can differ from the book's.
      inside: found.filter((o) => !o.whole).map((o) => ({ ref: o.ref, at: o.at, length: o.length })),
      near: nearAyahs(target, 2, new Set(found.map((o) => o.ref))),
      countedCount: whole.length,
      status: 'source-provided',
      evidence: [],
    };
    if (whole.length) {
      record.evidence.push(evidence(source.sourceId, n, 'ayah-text', 'letters-against-tanzil', 'match', `${whole.length} whole ayahs`));
    } else {
      // The nearest ayah, for a person to look at.
      let near = null;
      for (const y of AYAHS) {
        if (Math.abs(y.letters.length - target.length) > 6) continue;
        const d = letterDistance(y.letters, target);
        if (!near || d < near.d) near = { ref: `${y.surah}:${y.ayah}`, d };
      }
      record.status = 'needs-review';
      record.nearest = near;
      record.evidence.push(evidence(source.sourceId, n, 'ayah-text', 'letters-against-tanzil', 'not-found', near ? `nearest ${near.ref}, ${near.d} letters apart` : 'nothing near'));
    }
    if (record.countedCount !== bookCount) {
      const why = [record.inside.length ? `${record.inside.length} more inside longer ayahs` : '', record.near.length ? `${record.near.length} ayahs a letter or two away` : ''].filter(Boolean).join('; ');
      record.evidence.push(evidence(source.sourceId, n, 'count', 'count-in-tanzil', 'discrepancy', `book ${bookCount}, whole ayahs in Tanzil ${record.countedCount}${why ? `; ${why}` : ''}`));
    }
    items.push(record);
    writeJson('work/yaqeen/verses.json', { source, items });
  }
  const out = { format: 'qcm-yaqeen-list', version: 1, kind: 'verses', source, quran: { sha256: quranSha }, generatedAt: now, items };
  writeJson('private-content/yaqeen-verses.json', out);

  const review = items.filter((i) => i.status !== 'source-provided' || i.countedCount !== i.bookCount || !i.refs.length);
  const report = [
    `# Top 50 Verses: extraction report`,
    '',
    `- Items: ${items.length}`,
    `- Found as whole ayahs in Tanzil: ${items.filter((i) => i.refs.length).length}`,

    `- Not found: ${items.filter((i) => i.status === 'needs-review').length}`,
    `- Count differs from the book: ${items.filter((i) => i.countedCount !== i.bookCount).length}`,
    '',
    '## To look at',
    '',
    ...review.map((i) => `- #${i.rank} (PDF p${i.pdfPage}): book ${i.bookCount}, whole ayahs ${i.countedCount}; ${i.refs.length ? `whole: ${i.refs.join(', ')}` : `not found; nearest ${i.nearest?.ref ?? '-'} (${i.nearest?.d ?? '-'} letters)`}${i.inside?.length ? `; inside: ${i.inside.map((p) => p.ref).join(', ')}` : ''}${i.near?.length ? `; near: ${i.near.map((p) => `${p.ref} (${p.distance})`).join(', ')}` : ''}`),
    '',
  ].join('\n');
  writeFileSync(at('work/yaqeen/verses-report.md'), report);
  console.log(report.split('\n').slice(0, 9).join('\n'));
}


// ---------------------------------------------------------------- the grammar file and the course

let grammar = null;
/** Every word of the grammar file by its dictionary form: the verses it is in, its role and root. */
function loadGrammar() {
  if (grammar) return grammar;
  const byLemma = new Map(); // lemma letters -> Map(lemma text -> { tag, root, refs:Set, forms:Map(letters -> {text, ref, feats}) })
  const byStem = new Map(); // stem letters -> Set(lemma text)
  const words = new Map();
  for (const line of readFileSync(at('quran/morphology/quran-morphology.txt'), 'utf8').split('\n')) {
    if (!line) continue;
    const [ref, form, tag, featText] = line.split('\t');
    const [s, a, w] = ref.split(':');
    const key = `${s}:${a}:${w}`;
    if (!words.has(key)) words.set(key, []);
    words.get(key).push({ form, tag, feats: featText.split('|') });
  }
  for (const [key, segs] of words) {
    const ref = key.split(':').slice(0, 2).join(':');
    // Pronouns have no dictionary form in the grammar file, attached or not; their written form stands for one.
    for (const g of segs) if (g.feats.includes('PRON') && !g.feats.some((f) => f.startsWith('LEM:'))) addForm(byLemma, byStem, g.form.replace(/^ٱ/, 'ا'), g, ref);
    const stem = segs.find((g) => !g.feats.includes('PREF') && !g.feats.includes('SUFF'));
    if (!stem) continue;
    const lem = stem.feats.find((f) => f.startsWith('LEM:'))?.slice(4);
    if (!lem) continue;
    // The word as written without what is attached in front (the article, a conjunction, a preposition):
    // demonstratives and some particles are only whole with what the grammar file splits off after them.
    const core = segs.filter((g) => !g.feats.includes('PREF'));
    addForm(byLemma, byStem, lem, stem, ref);
    if (core.length > 1) addForm(byLemma, byStem, lem, { ...stem, form: core.map((g) => g.form).join('') }, ref);
  }
  grammar = { byLemma, byStem };
  return grammar;
}

function addForm(byLemma, byStem, lem, stem, ref) {
  const ll = baseLetters(lem);
  if (!byLemma.has(ll)) byLemma.set(ll, new Map());
  const m = byLemma.get(ll);
  if (!m.has(lem)) m.set(lem, { tag: stem.tag, root: stem.feats.find((f) => f.startsWith('ROOT:'))?.slice(5) ?? null, refs: new Set(), forms: new Map() });
  const entry = m.get(lem);
  entry.refs.add(ref);
  const sl = baseLetters(stem.form);
  if (!entry.forms.has(sl)) entry.forms.set(sl, { text: stem.form, ref, refs: new Set(), feats: stem.feats.filter((f) => !/^(LEM|ROOT):/.test(f)) });
  entry.forms.get(sl).refs.add(ref);
  if (!byStem.has(sl)) byStem.set(sl, new Set());
  byStem.get(sl).add(lem);
}

/** Dictionary forms in the grammar file that this written word could be: by its letters as a dictionary form, or as a form found in the text. */
function lemmasFor(text) {
  const g = loadGrammar();
  const bare = baseLetters(text);
  const noArticle = bare.startsWith('ال') && bare.length > 3 ? bare.slice(2) : null;
  const out = new Map();
  for (const key of [bare, noArticle].filter(Boolean)) {
    for (const [lem, e] of g.byLemma.get(key) ?? []) out.set(lem, { ...e, by: 'lemma' });
    for (const lem of g.byStem.get(key) ?? []) if (!out.has(lem)) out.set(lem, { ...g.byLemma.get(baseLetters(lem)).get(lem), by: 'form' });
  }
  return out;
}

/** A written form of the Qur'an (the dictionary form or a form in the text) that agrees with `text`, marks included. */
/** Vowels agree; the last letter's vowel may differ (a case ending), except on a word of one or two letters, where it is the word. */
const agreesWord = (a, b) => agrees(a, b, a.length > 2);

function quranForm(text, lemmas, preferLemma = false) {
  const want = shape(text);
  // A word is listed by its dictionary form (for a verb, the past tense of "he"): that before a form from one ayah.
  void preferLemma;
  for (const lem of lemmas.keys()) if (agrees(shape(lem), want)) return { text: lem, kind: 'lemma' };
  // A form as written in the text first, since it can be shown with the place it comes from; one whose last vowel
  // agrees too before one that differs only there.
  for (const strict of [true, false]) {
    const ok = (sh) => (strict ? agrees(sh, want) : agreesWord(sh, want));
    for (const e of lemmas.values()) for (const f of e.forms.values()) if (ok(shape(f.text))) return { text: f.text, kind: 'form', ref: f.ref };
    for (const lem of lemmas.keys()) if (ok(shape(lem))) return { text: lem, kind: 'lemma' };
  }
  return null;
}

let course = null;
function loadCourse() {
  if (course) return course;
  const pack = JSON.parse(readFileSync(at(COURSE_FILES.pack), 'utf8'));
  course = pack.vocabulary.map((v) => ({
    id: v.id,
    lessonId: v.lessonId,
    arabic: v.arabic,
    meanings: v.meanings,
    status: v.status,
    // The ways an entry is written: whole, and each alternative the course lists.
    alternatives: [v.arabic, ...v.arabic.split(/[\/۞←(){}،,]|\.\.\./)].map((x) => x.trim()).filter(Boolean),
  }));
  return course;
}

const STOP = new Set(['the', 'and', 'one', 'who', 'which', 'that', 'to', 'of', 'a', 'an', 'be', 'is', 'it', 'or']);
const words_ = (s) => new Set(s.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)));
/** Do two meanings share a word? Only to choose between course entries spelled alike; never to grade. */
const meaningOverlap = (a, b) => {
  const wa = words_(a.join(' '));
  for (const w of words_(b.join(' '))) if (wa.has(w)) return true;
  return false;
};

/**
 * Course entries that are this word. The same letters are not enough: words spelled alike with other vowels
 * are different words. An entry counts when its vowels agree, or when its letters are the same and it shares
 * a meaning with the book. Entries with the same letters only are returned as `alike`, for the report.
 */
function courseMatches(arabic, meaning) {
  const want = shape(arabic);
  const same = loadCourse().filter((v) => v.alternatives.some((alt) => sameLetters(alt, arabic)));
  const by = { vowels: [], meaning: [], alike: [] };
  // A word of one or two letters is often two words written alike (a pronoun ending and a preposition): it needs a meaning in common too.
  const short = want.length <= 2;
  for (const v of same) {
    if (v.alternatives.some((alt) => agreesWord(shape(alt), want)) && (!short || meaningOverlap(v.meanings, meaning))) by.vowels.push(v);
    else if (meaningOverlap(v.meanings, meaning)) by.meaning.push(v);
    else by.alike.push(v);
  }
  return by;
}

// ---------------------------------------------------------------- Top 500 Words

// The Latin letters a transliteration may start with, for the first letter of a word. Letters that are read as a
// vowel or a glottal stop at the start of a word (alef, hamza, ayn, waw, ya) are not checked.
const INITIAL = {
  ب: ['b'], ت: ['t'], ث: ['th', 's'], ج: ['j', 'g'], ح: ['h'], خ: ['kh', 'k'], د: ['d'], ذ: ['dh', 'th', 'z', 'd'], ر: ['r'], ز: ['z'],
  س: ['s'], ش: ['sh'], ص: ['s'], ض: ['d', 'dh', 'z'], ط: ['t'], ظ: ['z', 'dh', 'th'], غ: ['gh', 'g'], ف: ['f'], ق: ['q', 'k'], ك: ['k'],
  ل: ['l'], م: ['m'], ن: ['n'], ه: ['h'],
};

/** Does the transliteration the book prints start the way the Arabic does? A cross-check only; it decides nothing alone. */
export function initialAgrees(arabic, transliteration) {
  const first = baseLetters(arabic.split(' ')[0])[0];
  const want = INITIAL[first];
  if (!want) return true;
  return transliteration
    .toLowerCase()
    .split(/[,/]/)
    .map((t) => t.trim().replace(/^[`'’‘ʿ]+/, ''))
    .some((t) => want.some((w) => t.startsWith(w)));
}

/** Words written twice in a row, once per half of the page's mirror image, kept once: "A A B B" and "A B A B" both give "A B". */
function collapse(text) {
  const parts = clean(text).split(' ').filter(Boolean);
  const h = parts.length / 2;
  if (Number.isInteger(h) && parts.slice(0, h).join(' ') === parts.slice(h).join(' ')) return parts.slice(0, h).join(' ');
  const out = [];
  for (let i = 0; i < parts.length; ) {
    let taken = false;
    for (let len = Math.floor((parts.length - i) / 2); len >= 1; len -= 1) {
      if (parts.slice(i, i + len).join(' ') === parts.slice(i + len, i + 2 * len).join(' ')) {
        out.push(...parts.slice(i, i + len));
        i += 2 * len;
        taken = true;
        break;
      }
    }
    if (!taken) out.push(parts[i++]);
  }
  return out.join(' ');
}

/** A line printed twice side by side ("To do To do"); null for a line printed once. */
function doubled(line) {
  const t = clean(line);
  const half = (t.length - 1) / 2;
  return Number.isInteger(half) && t[half] === ' ' && t.slice(0, half) === t.slice(half + 1) ? t.slice(0, half) : null;
}

const LABEL = /^(Verse Example|No No|No$|Meaning|appears in|V E R S E|English|\d+(\s+\d+)?$|\(Almost|Chapter|Single)/i;

/** The ways the headword can be read from its Arabic lines: each line, and the lines joined in either order. */
function headwordCandidates(arabicLines) {
  const texts = arabicLines.map((l) => lineText(l.replace(/No No|English|#\d+/g, ' ')));
  const out = new Set();
  for (const t of texts) out.add(collapse(t));
  if (texts.length > 1) {
    out.add(collapse(texts.join(' ')));
    out.add(collapse([...texts].reverse().join(' ')));
  }
  // A page that lists variants ("a، b، c") or a verb with its preposition: each part is a reading too.
  for (const t of [...out]) {
    for (const part of t.split(/[،,\-]/)) if (part.trim() !== t) out.add(collapse(part));
  }
  return [...out].filter((t) => baseLetters(t)).sort((a, b) => baseLetters(b).length - baseLetters(a).length);
}

/**
 * The headword and the verb's forms line, read from where the letters stand on the page: the headword beside the
 * "Meaning" (or, for a verb, "English") label, the forms on the row with the Arabic commas.
 */
function boxReadings(n, isVerb) {
  const boxes = pageBoxes('words', n);
  const mid = (b) => (b.y + b.y2) / 2;
  const label = boxes.find((b) => b.t === (isVerb ? 'English' : 'Meaning')) ?? boxes.find((b) => b.t === 'Meaning' || b.t === 'English');
  if (!label) return { headword: null, forms: null };
  const arabic = boxes.filter((b) => ARABIC.test(b.t));
  const commaRows = arabic.filter((b) => b.t.includes('\u060c'));
  const formsRow = isVerb ? commaRows.find((b) => mid(b) - mid(label) > 120) : null;
  const near = arabic.filter((b) => Math.abs(mid(b) - mid(label)) < 150 && !(formsRow && Math.abs(mid(b) - mid(formsRow)) < 60));
  let forms = null;
  if (formsRow) {
    const row = arabic.filter((b) => Math.abs(mid(b) - mid(formsRow)) < 60);
    const parts = arabicOf(row).split('\u060c').map((x) => clean(x)).filter(Boolean);
    if (parts.length === 4 || parts.length === 5) forms = parts;
  }
  return { headword: near.length ? collapse(arabicOf(near)) : null, forms };
}

function parseWordPage(n) {
  const lines = pageText('words', n).split('\n').map((l) => l.trim()).filter(Boolean);
  const all = lines.join(' ');
  const numberAt = lines.findIndex((l) => /#\d+/.test(l));
  if (numberAt < 0 || !/No No|English/.test(all)) return null;
  const isVerb = /V E R S E E X A M P L E/.test(all) || /English/.test(all);
  const number = Number(/#(\d+)/.exec(lines[numberAt])[1]);
  const count = /appears in (\d+) verse/i.exec(all);
  const ref = /\[\s*(\d+)\s*:\s*(\d+)\s*\]/.exec(all);
  const noAt = lines.findIndex((l) => /No No|English/.test(l));
  // Meanings are printed twice on their line; transliteration and the verse's translation once.
  const meaning = lines
    .filter((l) => latin(l) && !/appears in/i.test(l))
    .map(doubled)
    .filter((t) => t && !LABEL.test(t))
    .join(' ');
  let arabicLines;
  let transliteration;
  let forms = null;
  if (isVerb) {
    arabicLines = [lines[noAt]].filter((l) => ARABIC.test(l));
    if (!arabicLines.length) arabicLines = lines.slice(noAt + 1, noAt + 2).filter((l) => ARABIC.test(l));
    transliteration = clean(lines.filter((l) => latin(l) && !doubled(l) && !LABEL.test(l)).at(-1) ?? '');
    // The five forms: past, present, imperative, active participle, verbal noun, between Arabic commas, printed twice.
    const formLine = lines.find((l) => (l.match(/،/g) ?? []).length >= 4);
    if (formLine) {
      // Printed twice, "a، b، c، d a، b، c، d", so one part holds the last form of one copy and the first of the other.
      // A form may be two words, so the copies are told apart by the commas, not the spaces. The line holds the
      // present, imperative, active participle and verbal noun; the past is the headword.
      const parts = lineText(formLine).split('\u060c').map((p) => clean(p));
      const k = (parts.length + 1) / 2; // forms in one copy
      if (Number.isInteger(k) && parts[k - 1] === `${parts.at(-1)} ${parts[0]}` && parts.slice(1, k - 1).join() === parts.slice(k, -1).join()) {
        forms = [...parts.slice(0, k - 1), parts.at(-1)];
      } else if (parts.length === 4 || parts.length === 5) forms = parts;
    }
  } else {
    arabicLines = lines.slice(numberAt, noAt).filter((l) => ARABIC.test(l));
    transliteration = lines
      .slice(numberAt + 1, noAt + 1)
      .filter((l) => latin(l) && !doubled(l) && !LABEL.test(l))
      .map(clean)
      .join(' ');
  }
  // Where the letters stand is the better reading; what the text layer gives is kept as a fallback.
  const fromBoxes = boxReadings(n, isVerb);
  const candidates = headwordCandidates(arabicLines);
  let own = [];
  if (fromBoxes.headword) {
    const parts = fromBoxes.headword.split(/[،,]/).map((t) => clean(t));
    own = [fromBoxes.headword, ...parts, ...parts.flatMap((t) => t.split(' '))].filter((t, i, a) => baseLetters(t) && a.indexOf(t) === i);
  }
  if (fromBoxes.forms) forms = fromBoxes.forms;
  return {
    n,
    number,
    kind: isVerb ? 'verb' : 'noun',
    // Readings from where the letters stand come first, longest first; the text layer's only if none of them is a word.
    candidates: [...own.sort((a, b) => baseLetters(b).length - baseLetters(a).length), ...candidates.filter((t) => !own.includes(t))],
    fromBoxes: own.length,
    transliteration: transliteration.replace(/\s*No No.*$/, ''),
    meaning: clean(meaning).replace(/[,;:]\s*$/, ''),
    bookCount: count ? Number(count[1]) : null,
    ref: ref ? `${ref[1]}:${ref[2]}` : null,
    forms,
  };
}

/** The first reading of the headword that is a course word or a word of the grammar file, and what it matched. */
function resolveHeadword(page, meanings) {
  const wantVerb = page.kind === 'verb';
  let fallback = null;
  for (const [index, text] of page.candidates.entries()) {
    const course = courseMatches(text, meanings);
    const lemmas = lemmasFor(text);
    const fitting = new Map([...lemmas].filter(([, e]) => (wantVerb ? e.tag === 'V' : e.tag !== 'V')));
    const pool = fitting.size ? fitting : lemmas;
    let quran = quranForm(text, pool, wantVerb);
    if (!quran && text.includes(' ')) {
      // A headword of several words: a run of words of the text with the same letters.
      const hit = occurrences(baseLetters(text))[0];
      if (hit) {
        const y = ayahAt.get(hit.ref);
        quran = { text: y.tokens.slice(hit.at, hit.at + hit.length).join(' '), kind: 'phrase', ref: hit.ref };
      }
    }
    // A new verb is taken only by its dictionary form; a reading that is a piece of a longer headword is not taken alone.
    if (quran && wantVerb && quran.kind !== 'lemma' && !course.vowels.length) quran = null;
    const longest = baseLetters(page.candidates[0] ?? '').length;
    const listed = page.candidates.some((c) => /[،,]/.test(c));
    if (!listed && baseLetters(text).length < Math.min(3, longest)) quran = null;
    const found = { text, course, pool, quran, textLayer: index >= page.fromBoxes && page.fromBoxes > 0 };
    if (course.vowels.length || quran) {
      // The other readings that are words too: the variants the page lists.
      found.variants = page.candidates.filter((t) => t !== text && !t.includes(' ') && quranForm(t, lemmasFor(t)));
      return found;
    }
    if (!fallback || (course.meaning.length && !fallback.course.meaning.length)) fallback = found;
  }
  return fallback ?? { text: page.candidates[0] ?? '', course: { vowels: [], meaning: [], alike: [] }, pool: new Map(), quran: null };
}

const FORM_NAMES = ['past', 'present', 'imperative', 'activeParticiple', 'verbalNoun'];

function words() {
  const source = sourceInfo('words');
  const items = [];
  const skipped = [];
  for (let n = 1; n <= source.pages; n += 1) {
    const page = parseWordPage(n);
    if (!page || !page.candidates.length) {
      skipped.push(n);
      continue;
    }
    const section = page.kind === 'verb' ? 'verbs' : 'nouns';
    const meanings = page.meaning.split(/\s*;\s*/).map((m) => m.trim()).filter(Boolean);
    const found = resolveHeadword(page, meanings);
    const record = {
      id: `yq-w-${page.kind === 'verb' ? 'v' : 'n'}${String(page.number).padStart(3, '0')}`,
      section,
      number: page.number,
      pdfPage: n,
      transliteration: page.transliteration,
      meanings,
      bookCount: page.bookCount,
      exampleRef: page.ref,
      pdfArabic: found.text, // for finding only; see `arabic`
      arabic: null,
      course: [...found.course.vowels, ...found.course.meaning].map((v) => v.id),
      spelledLike: found.course.alike.map((v) => v.id),
      variants: (found.variants ?? []).filter((t) => baseLetters(t) !== baseLetters(found.text)),
      lemma: null,
      countedCount: null,
      forms: null,
      status: 'source-provided',
      evidence: [],
    };
    const ev = (...a) => record.evidence.push(evidence(source.sourceId, n, ...a));
    if (found.course.vowels.length) ev('arabic-letters', 'agrees-with-course', 'match', found.course.vowels.map((v) => v.id).join(', '));
    if (found.course.meaning.length) ev('arabic-and-meaning', 'letters-and-meaning-against-course', 'match', found.course.meaning.map((v) => v.id).join(', '));
    const unshared = found.course.vowels.filter((v) => !meaningOverlap(v.meanings, meanings));
    if (unshared.length) ev('meaning', 'meaning-against-course', 'discrepancy', `no meaning word in common with ${unshared.map((v) => v.id).join(', ')}`);
    if (/,/.test(page.transliteration) && found.course.vowels.length + found.course.meaning.length) {
      ev('arabic-letters', 'several-words-on-page', 'discrepancy', 'the page lists several words; only one was matched');
    }

    // The written form: one of the Qur'an text that agrees with the book's, marks included.
    const { pool, quran: agreeing } = found;
    if (agreeing) {
      record.arabic = agreeing.text;
      ev('arabic-letters', `agrees-with-${agreeing.kind}`, 'match', agreeing.ref ?? agreeing.text);
    }
    if (pool.size) {
      // The dictionary form most used in the Qur'an, for the count.
      const [lem, e] = [...pool].sort((x, y) => y[1].refs.size - x[1].refs.size)[0];
      const vf = [...e.forms.values()].flatMap((f) => f.feats).find((f) => f.startsWith('VF:'));
      record.lemma = { text: lem, root: e.root, tag: e.tag, by: e.by, ...(vf ? { verbForm: Number(vf.slice(3)) } : {}) };
      // Verbs are counted by dictionary form (every tense and person); other words by the written form, which is
      // how the book counts them (a relative pronoun's forms are counted apart).
      const letters_ = baseLetters(found.quran?.text ?? found.text);
      const refs = page.kind === 'verb'
        ? [...pool.values()].flatMap((x) => [...x.refs])
        : [...pool.values()].flatMap((x) => [...(x.forms.get(letters_)?.refs ?? [])]);
      record.countedCount = new Set(refs).size;
      record.countedBy = page.kind === 'verb' ? 'dictionary-form' : 'written-form';
      const off = record.bookCount != null && Math.abs(record.countedCount - record.bookCount) > Math.max(2, record.bookCount * 0.1);
      if (off) ev('count', `count-in-grammar-file-by-${record.countedBy}`, 'discrepancy', `book ${record.bookCount}, verses ${record.countedCount}`);
      if (page.ref) {
        const inExample = [...pool.values()].some((x) => x.refs.has(page.ref));
        ev('ayah-reference', 'lemma-in-example-ayah', inExample ? 'match' : 'not-found', page.ref);
      }
    } else ev('arabic-letters', 'letters-against-grammar-file', 'not-found', null);

    // Verbs: each of the five forms, found in the Qur'an or not.
    const five = page.forms?.length === 4 ? [found.text, ...page.forms] : page.forms;
    if (five?.length === 5) {
      record.forms = Object.fromEntries(
        five.map((f, i) => {
          const found = lemmasFor(f);
          const agree = quranForm(f, found.size ? found : pool);
          return [FORM_NAMES[i], { pdfArabic: f, arabic: agree?.text ?? null, inQuran: agree ? agree.ref ?? 'lemma' : null }];
        }),
      );
    } else if (page.kind === 'verb') ev('forms', 'forms-line', 'not-found', `${page.forms?.length ?? 0} forms read`);

    const shownArabic = record.arabic ?? found.text;
    if (!record.course.length && !initialAgrees(shownArabic, page.transliteration)) ev('arabic-letters', 'first-letter-against-transliteration', 'discrepancy', page.transliteration);
    if (/\+/.test(page.candidates[0] ?? '') || /\+/.test(page.transliteration)) ev('arabic-letters', 'pattern-not-word', 'discrepancy', 'the page shows a pattern with a placeholder');
    if (found.textLayer) ev('arabic-letters', 'text-layer-reading', 'discrepancy', 'read from the text layer, not from where the letters stand');
    const doubtful = record.evidence.some((e) => ['first-letter-against-transliteration', 'pattern-not-word'].includes(e.method));
    if ((!record.arabic && !record.course.length) || !meanings.length || (found.textLayer && !record.course.length) || (doubtful && !record.course.length)) record.status = 'needs-review';
    items.push(record);
    if (n % 25 === 0) writeJson('work/yaqeen/words.json', { source, items, skipped });
  }
  const out = { format: 'qcm-yaqeen-list', version: 1, kind: 'words', source, quran: { sha256: quranSha }, generatedAt: now, items, skippedPages: skipped };
  writeJson('private-content/yaqeen-words.json', out);

  const by = (f) => items.filter(f).length;
  const report = [
    '# Top 500 Words: extraction report',
    '',
    `- Items: ${items.length} (nouns ${by((i) => i.section === 'nouns')}, verbs ${by((i) => i.section === 'verbs')})`,
    `- Already in the course: ${by((i) => i.course.length)}; spelled like a course entry with other vowels: ${by((i) => !i.course.length && i.spelledLike.length)}`,
    `- New, with a form of the Qur'an that agrees: ${by((i) => !i.course.length && i.arabic)}`,
    `- New, needs a person: ${by((i) => i.status === 'needs-review')}`,
    `- Verbs with all five forms read: ${by((i) => i.forms)}; forms found in the Qur'an: ${items.flatMap((i) => Object.values(i.forms ?? {})).filter((f) => f.inQuran).length} of ${items.flatMap((i) => Object.values(i.forms ?? {})).length}`,
    `- Count more than 10% from the book's: ${by((i) => i.evidence.some((e) => e.scope === 'count'))} of ${by((i) => i.countedCount != null && i.bookCount != null)}`,
    `- Pages with no item: ${skipped.length} (${skipped.join(', ')})`,
    '',
    '## In the course, with no meaning word in common (check it is the same word)',
    '',
    ...items.filter((i) => i.evidence.some((e) => e.scope === 'meaning')).map((i) => `- ${i.id} (PDF p${i.pdfPage}) ${i.transliteration}: "${i.meanings.join('; ')}" ~ ${i.course.join(', ')}`),
    '',
    '## Several words on one page',
    '',
    ...items.filter((i) => i.evidence.some((e) => e.method === 'several-words-on-page')).map((i) => `- ${i.id} (PDF p${i.pdfPage}) ${i.transliteration}`),
    '',
    '## Needs a person',
    '',
    ...items.filter((i) => i.status === 'needs-review').map((i) => `- ${i.id} (PDF p${i.pdfPage}) ${i.transliteration}: "${i.meanings.join('; ')}"`),
    '',
  ].join('\n');
  writeFileSync(at('work/yaqeen/words-report.md'), report);
  console.log(report.split('\n').slice(0, 10).join('\n'));
}

// ---------------------------------------------------------------- Top 500 Phrases

/** Every word on a page with its box, read once and kept. */
function pageBoxes(book, n) {
  const dir = at('work/yaqeen/pages', `${book}-boxes`);
  const path = join(dir, `${n}.json`);
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'));
  mkdirSync(dir, { recursive: true });
  const xml = execFileSync('pdftotext', ['-bbox', '-f', String(n), '-l', String(n), at(BOOKS[book].file), '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const unescape = (t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const boxes = [...xml.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)<\/word>/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    x2: Number(m[3]),
    y2: Number(m[4]),
    t: unescape(m[5]),
  }));
  writeFileSync(`${path}.tmp`, JSON.stringify(boxes));
  renameSync(`${path}.tmp`, path);
  return boxes;
}

/** A positioned Arabic word is stored in drawing order: reversed, each letter's marks in front of it once reversed. */
const boxWord = (t) => runText([...t.replace(/[‪-‮]/g, '')].reverse().join(''));

/** Arabic words in reading order: lines top to bottom, words right to left. */
function arabicOf(boxes) {
  // Letters drawn one box each stand at different heights (an alef wasla above, a waw below), so a line is
  // told by where a box's middle falls, with room for the tallest of them.
  const mid = (b) => (b.y + b.y2) / 2;
  const heights = boxes.map((b) => b.y2 - b.y).sort((a, c) => a - c);
  const tolerance = Math.max(25, 0.4 * (heights[Math.floor(heights.length / 2)] ?? 0));
  const lines = [];
  for (const b of [...boxes].sort((a, c) => mid(a) - mid(c))) {
    const line = lines.find((l) => Math.abs(l.y - mid(b)) < tolerance);
    if (line) line.boxes.push(b);
    else lines.push({ y: mid(b), boxes: [b] });
  }
  // Boxes that touch belong to one word: letters drawn apart are boxes of their own.
  return lines
    .map((l) => {
      const bs = l.boxes.sort((a, c) => c.x - a.x);
      const gap = Math.max(12, 0.15 * tolerance / 0.4);
      return bs.map((b, i) => (i > 0 && bs[i - 1].x - b.x2 > gap ? ' ' : '') + boxWord(b.t)).join('');
    })
    .join(' ');
}

const latinText = (boxes) => {
  const lines = [];
  for (const b of [...boxes].sort((a, c) => a.y - c.y || a.x - c.x)) {
    const line = lines.find((l) => Math.abs(l.y - b.y) < 8);
    if (line) line.words.push(b);
    else lines.push({ y: b.y, words: [b] });
  }
  return clean(lines.map((l) => l.words.sort((a, c) => a.x - c.x).map((w) => w.t).join(' ')).join(' '));
};

/** Ayahs where the letters run on from a word boundary, a prefix allowed on the first word: a looser count, as a book may make it. */
function looseCount(target) {
  let n = 0;
  for (const y of AYAHS) {
    if (!y.letters.includes(target)) continue;
    let pos = 0;
    const starts = new Set();
    for (const t of y.tokenLetters.slice(y.skip)) {
      for (let k = 0; k <= Math.min(2, t.length - 1); k += 1) starts.add(pos + k);
      pos += t.length;
    }
    for (let i = y.letters.indexOf(target); i >= 0; i = y.letters.indexOf(target, i + 1)) if (starts.has(i)) { n += 1; break; }
  }
  return n;
}

function phrases() {
  const source = sourceInfo('phrases');
  const items = [];
  const skipped = [];
  for (let n = 1; n <= source.pages; n += 1) {
    const text = pageText('phrases', n);
    const number = Number(/NO #(\d+)/.exec(text)?.[1]);
    if (!number) {
      skipped.push(n);
      continue;
    }
    const boxes = pageBoxes('phrases', n);
    const label = (t) => boxes.find((b) => b.t === t);
    const meaningLabel = label('Meaning');
    const appear = boxes.find((b) => b.t === 'Appear' || b.t === 'Appears');
    const top = meaningLabel ? meaningLabel.y - 60 : 200;
    const bottom = appear ? appear.y : top + 150;
    const isArabic = (b) => ARABIC.test(b.t);
    const phraseBoxes = boxes.filter((b) => isArabic(b) && b.y >= top && b.y < bottom);
    const pdfArabic = arabicOf(phraseBoxes);
    // Transliteration on the left, meaning on the right, on the same line: split where the gap is widest.
    const band = boxes.filter((b) => !isArabic(b) && b.y > (meaningLabel?.y ?? top) + 20 && b.y < bottom).sort((a, c) => a.x - c.x);
    let split = meaningLabel ? meaningLabel.x - 30 : 300;
    let widest = 0;
    for (let i = 1; i < band.length; i += 1) {
      const gap = band[i].x - Math.max(...band.slice(0, i).map((b) => b.x2));
      if (gap > widest) [widest, split] = [gap, band[i].x];
    }
    const meaning = latinText(band.filter((b) => b.x >= split));
    const transliteration = latinText(band.filter((b) => b.x < split));
    const count = /Appears? in (\d+) verse/.exec(text);
    const refM = /\[\s*(\d+)\s*:\s*(\d+)\s*\]/.exec(text);
    const ref = refM ? `${refM[1]}:${refM[2]}` : null;

    const target = baseLetters(pdfArabic);
    // One phrase a page, after a title page. One page prints another phrase's number; the place on the page decides.
    const rank = n - 1;
    const record = {
      id: `yq-p-${String(rank).padStart(3, '0')}`,
      rank,
      ...(number !== rank ? { printedNumber: number } : {}),
      pdfPage: n,
      transliteration,
      meaning,
      bookCount: count ? Number(count[1]) : null,
      exampleRef: ref,
      pdfArabic, // for finding only; see `arabic`
      arabic: null,
      place: null,
      countedCount: null,
      looseCount: null,
      status: 'source-provided',
      evidence: [],
    };
    const ev = (...a) => record.evidence.push(evidence(source.sourceId, n, ...a));
    if (number !== rank) ev('number', 'page-order', 'discrepancy', `the page prints #${number}; by its place it is #${rank}`);
    const y = ref ? ayahAt.get(ref) : null;
    let span = y && target ? findSpan(y, target, 0) : null;
    let where = ref;
    if (span) ev('arabic-letters', 'letters-in-example-ayah', 'match', ref);
    if (!span && target) {
      const hit = occurrences(target)[0];
      if (hit) {
        span = hit;
        where = hit.ref;
        ev('arabic-letters', 'letters-in-tanzil', 'match', `${hit.ref}${ref ? `; not as whole words in the example ${ref}` : ''}`);
      }
    }
    if (!span && y && target.length >= 4) {
      // Letters drawn one box each can come out of order; the same letters, in any order, as a run of whole words
      // of the ayah the book cites is the phrase.
      const bag = (t) => [...t].sort().join('');
      const want = bag(target);
      for (let i = y.skip; i < y.tokens.length && !span; i += 1) {
        let joined = '';
        for (let j = i; j < y.tokens.length && joined.length < target.length; j += 1) {
          joined += y.tokenLetters[j];
          if (joined.length === target.length && bag(joined) === want) span = { at: i, length: j - i + 1, distance: 0 };
        }
      }
      if (span) ev('arabic-letters', 'letters-any-order-in-example-ayah', 'match', ref);
    }
    if (!span && y && target) {
      // One or two letters apart, in the example ayah: likely a reading slip, for a person to confirm.
      const near = findSpan(y, target, Math.min(2, Math.floor(target.length / 4)));
      if (near) {
        span = near;
        ev('arabic-letters', 'letters-near-in-example-ayah', 'discrepancy', `${ref}, ${near.distance} letters apart`);
        record.status = 'needs-review';
      }
    }
    if (span) {
      const yy = ayahAt.get(where);
      record.arabic = yy.tokens.slice(span.at, span.at + span.length).join(' ');
      record.place = { ref: where, at: span.at, length: span.length };
      const letters_ = baseLetters(record.arabic);
      record.countedCount = occurrences(letters_).length ? new Set(occurrences(letters_).map((o) => o.ref)).size : 0;
      record.looseCount = looseCount(letters_);
      const off = (c) => record.bookCount != null && Math.abs(c - record.bookCount) > Math.max(2, record.bookCount * 0.1);
      if (off(record.countedCount) && off(record.looseCount)) ev('count', 'count-in-tanzil', 'discrepancy', `book ${record.bookCount}, as whole words ${record.countedCount}, with a prefix allowed ${record.looseCount}`);
    } else {
      record.status = 'needs-review';
      ev('arabic-letters', 'letters-in-tanzil', 'not-found', ref ?? 'no reference on the page');
    }
    items.push(record);
    if (n % 25 === 0) writeJson('work/yaqeen/phrases.json', { source, items, skipped });
  }
  items.sort((a, b) => a.rank - b.rank);
  const out = { format: 'qcm-yaqeen-list', version: 1, kind: 'phrases', source, quran: { sha256: quranSha }, generatedAt: now, items, skippedPages: skipped };
  writeJson('private-content/yaqeen-phrases.json', out);

  const by = (f) => items.filter(f).length;
  const ranks = new Set(items.map((i) => i.rank));
  const missing = Array.from({ length: 500 }, (_, i) => i + 1).filter((r) => !ranks.has(r));
  const report = [
    '# Top 500 Phrases: extraction report',
    '',
    `- Items: ${items.length}; numbers missing: ${missing.join(', ') || 'none'}`,
    `- In the example ayah as whole words: ${by((i) => i.evidence.some((e) => e.method === 'letters-in-example-ayah'))}`,
    `- In the example ayah, letters read out of order: ${by((i) => i.evidence.some((e) => e.method === 'letters-any-order-in-example-ayah'))}`,
    `- Elsewhere in the Qur'an as whole words: ${by((i) => i.evidence.some((e) => e.method === 'letters-in-tanzil' && e.outcome === 'match'))}`,
    `- Near (needs a person): ${by((i) => i.evidence.some((e) => e.method === 'letters-near-in-example-ayah'))}`,
    `- Not found: ${by((i) => !i.arabic)}`,
    `- Count more than 10% from the book's (both ways of counting): ${by((i) => i.evidence.some((e) => e.scope === 'count'))}`,
    `- Pages with no item: ${skipped.join(', ')}`,
    '',
    '## Needs a person',
    '',
    ...items.filter((i) => i.status === 'needs-review').map((i) => `- ${i.id} (PDF p${i.pdfPage}) ${i.transliteration}: "${i.meaning}" ref ${i.exampleRef ?? '-'}`),
    '',
  ].join('\n');
  writeFileSync(at('work/yaqeen/phrases-report.md'), report);
  console.log(report.split('\n').slice(0, 10).join('\n'));
}

// ---------------------------------------------------------------- run

const what = process.argv[2] ?? 'all';
const jobs = { verses, words, phrases };
if (!jobs[what] && what !== 'all') {
  console.error(`usage: node scripts/extract-yaqeen.mjs ${Object.keys(BOOKS).join('|')}|all`);
  process.exit(1);
}
for (const [name, job] of Object.entries(jobs)) if (what === 'all' || what === name) job();
