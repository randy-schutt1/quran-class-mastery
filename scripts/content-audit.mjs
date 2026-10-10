#!/usr/bin/env node
// Local-only content audit. Reads the private pack and PDFs, compares them with
// their sources, and writes a derived, evidence-bearing pack for local import.
//
// Nothing this script reads or writes is tracked by Git: inputs live in
// private-materials/ and private-content/, outputs go to private-content/ and
// work/. Only counts are printed. It never edits Arabic text; mismatches are
// flagged for review, not corrected.
//
// Usage: node scripts/content-audit.mjs [--offline]

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OFFLINE = process.argv.includes('--offline');
const LEGACY_PACK = join(ROOT, 'private-content/quran-85-part-1-foundations-pack.json');
const OUT_PACK = join(ROOT, 'private-content/quran-class-mastery-pack.v2.json');
const WORK = join(ROOT, 'work');
const WORKBOOK = 'how-to-understand-85-of-quran-bookmarks.pdf';
const AUDIT_DATE = new Date().toISOString();
const PACK_VERSION = '2026.10.09-1';

mkdirSync(WORK, { recursive: true });

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

// ---------- 1. Source copies ----------
const manifest = JSON.parse(readFileSync(join(ROOT, 'private-materials/source-manifest.json'), 'utf8'));
const hashResults = manifest.map((m) => {
  const path = join(ROOT, m.copy);
  const present = existsSync(path);
  return { copy: m.copy, expected: m.sha256, present, match: present && sha256(path) === m.sha256 };
});

// ---------- 2. Text helpers ----------
// Marks removed for comparison only. Display text is never altered.
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿـ‌-‏‪-‮⁦-⁩]/g;
const baseLetters = (s) =>
  s
    .normalize('NFC')
    .replace(MARKS, '')
    .replace(/[آأإٱٲٳٵ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^ء-ي]/g, '');
const sortLetters = (s) => [...baseLetters(s)].sort().join('');
const normEnglish = (s) =>
  s
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/→/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const looseEnglish = (s) => normEnglish(s).replace(/[^a-z0-9]+/g, ' ').trim();

const pageCache = new Map();
function pdfPageText(file, page) {
  const key = `${file}#${page}`;
  if (!pageCache.has(key)) {
    const out = execFileSync('pdftotext', ['-f', String(page), '-l', String(page), '-layout', join(ROOT, 'private-materials', file), '-'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 16 * 1024 * 1024,
    });
    pageCache.set(key, out);
  }
  return pageCache.get(key);
}
function pdfInfo(file) {
  const out = execFileSync('pdfinfo', [join(ROOT, 'private-materials', file)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const pages = Number(/Pages:\s+(\d+)/.exec(out)?.[1] ?? 0);
  return { pages };
}
function printedPageNumber(text) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('FREE VERSION'));
  const numeric = lines.filter((l) => /^\d{1,3}$/.test(l)).map(Number);
  return numeric.length ? numeric[numeric.length - 1] : null;
}

// ---------- 3. Load the inherited pack ----------
const legacy = JSON.parse(readFileSync(LEGACY_PACK, 'utf8'));
const lessons = legacy.lessons;
const vocab = legacy.vocabularyItems;
const examples = legacy.quranExamples;
const vocabById = new Map(vocab.map((v) => [v.id, v]));
const lessonById = new Map(lessons.map((l) => [l.id, l]));

const structural = {
  duplicateIds: vocab.length - vocabById.size + (lessons.length - lessonById.size) + (examples.length - new Set(examples.map((e) => e.id)).size),
  vocabWithMissingLesson: vocab.filter((v) => !lessonById.has(v.lessonId)).length,
  lessonRefsMissingVocab: lessons.flatMap((l) => l.vocabularyItemIds).filter((id) => !vocabById.has(id)).length,
  vocabRefsMissingExample: vocab.flatMap((v) => v.exampleAyahIds).filter((id) => !examples.some((e) => e.id === id)).length,
  segmentRefsMissingVocab: examples.flatMap((e) => e.highlightedSegments).filter((s) => !vocabById.has(s.vocabularyItemId)).length,
  segmentsNotSubstring: examples.flatMap((e) => e.highlightedSegments.map((s) => e.arabicText.includes(s.text))).filter((ok) => !ok).length,
};

