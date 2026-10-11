import type { ExampleRow, ExampleSegment } from './types';

// The whole Qur'an, with each word tied to the course entry it is a form of.
//
// Two files ship with the app: Tanzil's Uthmani text, unchanged, and a links
// file made from it by scripts/link-ayahs.mjs. A link says "this word of this
// ayah is a form of this course entry". Links are made by rule from a
// word-by-word grammar file; nobody has reviewed them, and a link does not say
// the word carries the entry's listed meaning in that ayah.

export const LINK_KIND = { phrase: 0, form: 1, lemma: 2, attached: 3, shared: 4 } as const;

export interface QuranLink {
  /** Index into the ayah's tokens. */
  token: number;
  vocabId: string;
  /** See LINK_KIND. "attached" is a particle written onto the word; "shared" means the course lists this spelling under several entries. */
  kind: number;
}

export interface QuranAyah {
  index: number;
  surah: number;
  ayah: number;
  /** The ayah as shown: Tanzil's text without the basmala it prints before a surah's first ayah. */
  text: string;
  tokens: string[];
  /** Where each token starts in `text`. */
  starts: number[];
  /** False for a token that is only a pause or sajdah sign. */
  isWord: boolean[];
  words: number;
  links: QuranLink[];
}

export interface QuranIndex {
  ayahs: QuranAyah[];
  /** Ayah indexes in which the entry is the word itself (not only an attached particle). */
  byVocab: Map<string, number[]>;
  courseId: string;
  counts: { ayahs: number; ayahsLinked: number; words: number; wordsLinked: number; entries: number; entriesLinked: number };
  textSha256: string;
}

export interface LinksFile {
  format: string;
  version: number;
  sources: { course: { id: string }; text: { sha256: string } };
  counts: QuranIndex['counts'];
  vocab: string[];
  ayahs: [number, [number, number, number][]][];
}

/** A token that is only a pause or sajdah sign, not a word. */
export const MARK_ONLY = /^[ۖ-۞۩]+$/;
export const QURAN_EXAMPLE_PREFIX = 'quran:';

export function isLinksFile(value: unknown): value is LinksFile {
  const v = value as Partial<LinksFile> | null;
  return !!v && v.format === 'qcm-ayah-links' && v.version === 1 && Array.isArray(v.vocab) && Array.isArray(v.ayahs) && typeof v.sources?.text?.sha256 === 'string';
}

/** Put the text and its links together. Throws if they do not belong to each other. */
export function buildQuranIndex(textFile: string, links: LinksFile): QuranIndex {
  const lines = textFile.split('\n').filter((l) => l && !l.startsWith('#'));
  if (lines.length !== links.ayahs.length) throw new Error(`The Qur'an text has ${lines.length} ayahs but the links file describes ${links.ayahs.length}.`);
  const byVocab = new Map<string, number[]>();
  const ayahs = lines.map((line, index): QuranAyah => {
    const first = line.indexOf('|');
    const second = line.indexOf('|', first + 1);
    const [skip, rawLinks] = links.ayahs[index];
    const tokens = line.slice(second + 1).split(' ').slice(skip);
    const starts: number[] = [];
    let at = 0;
    for (const t of tokens) {
      starts.push(at);
      at += t.length + 1;
    }
    const isWord = tokens.map((t) => !MARK_ONLY.test(t));
    const ayahLinks: QuranLink[] = [];
    for (const [token, vocabIndex, kind] of rawLinks) {
      const vocabId = links.vocab[vocabIndex];
      const local = token - skip;
      if (!vocabId || local < 0 || local >= tokens.length) throw new Error(`A link in ayah ${index + 1} points outside the ayah.`);
      ayahLinks.push({ token: local, vocabId, kind });
      if (kind !== LINK_KIND.attached) {
        const list = byVocab.get(vocabId);
        if (!list) byVocab.set(vocabId, [index]);
        else if (list[list.length - 1] !== index) list.push(index);
      }
    }
    return { index, surah: Number(line.slice(0, first)), ayah: Number(line.slice(first + 1, second)), text: tokens.join(' '), tokens, starts, isWord, words: isWord.filter(Boolean).length, links: ayahLinks };
  });
  return { ayahs, byVocab, courseId: links.sources.course.id, counts: links.counts, textSha256: links.sources.text.sha256 };
}

export const quranExampleId = (a: Pick<QuranAyah, 'surah' | 'ayah'>): string => `${QURAN_EXAMPLE_PREFIX}${a.surah}:${a.ayah}`;

export function ayahByExampleId(index: QuranIndex, id: string): QuranAyah | undefined {
  if (!id.startsWith(QURAN_EXAMPLE_PREFIX)) return undefined;
  const [s, a] = id.slice(QURAN_EXAMPLE_PREFIX.length).split(':').map(Number);
  // Ayahs are in order, so a surah's ayahs are contiguous; a scan is cheap and has no table to keep.
  return index.ayahs.find((y) => y.surah === s && y.ayah === a);
}

/** Links that stand for the word itself, in a fixed order, so a position in this list can be stored in a session. */
export function mainLinks(a: QuranAyah): QuranLink[] {
  return a.links.filter((l) => l.kind !== LINK_KIND.attached);
}

/**
 * The course entries written onto a word as attached particles ("and", "in",
 * "for" and the like), for the word a practice card points at. Empty for one
 * of the course's own examples, which carry no such links.
 */
