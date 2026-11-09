import { isVocabEligible } from './content';
import { stageOf } from './mastery';
import type { MasteryPolicy } from './scheduler';
import type { ExampleRow, ExampleSegment, ScheduleRow, VocabRow } from './types';

// The whole Qur'an, with each word tied to the course entry it is a form of.
//
// Two files ship with the app: Tanzil's Uthmani text, unchanged, and a links
// file made from it by scripts/link-ayahs.mjs. A link says "this word of this
// ayah is a form of this course entry". Links are made by rule from a
// word-by-word grammar file; nobody has reviewed them, and a link does not say
// the word carries the entry's listed meaning in that ayah.

// "over" (from 2026.11.09-1): a common phrase laid over its words, each of which keeps its own link. It is never a
// word's link: it is left out of the words' links, their positions and every count of linked words.
export const LINK_KIND = { phrase: 0, form: 1, lemma: 2, attached: 3, shared: 4, over: 5 } as const;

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
  counts: LinkCounts;
  textSha256: string;
}

/**
 * The counts the links file carries. The first block is what the linker itself
 * worked on. The second (added after 0.10.0) is stated over the whole text as the app
 * shows it, which is the denominator every screen uses; see CorpusCoverage.
 */
export interface LinkCounts {
  ayahs: number;
  ayahsLinked: number;
  /** Words of the ayahs the linker could compare with the grammar file. Ayahs it had to leave out are not in this number. */
  words: number;
  /** Of those, words with any link, an attached particle included. */
  wordsLinked: number;
  entries: number;
  entriesLinked: number;
  ayahsSkipped?: number;
  wordsSkipped?: number;
  wordsLeftAmbiguous?: number;
  /** Every word of the text as shown: all ayahs, pause and prostration signs left out, the basmala printed before a surah's first ayah left out. */
  textWords?: number;
  /** Words of the ayahs the linker left out whole. They are in `textWords` and can never be linked. */
  textWordsInSkippedAyahs?: number;
  /** Words that are themselves a form of a course entry. Each word once, however many entries it is linked to. */
  textWordsWholeLinked?: number;
  /** Words with any link: the word itself, or only a particle written onto it. Each word once. */
  textWordsAnyLinked?: number;
  /** Ayahs with at least one word that is itself a form of a course entry, and ayahs where every word is. */
  ayahsWholeLinked?: number;
  ayahsEveryWordLinked?: number;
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
  return a.links.filter((l) => l.kind !== LINK_KIND.attached && l.kind !== LINK_KIND.over);
}

export interface PhraseSpan {
  vocabId: string;
  /** The first token of the run, and how many tokens it covers (a pause sign inside it included). */
  token: number;
  length: number;
}