// ---------- 4. Vocabulary against the workbook text layer ----------
// The PDF text layer gives reliable English. Its Arabic is reordered by ligature
// glyphs and separated from its vowel marks, so Arabic is compared as an
// order-insensitive multiset of base letters on the row carrying the meaning.
// That confirms the consonant letters only: not their order, not the vowels.
const workbookInfo = pdfInfo(WORKBOOK);
const PRINTED_OFFSET = 12;
// Word-list pages carry no printed page number. Printed = PDF page - 12 is
// derived from the discussion pages, where the footer number is present.
const offsetSample = { checked: 0, consistent: 0 };
for (let p = 19; p <= workbookInfo.pages; p += 1) {
  const n = printedPageNumber(pdfPageText(WORKBOOK, p));
  const footerLine = pdfPageText(WORKBOOK, p).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('FREE VERSION')).pop();
  if (n !== null && footerLine === String(n)) {
    offsetSample.checked += 1;
    if (p - n === PRINTED_OFFSET) offsetSample.consistent += 1;
  }
}

function checkVocab(v) {
  const page = v.source.sourcePage;
  const evidence = [];
  const result = { english: 'not-found', arabicLetters: 'not-found' };
  if (!(page >= 1 && page <= workbookInfo.pages)) {
    return { result: { english: 'page-out-of-range', arabicLetters: 'page-out-of-range' }, evidence, printedPage: null };
  }
  const text = pdfPageText(WORKBOOK, page);
  const printed = page - PRINTED_OFFSET;
  const lines = text.split('\n');
  const meanings = v.englishMeanings;
  const wantLetters = sortLetters(v.arabic);

  // English: the gloss may wrap across lines, so match against the whole page.
  const pageLoose = ` ${looseEnglish(text)} `;
  const englishHits = meanings.filter((m) => pageLoose.includes(` ${looseEnglish(m)} `)).length;
  if (englishHits === meanings.length) result.english = 'match';
  else if (englishHits > 0) result.english = 'partial';

  // Arabic: rows carrying the first words of the gloss, plus up to two lines
  // either side (the PDF puts Arabic and its marks on neighbouring lines).
  let letterHit = false;
  const rowIdxs = [];
  lines.forEach((l, i) => {
    const have = ` ${looseEnglish(l)} `;
    if (meanings.some((m) => {
      const words = looseEnglish(m).split(' ');
      return have.includes(` ${words.slice(0, Math.min(words.length, 3)).join(' ')} `);
    })) rowIdxs.push(i);
  });
  for (const i of rowIdxs) {
    for (let a = 0; a <= 2 && !letterHit; a += 1) {
      for (let b = 0; b <= 2 && !letterHit; b += 1) {
        const chunk = lines.slice(Math.max(0, i - a), i + b + 1).join(' ');
        if (sortLetters(chunk) === wantLetters) letterHit = true;
      }
    }
  }
  if (letterHit) result.arabicLetters = 'match';
  else {
    // Weaker fallback: every written form appears somewhere on the page, but
    // the row it belongs to could not be tied to the gloss.
    const tokens = text.split(/\s+/).filter((t) => baseLetters(t));
    const parts = v.arabic.split(/[\s()\u2190\u2192{}/\u06DE]+/).filter((t) => baseLetters(t));
    const allPartsOnPage = parts.length > 0 && parts.every((part) => tokens.some((t) => sortLetters(t) === sortLetters(part)));
    if (allPartsOnPage) result.arabicLetters = 'on-page';
  }

  const base = { checkedBy: 'agent-automated', checkedAt: AUDIT_DATE, sourceId: 'workbook', pdfPage: page, printedPage: printed };
  evidence.push({ ...base, scope: 'meaning', method: 'English gloss matched against the cited PDF page text layer', outcome: result.english });
  evidence.push({
    ...base,
    scope: 'arabic-letters',
    method: 'Order-insensitive base-letter comparison with the cited PDF page text layer; vowel marks and letter order not confirmed',
    outcome: result.arabicLetters,
  });
  return { result, evidence, printedPage: printed };
}

