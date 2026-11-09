import { foldLatin } from '@/lib/arabic';
import { acceptedAnswers } from './grading';
import { contextChoices, exampleFromAyah, mainLinks, type QuranAyah, type QuranIndex } from './quran';
import type { VocabRow } from './types';

// Tying a word of an ayah to the words that render it in a published English
// translation.
//
// An English verse is not the Arabic word for word. One Arabic word can be
// several English words, a particle may not be translated at all, the
// translators add words of their own in brackets, and a word with several
// senses is rendered by the one that fits the ayah. So nothing here is
// guessed into use. The app proposes a candidate where the course's own
// meaning for the word appears in the verse; a person then confirms, adjusts
// or rejects it. Only a confirmed mapping is ever used in an exercise.
//
// The translation text is never changed. A span is two positions in the text
// exactly as it was delivered.

export interface TranslationFile {
  format: string;
  version: number;
  language: string;
  source: { name: string; key: string; title: string; description?: string; knownAs?: string; version: string; lastUpdate: string; retrievedAt: string; page: string; api?: string };
  ayahs: [number, number, string, string][];
}

export interface TranslationIndex {
  source: TranslationFile['source'];
  sha256: string;
  /** Keyed by `surah:ayah`. */
  byAyah: Map<string, { text: string; footnotes: string }>;
}

export function isTranslationFile(value: unknown): value is TranslationFile {
  const v = value as Partial<TranslationFile> | null;
  return !!v && v.format === 'qcm-translation' && v.version === 1 && Array.isArray(v.ayahs) && typeof v.source?.version === 'string';
}

export function buildTranslationIndex(file: TranslationFile, sha256: string): TranslationIndex {
  const byAyah = new Map<string, { text: string; footnotes: string }>();
  for (const [surah, ayah, text, footnotes] of file.ayahs) byAyah.set(`${surah}:${ayah}`, { text, footnotes });
  return { source: file.source, sha256, byAyah };
}

/** How the translation is credited wherever its text is shown. */
export function translationCredit(source: TranslationFile['source']): string {
  return `${source.knownAs ? `${source.knownAs} translation` : source.title}, as published by ${source.name} (${source.key}, version ${source.version})`;
}

export interface Span {
  start: number;
  end: number;
}

/**
 * The verse with everything in square brackets blanked out, letter for
 * position, and folded to plain lower-case letters. Brackets hold either a
 * footnote number or words the translators supplied, which stand for no Arabic
 * word, so neither may ever be matched. Positions are those of the original.
 */