/** The phrases laid over an ayah's words: one run of tokens for each place a phrase stands, in reading order. */
export function phraseSpans(a: QuranAyah): PhraseSpan[] {
  const out: PhraseSpan[] = [];
  const open = new Map<string, PhraseSpan>();
  for (const l of a.links) {
    if (l.kind !== LINK_KIND.over) continue;
    const run = open.get(l.vocabId);
    // The next word of the run: the token after it, or the one after a pause sign.
    const end = run ? run.token + run.length : -1;
    if (run && (l.token === end || (l.token === end + 1 && !a.isWord[end]))) run.length = l.token - run.token + 1;
    else {
      const next = { vocabId: l.vocabId, token: l.token, length: 1 };
      open.set(l.vocabId, next);
      out.push(next);
    }
  }
  return out.sort((x, y) => x.token - y.token || y.length - x.length || x.vocabId.localeCompare(y.vocabId));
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
const PHRASE_NOTE = 'A common phrase, matched by rule word by word from a grammar file. Not reviewed by a person.';

/**
 * The ayah in the shape the practice screens already understand. One segment per word-to-entry link, then one per
 * phrase laid over the words: after them, so that a word's position never changes.
 */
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
  for (const p of phraseSpans(a)) {
    segments.push({
      text: a.tokens.slice(p.token, p.token + p.length).join(' '),
      at: a.starts[p.token],
      vocabularyId: p.vocabId,
      occurrences: 1,
      linkStatus: 'source-provided',
      linkNotes: [PHRASE_NOTE],
      over: true,
    });
  }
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
    const spans = phraseSpans(a);
    if (spans.some((p) => p.vocabId === vocabId)) {
      // A phrase laid over the words: its segment comes after the words' own. Once in the ayah, or not asked there.
      const mine = spans.filter((p) => p.vocabId === vocabId);
      if (mine.length === 1) out.push({ exampleId: quranExampleId(a), segmentIndex: mainLinks(a).length + spans.indexOf(mine[0]), words: a.words });
      continue;
    }
    const links = mainLinks(a);
    const matches = links.map((l, n) => ({ l, n })).filter((x) => x.l.vocabId === vocabId && x.l.kind !== LINK_KIND.shared);
    // The entry twice in one ayah would leave the learner unsure which word is meant; phrases are several tokens of one link, so they are kept.
    const tokens = new Set(matches.map((m) => m.l.token));
    if (matches.length === 0 || (tokens.size > 1 && matches[0].l.kind !== LINK_KIND.phrase)) continue;
    out.push({ exampleId: quranExampleId(a), segmentIndex: matches[0].n, words: a.words });
  }
  return out.sort((x, y) => x.words - y.words || x.exampleId.localeCompare(y.exampleId)).slice(0, CONTEXT_POOL);
}

// What follows speaks of "linked" words, never "known" or "understood" ones.
// A link ties a written form to a course entry. Which entries count is the
// caller's choice (`knows`): the entries the learner has started, or only
// those they have recalled after a gap. Neither says the learner understands
// the word where it stands.

export interface AyahReading {
  ayah: QuranAyah;
  /** Words that are themselves a form of an entry in the chosen set. Each word once. */
  readable: number;
  /** Words where only a particle written onto them is in the chosen set; the word itself is not. Never counted in `readable`. */
  attachedOnly: number;
  /** For each token with something of the chosen set on it: those entries, the word's own first. */
  known: Map<number, string[]>;
}

/** The links of one ayah to a chosen set of entries. `knows` says which entries are in the set; it should leave out entries that are held back. */
export function readAyah(a: QuranAyah, knows: (vocabId: string) => boolean): AyahReading {
  const known = new Map<number, string[]>();
  const readableTokens = new Set<number>();
  const anyTokens = new Set<number>();
  for (const l of a.links) {
    // A phrase is read through its words; it adds no word of its own.
    if (l.kind === LINK_KIND.over || !knows(l.vocabId)) continue;
    const list = known.get(l.token) ?? [];
    if (a.isWord[l.token]) anyTokens.add(l.token);
    if (l.kind === LINK_KIND.attached) list.push(l.vocabId);
    else {
      list.unshift(l.vocabId);
      readableTokens.add(l.token);
    }
    known.set(l.token, list);
  }
  return { ayah: a, readable: readableTokens.size, attachedOnly: [...anyTokens].filter((t) => !readableTokens.has(t)).length, known };
}

export interface QuranOverview {
  /** Ayahs with at least one readable word, the most readable first. */
  open: AyahReading[];
  total: number;
  /** Ayahs in which every word is readable. */
  all: number;
  /** Ayahs in which at least half the words are readable. */
  half: number;
  /** Words across the whole text that are themselves a form of an entry in the chosen set. */
  readableWords: number;
  /** Words where only a particle written onto them is in the chosen set. Not in `readableWords`. */
  attachedOnlyWords: number;
  /** Every word of the text as shown: the one denominator. See CorpusCoverage. */
  words: number;
}