// ---------- 5. Quran examples against the published Uthmani text ----------
const QURAN_CACHE = join(WORK, 'quran-source-cache.json');
const quranCache = existsSync(QURAN_CACHE) ? JSON.parse(readFileSync(QURAN_CACHE, 'utf8')) : { qurancom: {}, alquran: {} };

async function fetchJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}
async function loadChapter(n) {
  if (!quranCache.qurancom[n] && !OFFLINE) {
    try {
      const j = await fetchJson(`https://api.quran.com/api/v4/quran/verses/uthmani?chapter_number=${n}`);
      quranCache.qurancom[n] = Object.fromEntries(j.verses.map((v) => [v.verse_key, v.text_uthmani]));
      writeFileSync(QURAN_CACHE, JSON.stringify(quranCache));
    } catch (e) {
      quranCache.qurancom[n] = null;
      console.error(`quran.com chapter ${n} unavailable: ${e.message}`);
    }
  }
  if (!quranCache.alquran[n] && !OFFLINE) {
    try {
      const j = await fetchJson(`https://api.alquran.cloud/v1/surah/${n}/quran-uthmani`);
      quranCache.alquran[n] = Object.fromEntries(j.data.ayahs.map((a) => [`${n}:${a.numberInSurah}`, a.text]));
      writeFileSync(QURAN_CACHE, JSON.stringify(quranCache));
    } catch (e) {
      quranCache.alquran[n] = null;
      console.error(`alquran.cloud surah ${n} unavailable: ${e.message}`);
    }
  }
}

// Same exact spelling listed under more than one course entry: an automated
// substring link cannot tell which sense an ayah uses.
const formOwners = new Map();
for (const v of vocab) {
  for (const form of v.arabic.split(/[()←→]/).map((s) => s.trim()).filter(Boolean)) {
    const k = form.normalize('NFC');
    formOwners.set(k, [...(formOwners.get(k) ?? []), v.id]);
  }
}
const letterOwners = new Map();
for (const v of vocab) {
  const k = baseLetters(v.arabic.split(/[()←→]/)[0]);
  if (k) letterOwners.set(k, new Set([...(letterOwners.get(k) ?? []), v.id]));
}
const isSubsequence = (needle, hay) => {
  let i = 0;
  for (const ch of hay) if (ch === needle[i]) i += 1;
  return i === needle.length;
};