export function searchable(text: string): string {
  let depth = 0;
  let out = '';
  for (const ch of text) {
    if (ch === '[') depth += 1;
    const folded = foldLatin(ch);
    out += depth > 0 ? ' '.repeat(ch.length) : folded.length === ch.length ? folded : ch.toLowerCase();
    if (ch === ']') depth = Math.max(0, depth - 1);
  }
  return out;
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A gloss and the plain inflections of its last word: plural, past, continuous. */
function forms(gloss: string): string[] {
  const words = gloss.split(' ');
  const last = words[words.length - 1];
  const head = words.slice(0, -1);
  const ends = new Set([last, `${last}s`, `${last}es`, `${last}ed`, `${last}d`, `${last}ing`]);
  if (last.endsWith('y')) ends.add(`${last.slice(0, -1)}ies`).add(`${last.slice(0, -1)}ied`);
  if (last.endsWith('e')) ends.add(`${last.slice(0, -1)}ing`);
  return [...ends].map((e) => [...head, e].join(' '));
}

/**
 * Every place in the verse where one of the entry's listed meanings stands,
 * as whole words, outside brackets. Overlapping finds are merged to the longest.
 */
export function findGloss(text: string, meanings: string[]): Span[] {
  const hay = searchable(text);
  const found: Span[] = [];
  for (const gloss of acceptedAnswers(meanings)) {
    if (gloss.length < 2) continue;
    for (const form of forms(gloss)) {
      const pattern = new RegExp(`(?<![a-z0-9])${form.split(' ').map(escape).join('[^a-z0-9\\[\\]]+')}(?![a-z0-9])`, 'g');
      for (const m of hay.matchAll(pattern)) found.push({ start: m.index, end: m.index + m[0].length });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Span[] = [];
  for (const s of found) {
    const prev = merged[merged.length - 1];
    if (prev && s.start < prev.end) prev.end = Math.max(prev.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}

// ---------- An independent word-by-word gloss, as evidence ----------
//
// Where a second source glosses the very word of the ayah, and a word of that
// gloss stands in the verse, a proposal has something behind it besides the
// course's own wording; and where the course's meaning does not appear at all,
// the gloss can point at a place to look. It is evidence for the person
// reviewing, on the machine where proposals are made. It is never an answer,
// never shown in an exercise, and decides nothing by itself.

export interface WordGlosses {
  source: { name: string; sha256: string };
  /** Keyed by `surah:ayah`: the gloss of each word of the ayah, in order. */
  byAyah: Map<string, string[]>;
}

/** How many words the grammar file counts in each ayah, in the order of the text. */
export function wordsPerAyah(grammar: string): [string, number][] {
  const count = new Map<string, number>();
  for (const line of grammar.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab <= 0) continue;
    const [surah, ayah, word] = line.slice(0, tab).split(':');
    const key = `${surah}:${ayah}`;
    count.set(key, Math.max(count.get(key) ?? 0, Number(word)));
  }
  return [...count.entries()];
}

/**
 * The gloss file has one line for each word of the text, in the order of the
 * grammar file. They are dealt out to the ayahs by that file's word counts;
 * a file of any other length is refused, since every gloss after the first
 * difference would sit on the wrong word.
 */
export function buildWordGlosses(text: string, perAyah: [string, number][], source: WordGlosses['source']): WordGlosses {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const total = perAyah.reduce((n, [, words]) => n + words, 0);
  if (lines.length !== total) throw new Error(`The word-by-word file has ${lines.length} glosses for ${total} words.`);
  const byAyah = new Map<string, string[]>();
  let at = 0;
  for (const [key, words] of perAyah) {
    byAyah.set(key, lines.slice(at, at + words));
    at += words;
  }
  return { source, byAyah };
}

/** The independent gloss of one word of an ayah. Null where the ayah's words do not line up with the grammar file's, so that no gloss is ever read off the wrong word. */
export function glossAt(glosses: WordGlosses | null | undefined, ayah: QuranAyah, token: number): string | null {
  const own = glosses?.byAyah.get(`${ayah.surah}:${ayah.ayah}`);
  if (!own || own.length !== ayah.words || !ayah.isWord[token]) return null;
  return own[ayah.isWord.slice(0, token).filter(Boolean).length] ?? null;
}

const LITTLE_WORDS = new Set(['a', 'an', 'the', 'of', 'to', 'and', 'or', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'be', 'is', 'are', 'was', 'were', 'am', 'will', 'shall', 'has', 'have', 'had', 'do', 'does', 'did', 'it', 'its', 'as', 'so', 'not']);

const PRONOUNS = new Set(['we', 'us', 'our', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'they', 'them', 'their', 'me', 'my', 'who', 'whom', 'which', 'what']);

/** A plain English word cut back to what its simple inflections share. */
const stem = (word: string): string => {
  let base = word;
  for (const end of ['ing', 'ies', 'ied', 'es', 'ed', 's']) {
    if (word.length > end.length + 2 && word.endsWith(end)) {
      base = word.slice(0, -end.length);
      break;
    }
  }
  // "believe" and "believed", "make" and "making": the final e comes and goes.
  return base.length > 3 && base.endsWith('e') ? base.slice(0, -1) : base;
};

/**
 * The words of a gloss that carry its meaning. What the glossers put in round
 * brackets was supplied by them, and the little words (a, the, of, is) say
 * nothing about which word of the verse renders the Arabic.
 */
export function contentWords(gloss: string): string[] {
  const outside = gloss.replace(/\([^)]*\)/g, ' ');
  const words = [...new Set(foldLatin(outside).split(/[^a-z0-9']+/).filter((w) => w.length > 1 && !LITTLE_WORDS.has(w)))];
  // "We sent you" is about sending. The pronouns count only when the gloss is nothing else.
  const telling = words.filter((w) => !PRONOUNS.has(w));
  return telling.length > 0 ? telling : words;
}

/** Does any word of these stand, as a whole word, in this part of the verse? */
function sharesWord(text: string, span: Span, words: string[]): boolean {
  const stems = new Set(words.map(stem));
  return foldLatin(text.slice(span.start, span.end)).split(/[^a-z0-9']+/).some((w) => w.length > 1 && stems.has(stem(w)));
}

/** Every place in the verse, outside square brackets, where one of these words stands as a whole word. */
export function findWords(text: string, words: string[]): Span[] {
  if (words.length === 0) return [];
  const stems = new Set(words.map(stem));
  const hay = searchable(text);
  const found: Span[] = [];
  for (const m of hay.matchAll(/[a-z0-9']+/g)) if (m[0].length > 1 && stems.has(stem(m[0]))) found.push({ start: m.index, end: m.index + m[0].length });
  return found;
}

export type CandidateKind = 'unique' | 'ambiguous' | 'divergent';

export interface Candidate {
  id: string;
  vocabId: string;
  /** `quran:surah:ayah`, the id the practice screens use for an ayah of the whole Qur'an. */
  exampleId: string;
  /** Which highlighted word of the ayah, as the practice screens count them. */
  segmentIndex: number;
  /** Position of the word among the ayah's words. */
  token: number;
  kind: CandidateKind;
  /** Where the course meaning stands in the verse: one place, several, or none. */
  spans: Span[];
  /** The independent word-by-word gloss of this word, where one was on the machine that made the proposal. Evidence for the reviewer only. */
  gloss?: string;
  /** Which of `spans` (by position in the list) share a word with that gloss. */
  supported?: number[];
  /** Where a word of that gloss stands in the verse, when the course meaning does not appear there at all. A place to look, no more. */
  suggested?: Span[];
}

export const mappingId = (ayah: Pick<QuranAyah, 'surah' | 'ayah'>, token: number, vocabId: string): string => `${ayah.surah}:${ayah.ayah}:${token}:${vocabId}`;

/**
 * Candidates for one entry: the short ayahs in which it stands as a word of
 * its own, each with the places its course meaning appears in the verse.
 *   unique     the meaning appears once: a proposal a person can confirm at a glance
 *   ambiguous  it appears more than once: a person must say which
 *   divergent  it does not appear: the translators chose other words here
 */
export function candidatesFor(vocab: VocabRow, quran: QuranIndex, translation: TranslationIndex, glosses?: WordGlosses | null): Candidate[] {
  const out: Candidate[] = [];
  // A link to the translation is confirmed word by word. A phrase laid over words is not offered for review: its
  // cards that ask a meaning in an ayah stay practice, as every card does without a confirmed link.
  if (vocab.linkAs === 'over') return out;
  for (const choice of contextChoices(quran, vocab.id)) {
    const [surah, number] = choice.exampleId.slice('quran:'.length).split(':').map(Number);
    const ayah = quran.ayahs.find((a) => a.surah === surah && a.ayah === number);
    const verse = translation.byAyah.get(`${surah}:${number}`);
    if (!ayah || !verse) continue;
    const link = mainLinks(ayah)[choice.segmentIndex];
    const spans = findGloss(verse.text, vocab.meanings);
    const candidate: Candidate = { id: mappingId(ayah, link.token, vocab.id), vocabId: vocab.id, exampleId: choice.exampleId, segmentIndex: choice.segmentIndex, token: link.token, kind: spans.length === 1 ? 'unique' : spans.length > 1 ? 'ambiguous' : 'divergent', spans };
    const gloss = glossAt(glosses, ayah, link.token);
    if (gloss) {
      const words = contentWords(gloss);
      candidate.gloss = gloss;
      candidate.supported = spans.map((span, i) => (sharesWord(verse.text, span, words) ? i : -1)).filter((i) => i >= 0);
      // The course meaning is not in the verse: where a word of the independent gloss is, if it is anywhere.
      if (spans.length === 0) candidate.suggested = findWords(verse.text, words).slice(0, 3);
    }
    out.push(candidate);
  }
  return out;
}

/**
 * The proposals for the whole course as scripts/align-translation.mjs writes
 * them, for the review screen. Positions only. Tied to the exact course, ayah
 * links and translation they were made from; with any other they are ignored.
 */
export interface CandidatesFile {
  format: 'qcm-translation-candidates';
  version: 1;
  sources: { course: { id: string; version: string; sha256: string }; links: { sha256: string }; translation: { key: string; version: string; sha256: string }; wordByWord?: { name: string; sha256: string } | null };
  counts: Record<'entries' | 'withAyah' | 'candidates' | 'unique' | 'ambiguous' | 'divergent' | 'entriesWithUnique', number>;
  candidates: Candidate[];
}

export function isCandidatesFile(value: unknown): value is CandidatesFile {
  const v = value as Partial<CandidatesFile> | null;
  return !!v && v.format === 'qcm-translation-candidates' && v.version === 1 && Array.isArray(v.candidates) && typeof v.sources?.translation?.sha256 === 'string' && typeof v.sources?.course?.sha256 === 'string';
}

/** A person's decision about one candidate. Saved on the device and, once exported, built into the app. */
export interface MappingReview {
  id: string;
  vocabId: string;
  exampleId: string;
  segmentIndex: number;
  token: number;
  status: 'reviewed' | 'rejected';
  english: Span | null;
  reviewedBy: 'owner';
  reviewedAt: string;
  /** The exact translation the span was marked on. A mapping made on another version goes back to review. */
  translationVersion: string;
  translationSha256: string;
  /**
   * The reviewer's judgement when the marked words are not the course's own meaning for the word:
   *   synonym    other words, the same meaning. Used like any confirmed link.
   *   divergent  the translators chose a different wording here. Shown as a note, never asked or scored.
   * Left out when the course meaning itself stands in the marked words.
   */
  glossMatch?: GlossMatch;
  note?: string;
}

/** How the translation's words at a link stand to the course's meaning for the word. */
export type GlossMatch = 'exact' | 'synonym' | 'divergent';

/** Does one of the entry's listed meanings stand inside these words of the verse? */
export function spanHasGloss(text: string, span: Span, meanings: string[]): boolean {
  return findGloss(text, meanings).some((g) => g.start >= span.start && g.end <= span.end);
}

/**
 * exact      the course's meaning stands in the marked words; nothing more needs saying
 * synonym    it does not, and a person said the words mean the same
 * divergent  it does not, and a person said the translators worded it differently, or said nothing:
 *            a link whose wording differs is never taken for the course's meaning on the app's own judgement
 */
export function glossMatchOf(m: MappingReview, meanings: string[], translation: TranslationIndex): GlossMatch {
  const verse = translation.byAyah.get(m.exampleId.slice('quran:'.length));
  if (verse && m.english && spanHasGloss(verse.text, m.english, meanings)) return 'exact';
  return m.glossMatch === 'synonym' ? 'synonym' : 'divergent';
}

export interface MappingsFile {
  format: 'qcm-translation-links';
  version: 1;
  translation: { key: string; version: string; sha256: string };
  mappings: MappingReview[];
}

export function isMappingsFile(value: unknown): value is MappingsFile {
  const v = value as Partial<MappingsFile> | null;
  return !!v && v.format === 'qcm-translation-links' && v.version === 1 && Array.isArray(v.mappings) && typeof v.translation?.sha256 === 'string';
}

/** A confirmed mapping that still belongs to the translation in hand and still points at real text. */
export function usableMapping(m: MappingReview, quran: QuranIndex, translation: TranslationIndex): boolean {
  if (m.status !== 'reviewed' || !m.english || m.translationSha256 !== translation.sha256) return false;
  const [surah, number] = m.exampleId.slice('quran:'.length).split(':').map(Number);
  const verse = translation.byAyah.get(`${surah}:${number}`);
  const ayah = quran.ayahs.find((a) => a.surah === surah && a.ayah === number);
  if (!verse || !ayah) return false;
  const seg = exampleFromAyah(ayah).segments[m.segmentIndex];
  if (!seg || seg.vocabularyId !== m.vocabId) return false;
  // Never inside brackets, never empty, never outside the verse.
  const { start, end } = m.english;
  return start >= 0 && end > start && end <= verse.text.length && searchable(verse.text).slice(start, end).trim().length === verse.text.slice(start, end).trim().length && !/[[\]]/.test(verse.text.slice(start, end));
}

/**
 * Split a verse into the pieces a reader sees: plain text, the translators'
 * bracketed words, and footnote marks. A bracket inside a bracket (a few
 * verses have one) stays part of the outer one.
 */
export function versePieces(text: string): { kind: 'text' | 'supplied' | 'note'; text: string; start: number }[] {
  const out: { kind: 'text' | 'supplied' | 'note'; text: string; start: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '[') {
      if (depth === 0 && i > from) out.push({ kind: 'text', text: text.slice(from, i), start: from });
      if (depth === 0) from = i;
      depth += 1;
    } else if (text[i] === ']' && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        const piece = text.slice(from, i + 1);
        out.push({ kind: /^\[\d+\]$/.test(piece) ? 'note' : 'supplied', text: piece, start: from });
        from = i + 1;
      }
    }
  }
  // An opening bracket never closed is treated as supplied to the end, so nothing in it can be chosen.
  if (from < text.length) out.push({ kind: depth > 0 ? 'supplied' : 'text', text: text.slice(from), start: from });
  return out;
}

/** The footnote a mark refers to, from the verse's footnote text, which reads "[n] ... [m] ...". */
export function footnoteFor(footnotes: string, mark: string): string | null {
  const at = footnotes.indexOf(mark);
  if (at < 0) return null;
  const rest = footnotes.slice(at + mark.length);
  const next = rest.search(/\[\d+\]/);
  return (next >= 0 ? rest.slice(0, next) : rest).trim() || null;
}