export function quranOverview(index: QuranIndex, knows: (vocabId: string) => boolean): QuranOverview {
  const open: AyahReading[] = [];
  let all = 0;
  let half = 0;
  let readableWords = 0;
  let attachedOnlyWords = 0;
  let words = 0;
  // An ayah is listed when a word of it is itself in the chosen set. Particles written onto other words are counted wherever they stand.
  const anyKnown = index.ayahs.length > 0 && [...new Set(index.ayahs.flatMap((a) => a.links.map((l) => l.vocabId)))].some(knows);
  for (const a of index.ayahs) {
    words += a.words;
    if (!anyKnown || a.links.length === 0) continue;
    const r = readAyah(a, knows);
    attachedOnlyWords += r.attachedOnly;
    if (r.readable === 0) continue;
    open.push(r);
    readableWords += r.readable;
    if (r.readable === a.words) all += 1;
    if (r.readable * 2 >= a.words) half += 1;
  }
  open.sort((x, y) => y.readable / y.ayah.words - x.readable / x.ayah.words || y.readable - x.readable || x.ayah.index - y.ayah.index);
  return { open, total: index.ayahs.length, all, half, readableWords, attachedOnlyWords, words };
}

/**
 * How much of the text is linked to a set of course entries, under one stated
 * definition that every screen and the links file's own counts use.
 *
 * Denominator: every word of Tanzil's Uthmani text as the app shows it. All
 * 6,236 ayahs are in it, including the few the linker could not compare with
 * the grammar file and so left without links. Pause and prostration signs are
 * not words. The basmala printed before a surah's first ayah is not counted.
 *
 * Numerators: a word is counted once, however many entries it is linked to.
 * `wholeLinked` are words that are themselves a form of an entry. `anyLinked`
 * adds words where only a particle written onto them ("and", "in", "for") is
 * an entry: knowing the particle does not give the word.
 *
 * It measures links between written forms, made by rule and reviewed by
 * nobody. It is not a share of the Qur'an that anyone understands.
 */
export interface CorpusCoverage {
  ayahs: number;
  words: number;
  wholeLinked: number;
  anyLinked: number;
  ayahsWholeLinked: number;
  ayahsEveryWordLinked: number;
  /** Words in ayahs that carry no link at all to any entry, in or out of the set. */
  wordsInUnlinkedAyahs: number;
}

export function corpusCoverage(index: QuranIndex, inSet: (vocabId: string) => boolean = () => true): CorpusCoverage {
  const out: CorpusCoverage = { ayahs: index.ayahs.length, words: 0, wholeLinked: 0, anyLinked: 0, ayahsWholeLinked: 0, ayahsEveryWordLinked: 0, wordsInUnlinkedAyahs: 0 };
  for (const a of index.ayahs) {
    out.words += a.words;
    if (a.links.length === 0) {
      out.wordsInUnlinkedAyahs += a.words;
      continue;
    }
    const r = readAyah(a, inSet);
    out.wholeLinked += r.readable;
    out.anyLinked += r.readable + r.attachedOnly;
    if (r.readable > 0) out.ayahsWholeLinked += 1;
    if (r.readable === a.words) out.ayahsEveryWordLinked += 1;
  }
  return out;
}

/**
 * The entries whose forms are lit by default: usable, and started. An entry is
 * started from its first recall answer, right or wrong. Started is not
 * remembered. An entry that has only been read or chosen from options is not
 * started, and is never lit.
 */
export function startedSet(vocabById: Map<string, VocabRow>, recallByVocab: Map<string, ScheduleRow>): (vocabId: string) => boolean {
  return (id) => {
    const v = vocabById.get(id);
    return !!v && isVocabEligible(v) && recallByVocab.has(id);
  };
}

/**
 * The narrower set: usable entries recalled unaided on a later day, and not
 * since missed or left well past their review date. Read from the entry's
 * record as it stands at `now`, never from the day it was first met, so an
 * entry leaves the set when it lapses.
 */
export function heldSet(vocabById: Map<string, VocabRow>, recallByVocab: Map<string, ScheduleRow>, now: Date, tz: string, policy: MasteryPolicy): (vocabId: string) => boolean {
  return (id) => {
    const v = vocabById.get(id);
    if (!v || !isVocabEligible(v)) return false;
    const stage = stageOf(recallByVocab.get(id), now, tz, policy);
    return stage === 'strengthening' || stage === 'maintaining';
  };
}