function checkExample(e) {
  const key = `${e.surahNumber}:${e.ayahNumber}`;
  const primary = quranCache.qurancom[e.surahNumber]?.[key];
  const secondary = quranCache.alquran[e.surahNumber]?.[key];
  const evidence = [];
  let text = 'source-unavailable';
  if (primary !== undefined && primary !== null) {
    if (primary === e.arabicText) text = 'exact';
    else if (primary.normalize('NFC') === e.arabicText.normalize('NFC')) text = 'exact-after-nfc';
    else text = 'mismatch';
  } else if (quranCache.qurancom[e.surahNumber]) text = 'reference-not-found';
  evidence.push({
    checkedBy: 'agent-automated',
    checkedAt: AUDIT_DATE,
    scope: 'ayah-text',
    sourceId: 'quran.com-v4-uthmani',
    method: `Character-for-character comparison with api.quran.com v4 text_uthmani for ${key}`,
    outcome: text,
  });
  let corroboration = 'source-unavailable';
  if (secondary) {
    const a = baseLetters(secondary.replace(/^﻿/, ''));
    const b = baseLetters(e.arabicText);
    corroboration = a === b ? 'letters-match' : a.includes(b) || b.includes(a) ? 'letters-contained' : 'letters-differ';
  }
  evidence.push({
    checkedBy: 'agent-automated',
    checkedAt: AUDIT_DATE,
    scope: 'ayah-reference',
    sourceId: 'alquran.cloud-quran-uthmani',
    method: `Base-letter comparison with a second published Uthmani edition for ${key}; spelling conventions differ between editions`,
    outcome: corroboration,
  });

  const tokens = e.arabicText.split(/\s+/);
  const segments = e.highlightedSegments.map((s) => {
    const v = vocabById.get(s.vocabularyItemId);
    const segTokens = s.text.split(/\s+/);
    let wholeWord = false;
    for (let i = 0; i + segTokens.length <= tokens.length; i += 1) {
      if (segTokens.every((t, j) => tokens[i + j] === t)) wholeWord = true;
    }
    const occurrences = e.arabicText.split(s.text).length - 1;
    const lemma = v ? baseLetters(v.arabic.split(/[()←→]/)[0]) : '';
    const segLetters = baseLetters(s.text);
    const lettersConsistent = !!lemma && isSubsequence(lemma, segLetters);
    const sameSpellingEntries = v
      ? [...new Set(v.arabic.split(/[()←→]/).map((f) => f.trim()).filter(Boolean).flatMap((f) => formOwners.get(f.normalize('NFC')) ?? []))]
      : [];
    const sameLetterEntries = v ? [...(letterOwners.get(lemma) ?? [])] : [];
    const reasons = [];
    if (!v) reasons.push('linked entry missing');
    if (!wholeWord) reasons.push('highlight is not a whole word of the ayah');
    if (!lettersConsistent) reasons.push('highlighted word does not contain the entry letters in order');
    if (sameSpellingEntries.length > 1) reasons.push('same spelling has more than one course entry');
    else if (sameLetterEntries.length > 1) reasons.push('same letters have more than one course entry');
    return {
      text: s.text,
      vocabularyId: s.vocabularyItemId,
      occurrences,
      linkStatus: reasons.length ? 'needs-review' : 'source-provided',
      linkChecks: { wholeWord, lettersConsistent, sameSpellingEntries: sameSpellingEntries.length, sameLetterEntries: sameLetterEntries.length },
      linkNotes: reasons,
    };
  });

  let status = 'needs-review';
  if (text === 'exact' || text === 'exact-after-nfc') status = 'source-checked';
  if (text === 'mismatch' || text === 'reference-not-found') status = 'needs-review';
  return { status, text, corroboration, evidence, segments };
}

// ---------- 6. Run ----------
for (const n of [...new Set(examples.map((e) => e.surahNumber))].sort((a, b) => a - b)) {
  // eslint-disable-next-line no-await-in-loop
  await loadChapter(n);
}

// Rows the automated check could not tie together were compared by eye against
// rendered pages; that review is recorded in a private overlay file.
const VISUAL = join(ROOT, 'private-content/agent-visual-review.json');
const visual = existsSync(VISUAL) ? JSON.parse(readFileSync(VISUAL, 'utf8')) : null;
const visualConfirmed = new Set(visual?.confirmed ?? []);
const visualDiscrepancy = new Map((visual?.discrepancies ?? []).map((d) => [d.id, d.note]));
const spellingObserved = new Set(visual?.spellingObserved?.ids ?? []);
const endsInBareAlifMaqsura = (arabic) => arabic.split(/[\s()/{}\u06DE]+/).some((w) => /\u0649$/.test(w.normalize('NFC')));