export function attachedAt(index: QuranIndex | null | undefined, exampleId: string, segmentIndex: number): string[] {
  const ayah = index ? ayahByExampleId(index, exampleId) : undefined;
  const main = ayah ? mainLinks(ayah)[segmentIndex] : undefined;
  if (!ayah || !main) return [];
  return [...new Set(ayah.links.filter((l) => l.kind === LINK_KIND.attached && l.token === main.token).map((l) => l.vocabId))];
}

const LINK_NOTE = 'Matched by rule from a word-by-word grammar file. Not reviewed by a person.';

/** The ayah in the shape the practice screens already understand. One segment per word-to-entry link. */
export function exampleFromAyah(a: QuranAyah): ExampleRow {
  const segments: ExampleSegment[] = mainLinks(a).map((l) => ({
    text: a.tokens[l.token],
    at: a.starts[l.token],
    vocabularyId: l.vocabId,
    // A spelling the course lists under several entries cannot be asked as one meaning.
    occurrences: l.kind === LINK_KIND.shared ? 2 : 1,
    linkStatus: 'source-provided',
    linkNotes: [LINK_NOTE],
  }));
  return {
    id: quranExampleId(a),
    surah: a.surah,
    ayah: a.ayah,
    arabicText: a.text,
    translation: null,
    segments,
    sourceRef: { sourceId: 'tanzil-uthmani', label: 'Tanzil Quran Text (Uthmani)' },
    inheritedVerified: false,
    status: 'source-checked',
    evidence: [],
    rev: 1,
  };
}

const MAX_CONTEXT_WORDS = 22;
const CONTEXT_POOL = 10;

/**
 * Ayahs in which an entry can be asked in context: the entry is the word
 * itself, alone under that spelling, and the ayah is short enough to read on a
 * phone. The shortest few are returned so practice varies without drifting
 * into very long ayahs.
 */
export function contextChoices(index: QuranIndex, vocabId: string): { exampleId: string; segmentIndex: number; words: number }[] {
  const out: { exampleId: string; segmentIndex: number; words: number }[] = [];
  for (const i of index.byVocab.get(vocabId) ?? []) {
    const a = index.ayahs[i];
    if (a.words > MAX_CONTEXT_WORDS) continue;
    const links = mainLinks(a);
    const matches = links.map((l, n) => ({ l, n })).filter((x) => x.l.vocabId === vocabId && x.l.kind !== LINK_KIND.shared);
    // The entry twice in one ayah would leave the learner unsure which word is meant; phrases are several tokens of one link, so they are kept.
    const tokens = new Set(matches.map((m) => m.l.token));
    if (matches.length === 0 || (tokens.size > 1 && matches[0].l.kind !== LINK_KIND.phrase)) continue;
    out.push({ exampleId: quranExampleId(a), segmentIndex: matches[0].n, words: a.words });
  }
  return out.sort((x, y) => x.words - y.words || x.exampleId.localeCompare(y.exampleId)).slice(0, CONTEXT_POOL);
}

export interface AyahReading {
  ayah: QuranAyah;
  /** Word tokens the learner can read: the word itself is a course entry they have started. */
  readable: number;
  /** For each token with something known on it: the entries known there, the word's own first. */
  known: Map<number, string[]>;
}

/** What the learner can read in one ayah. `knows` is "has started this entry, and the entry is usable". */
export function readAyah(a: QuranAyah, knows: (vocabId: string) => boolean): AyahReading {
  const known = new Map<number, string[]>();
  const readableTokens = new Set<number>();
  for (const l of a.links) {
    if (!knows(l.vocabId)) continue;
    const list = known.get(l.token) ?? [];
    if (l.kind === LINK_KIND.attached) list.push(l.vocabId);
    else {
      list.unshift(l.vocabId);
      readableTokens.add(l.token);
    }
    known.set(l.token, list);
  }
  return { ayah: a, readable: readableTokens.size, known };
}

export interface QuranOverview {
  /** Ayahs with at least one readable word, the most readable first. */
  open: AyahReading[];
  total: number;
  /** Ayahs in which every word is readable. */
  all: number;
  /** Ayahs in which at least half the words are readable. */
  half: number;
  /** Readable words across the whole text. */
  readableWords: number;
  words: number;
}

export function quranOverview(index: QuranIndex, knows: (vocabId: string) => boolean): QuranOverview {
  const open: AyahReading[] = [];
  let all = 0;
  let half = 0;
  let readableWords = 0;
  let words = 0;
  // Only entries the learner knows can make an ayah readable, so start from those.
  const touched = new Set<number>();
  for (const [vocabId, list] of index.byVocab) if (knows(vocabId)) for (const i of list) touched.add(i);
  for (const a of index.ayahs) {
    words += a.words;
    if (!touched.has(a.index)) continue;
    const r = readAyah(a, knows);
    if (r.readable === 0) continue;
    open.push(r);
    readableWords += r.readable;
    if (r.readable === a.words) all += 1;
    if (r.readable * 2 >= a.words) half += 1;
  }
  open.sort((x, y) => y.readable / y.ayah.words - x.readable / x.ayah.words || y.readable - x.readable || x.ayah.index - y.ayah.index);
  return { open, total: index.ayahs.length, all, half, readableWords, words };
}