const vocabOut = [];
const vocabIssues = [];
const perLessonOrder = new Map();
for (const v of vocab) {
  const { result, evidence, printedPage } = checkVocab(v);
  const order = (perLessonOrder.get(v.lessonId) ?? 0) + 1;
  perLessonOrder.set(v.lessonId, order);
  const automatedOk = result.english === 'match' && result.arabicLetters === 'match';
  if (visual && (visualConfirmed.has(v.id) || visualDiscrepancy.has(v.id))) {
    evidence.push({
      checkedBy: 'agent-visual',
      checkedAt: visual.reviewedAt,
      sourceId: 'workbook',
      pdfPage: v.source.sourcePage,
      printedPage,
      scope: 'arabic-and-meaning',
      method: visual.method,
      outcome: visualDiscrepancy.has(v.id) ? 'discrepancy' : 'match',
      ...(visualDiscrepancy.has(v.id) ? { note: visualDiscrepancy.get(v.id) } : {}),
    });
  }
  // Passing the checks keeps an entry "source-provided": they support the
  // inherited text but are not an owner or teacher verification.
  const ok = !visualDiscrepancy.has(v.id) && (automatedOk || visualConfirmed.has(v.id));
  const status = ok ? 'source-provided' : 'needs-review';
  if (!ok) vocabIssues.push({ id: v.id, lessonId: v.lessonId, pdfPage: v.source.sourcePage, ...result, visual: visualDiscrepancy.has(v.id) ? 'discrepancy' : 'not-reviewed' });
  const spellingNotes = [];
  if (endsInBareAlifMaqsura(v.arabic)) {
    spellingNotes.push({
      code: 'final-alif-maqsura-mark',
      basis: spellingObserved.has(v.id) ? 'observed' : 'same-pattern',
      note: spellingObserved.has(v.id)
        ? visual.spellingObserved.note
        : 'This entry ends in \u0649 without the small alef the workbook prints on similar entries. Not compared mark by mark; shown as stored in the pack.',
    });
  }
  vocabOut.push({
    id: v.id,
    lessonId: v.lessonId,
    order,
    arabic: v.arabic,
    meanings: v.englishMeanings,
    category: v.category,
    ...(v.morphology ? { morphology: v.morphology } : {}),
    exampleIds: v.exampleAyahIds,
    sourceRef: { sourceId: 'workbook', pdfPage: v.source.sourcePage, printedPage, label: v.source.sourceLabel ?? null },
    inheritedVerified: v.verified === true,
    status,
    spellingNotes,
    evidence,
  });
}

const exampleOut = [];
const exampleIssues = [];
for (const e of examples) {
  const r = checkExample(e);
  if (r.status !== 'source-checked') exampleIssues.push({ id: e.id, ref: `${e.surahNumber}:${e.ayahNumber}`, text: r.text, corroboration: r.corroboration });
  exampleOut.push({
    id: e.id,
    surah: e.surahNumber,
    ayah: e.ayahNumber,
    arabicText: e.arabicText,
    translation: null,
    segments: r.segments,
    sourceRef: { sourceId: 'quran.com-v4-uthmani', label: `Qur'an ${e.surahNumber}:${e.ayahNumber}, Uthmani text` },
    inheritedVerified: e.verified === true,
    inheritedNote: e.source?.verificationNotes ?? null,
    status: r.status,
    evidence: r.evidence,
  });
}

// ---------- 7. Outline: 36 course slots vs 35 pack lessons ----------
// Part names and the addendum title are read from the workbook's contents
// page at run time, so no course wording is kept in this script.
const contentsLines = pdfPageText(WORKBOOK, 4).split('\n').map((l) => l.replace(/[\u200E\u200F\u202A-\u202E]/g, '').replace(/\s+/g, ' ').trim());
const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5 };
const PARTS = [];
for (const line of contentsLines) {
  const m = /^PART\s+([IV]+)\s*\(([^)]+)\)/.exec(line);
  if (m && ROMAN[m[1]]) PARTS.push({ id: `part-${ROMAN[m[1]]}`, order: ROMAN[m[1]] - 1, title: `Part ${m[1]}`, range: m[2].trim() });
}
const packPartIds = [...new Set(lessons.map((l) => l.partId))];
const partTitlesConfirmed = PARTS.length === packPartIds.length && PARTS.every((p) => packPartIds.includes(p.id));
if (!partTitlesConfirmed) {
  PARTS.length = 0;
  packPartIds.forEach((id, i) => PARTS.push({ id, order: i, title: `Part ${i + 1}` }));
}
const addendumLine = contentsLines.find((l) => /^Addendum\b/.test(l)) ?? '';
const addendumTitle = addendumLine.replace(/\s*\d+\s*$/, '').replace(/\s*-\s*/, ': ').trim() || 'Addendum';
const addendumPages = [];
for (let p = 60; p <= 72; p += 1) {
  const head = pdfPageText(WORKBOOK, p).split('\n').map((l) => l.trim()).filter(Boolean)[0] ?? '';
  if (/^Addendum$/.test(head) || /Addendum\s*$/.test(head)) addendumPages.push(p);
}
const addendumLetters = baseLetters(addendumTitle);
const maEntries = addendumLetters ? vocab.filter((v) => baseLetters(v.arabic) === addendumLetters).map((v) => ({ id: v.id, lessonId: v.lessonId })) : [];
// The earlier app's outline had one more slot than the pack has lessons. The
// slot is identified by position: the first part has an addendum after its
// last word list, and no pack lesson carries that id.
const missingSlotId = `${PARTS[0].id}-l${String(lessons.filter((l) => l.partId === PARTS[0].id).length + 1).padStart(2, '0')}`;

const outline = PARTS.map((p) => {
  const slots = lessons
    .filter((l) => l.partId === p.id)
    .sort((a, b) => a.order - b.order)
    .map((l) => ({ slotId: l.id, kind: 'lesson', lessonId: l.id, status: 'in-pack' }));
  if (p.id === PARTS[0].id && addendumPages.length > 0) {
    slots.push({
      slotId: missingSlotId,
      kind: 'reference',
      lessonId: null,
      status: 'not-in-pack',
      title: addendumTitle,
      sourceRef: { sourceId: 'workbook', pdfPages: addendumPages, printedPages: addendumPages.map((n) => n - 12) },
      note:
        'Explanatory addendum in the workbook, not a word list. The pack has no lesson record for it. ' +
        `Entries spelled with the same letters elsewhere in the pack: ${maEntries.length}. Read it in the Library; it is not counted as a lesson.`,
    });
  }
  return { ...p, titleConfirmedOnContentsPage: partTitlesConfirmed, slots };
});

// ---------- 8. Other sources ----------
const otherSources = ['85-percent-quranic-words.pdf', '80-percent-quranic-words-english.pdf', 'standard1-quran.pdf'].map((file) => {
  const info = pdfInfo(file);
  const sample = execFileSync('pdftotext', ['-l', String(Math.min(info.pages, 40)), join(ROOT, 'private-materials', file), '-'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
  const letters = baseLetters(sample).length;
  const latin = (sample.match(/[A-Za-z]/g) ?? []).length;
  return { file, pages: info.pages, sampledPages: Math.min(info.pages, 40), arabicLettersInTextLayer: letters, latinLettersInTextLayer: latin };
});
// English-gloss overlap between the 80% list and the pack (gloss level only).
const eighty = looseEnglish(execFileSync('pdftotext', ['-layout', join(ROOT, 'private-materials/80-percent-quranic-words-english.pdf'), '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }));
const glossOverlap = vocab.filter((v) => v.englishMeanings.some((m) => looseEnglish(m).length > 2 && eighty.includes(` ${looseEnglish(m)} `))).length;

// ---------- 9. Write outputs ----------
const sources = [
  ...manifest
    .filter((m) => m.copy.endsWith('.pdf'))
    .map((m) => {
      const fileName = m.copy.split('/').pop();
      const role =
        fileName === WORKBOOK
          ? 'Course workbook: source of every lesson and word in this pack'
          : fileName === 'standard1-quran.pdf'
            ? 'Scanned mushaf: visual reference only, no text layer, not used for automated checks'
            : 'Related word list: reference only, not imported into the course';
      return {
        id: fileName === WORKBOOK ? 'workbook' : fileName.replace(/\.pdf$/, ''),
        title: fileName === WORKBOOK ? 'How to understand 85% of the Qur’an (workbook)' : fileName.replace(/\.pdf$/, '').replace(/-/g, ' '),
        fileName,
        sha256: m.sha256,
        bytes: m.bytes,
        pages: pdfInfo(fileName).pages,
        printedPageOffset: fileName === WORKBOOK ? 12 : null,
        role,
        rightsNote: 'Personal use only. Not for redistribution.',
      };
    }),
  { id: 'quran.com-v4-uthmani', title: 'Quran.com API v4, Uthmani text', fileName: null, sha256: null, bytes: null, pages: null, printedPageOffset: null, role: 'Published text used to check ayah wording', rightsNote: null },
];

const count = (arr, fn) => arr.reduce((m, x) => ((m[fn(x)] = (m[fn(x)] ?? 0) + 1), m), {});
const eligibleSegments = (e) => e.segments.filter((s) => s.linkStatus !== 'needs-review' && s.occurrences === 1);
const partOf = (lessonId) => lessonById.get(lessonId)?.partId ?? 'unknown';
const summary = {
  generatedAt: AUDIT_DATE,
  offline: OFFLINE,
  sourceCopies: { total: hashResults.length, matching: hashResults.filter((h) => h.match).length },
  structural,
  lessons: { inPack: lessons.length, outlineSlots: outline.reduce((n, p) => n + p.slots.length, 0), notInPack: outline.flatMap((p) => p.slots).filter((x) => x.status === 'not-in-pack').map((x) => x.slotId), addendumPdfPages: addendumPages, partTitlesConfirmed },
  vocabulary: {
    total: vocabOut.length,
    byStatus: count(vocabOut, (v) => v.status),
    automatedBothChecks: vocabOut.filter((v) => v.evidence[0].outcome === 'match' && v.evidence[1].outcome === 'match').length,
    agentVisualReview: count(vocabOut.filter((v) => v.evidence.some((e) => e.checkedBy === 'agent-visual')), (v) => v.evidence.find((e) => e.checkedBy === 'agent-visual').outcome),
    spellingNotes: count(vocabOut.filter((v) => v.spellingNotes.length), (v) => v.spellingNotes[0].basis),
    ownerVerified: 0,
    englishCheck: count(vocabOut, (v) => v.evidence[0].outcome),
    arabicLetterCheck: count(vocabOut, (v) => v.evidence[1].outcome),
    byPart: Object.fromEntries(PARTS.map((p) => [p.id, count(vocabOut.filter((v) => partOf(v.lessonId) === p.id), (v) => v.status)])),
    printedPageOffset: { offset: PRINTED_OFFSET, pagesWithFooterNumber: offsetSample.checked, consistent: offsetSample.consistent },
  },
  examples: {
    total: exampleOut.length,
    byStatus: count(exampleOut, (e) => e.status),
    textCheck: count(exampleOut, (e) => e.evidence[0].outcome),
    secondEdition: count(exampleOut, (e) => e.evidence[1].outcome),
    segments: {
      total: exampleOut.reduce((n, e) => n + e.segments.length, 0),
      byLinkStatus: count(exampleOut.flatMap((e) => e.segments), (s) => s.linkStatus),
      repeatedInAyah: exampleOut.flatMap((e) => e.segments).filter((s) => s.occurrences > 1).length,
    },
    usableForContextPractice: exampleOut.filter((e) => e.status === 'source-checked' && eligibleSegments(e).length > 0).length,
    wordsWithContextPractice: new Set(exampleOut.filter((e) => e.status === 'source-checked').flatMap((e) => eligibleSegments(e).map((s) => s.vocabularyId))).size,
  },
  otherSources,
  eightyPercentListGlossOverlap: { packEntriesWhoseGlossAppears: glossOverlap, of: vocab.length, note: 'English gloss match only; not evidence that the Arabic entries are the same.' },
};

const pack = {
  format: 'qcm-content-pack',
  schemaVersion: 2,
  id: 'htu85-parts-1-3',
  version: PACK_VERSION,
  title: legacy.title,
  createdAt: AUDIT_DATE,
  derivedFrom: { id: legacy.id, schemaVersion: legacy.schemaVersion, sha256: sha256(LEGACY_PACK), note: 'Text copied unchanged. Status and evidence added by the local audit.' },
  sources,
  outline,
  lessons: lessons.map((l) => ({
    id: l.id,
    partId: l.partId,
    order: l.order,
    title: l.title,
    prerequisiteIds: l.prerequisiteLessonIds,
    vocabularyIds: l.vocabularyItemIds,
    sourceRef: { sourceId: 'workbook', pdfPages: l.sourcePages ?? [], printedPages: (l.sourcePages ?? []).map((n) => n - 12) },
  })),
  vocabulary: vocabOut,
  examples: exampleOut,
  auditSummary: summary,
};

writeFileSync(OUT_PACK, JSON.stringify(pack));
writeFileSync(join(WORK, 'content-audit.json'), JSON.stringify({ summary, hashResults, vocabIssues, exampleIssues }, null, 2));

console.log(JSON.stringify(summary, null, 2));
console.log(`\nWrote ${OUT_PACK.replace(ROOT + '/', '')} (${(readFileSync(OUT_PACK).length / 1024).toFixed(0)} KB) and work/content-audit.json`);
