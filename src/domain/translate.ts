import { sameLetters } from '@/lib/arabic-match';
import { hashString, shuffled } from '@/lib/random';
import { pickDistractors } from './cards';
import { isExampleEligible, isVocabEligible } from './content';
import { itemShape } from './formats';
import { PATH } from './path-config';
import type { CourseData } from './planner';
import { exampleFromAyah, MARK_ONLY, quranExampleId, readAyah } from './quran';
import type { AyahCard, AyahTarget, EventRow, ExampleRow, Format, ItemReason, SessionItem, SettingsRow, VocabRow } from './types';

// Translating whole ayahs (owner, 2026-10-12).
//
// One card is one ayah. Two directions:
//   ar   the ayah is shown plain. The learner taps each word they have studied
//        and gives its meaning. A studied word they did not tap is a miss.
//   en   the verse of the translation is shown, and the ayah with every studied
//        word left out. The learner fills each gap.
//
// "Studied" is any form of an entry the learner has met. The links from the
// text to the course were made by rule and reviewed by nobody, so the standing
// rule holds here too: an answer moves a schedule only where a person has
// confirmed that the word carries the entry's meaning in that ayah. Every
// other answer is saved as practice, and the card says so.
//
// Each word asked is saved as an answer of its own, under the way it was
// answered (formats.ts). Nothing about a card is stored outside those answers.

export interface AyahToken {
  text: string;
  start: number;
  /** False for a pause or prostration sign. */
  word: boolean;
}

/** The words of an ayah as written, with where each starts. The text itself is never changed. */
export function tokensOf(text: string): AyahToken[] {
  const out: AyahToken[] = [];
  let at = 0;
  for (const t of text.split(' ')) {
    if (t) out.push({ text: t, start: at, word: !MARK_ONLY.test(t) });
    at += t.length + 1;
  }
  return out;
}

/** The target, if any, that this token belongs to. */
export function targetAt(targets: AyahTarget[], token: AyahToken): number {
  return targets.findIndex((t) => token.start < t.at + t.length && token.start + token.text.length > t.at);
}

/** The target's words exactly as they stand in the ayah. */
export const targetText = (example: Pick<ExampleRow, 'arabicText'>, t: AyahTarget): string => example.arabicText.slice(t.at, t.at + t.length);

/** Which way a saved answer of a whole-ayah card went, and which card it belonged to. */
export function ayahCardKey(e: Pick<EventRow, 'exampleId' | 'skill' | 'vocabId'>): string {
  return e.exampleId ? `${e.exampleId}|${e.skill === 'produce' ? 'en' : 'ar'}` : `w|${e.vocabId}`;
}

export interface Candidate {
  example: ExampleRow;
  targets: AyahTarget[];
  /** Words of the ayah, signs left out. */
  words: number;
  /** Of those, words that belong to a target. */
  covered: number;
}

export interface TranslatorInput {
  course: CourseData;
  /** Has the learner met this entry? */
  knows: (vocabId: string) => boolean;
  /** Does this copy of the app hold a verse of the translation for this ayah? */
  hasVerse: (exampleId: string) => boolean;
  settings: Pick<SettingsRow, 'recallInput' | 'arabicInput'>;
  seed: string;
}

export type Translator = ReturnType<typeof translator>;

export function translator(input: TranslatorInput) {
  const { course, seed } = input;
  const byId = new Map(course.vocab.map((v) => [v.id, v]));
  const usable = (id: string): VocabRow | undefined => {
    const v = byId.get(id);
    return v && isVocabEligible(v) ? v : undefined;
  };
  const knows = (id: string) => !!usable(id) && input.knows(id);
  // The same rule as contextReviewed in cards.ts, with the course's own examples looked up once: thousands of ayahs pass through here.
  const own = new Map(course.examples.map((e) => [e.id, e]));
  const confirmed = (exampleId: string, segmentIndex: number, vocabId: string): boolean =>
    !!course.reviewedLinks?.has(`${exampleId}|${vocabId}`) || own.get(exampleId)?.segments[segmentIndex]?.linkStatus === 'source-checked';

  /**
   * The words of an ayah that are forms of entries the learner has met, in
   * reading order. A spelling the course lists under several entries is one
   * target that accepts any of their meanings and is always practice: which
   * entry stands there is not something the links say. The tokens of a phrase
   * are one target.
   */
  const targetsOf = (example: ExampleRow): AyahTarget[] => {
    const raw: (AyahTarget & { segment: number; ambiguous: boolean })[] = [];
    example.segments.forEach((s, i) => {
      if (s.linkStatus !== 'source-provided' && s.linkStatus !== 'source-checked') return;
      if (!usable(s.vocabularyId)) return;
      // A phrase laid over its words is a target only once it has been met; then it stands for its words.
      if (s.over && !knows(s.vocabularyId)) return;
      const at = s.at ?? example.arabicText.indexOf(s.text);
      if (at < 0) return;
      raw.push({ at, length: s.text.length, vocabId: s.vocabularyId, practice: true, segment: i, ambiguous: s.occurrences !== 1 });
    });
    // The longer of two targets starting together first: a phrase before the first of its words.
    raw.sort((a, b) => a.at - b.at || b.length - a.length || a.segment - b.segment);
    const out: (AyahTarget & { segment: number; ambiguous: boolean })[] = [];
    for (const r of raw) {
      const last = out[out.length - 1];
      if (last && r.at === last.at && r.length === last.length) {
        // The same word under another entry.
        if (r.vocabId !== last.vocabId) last.shared = [...(last.shared ?? []), r.vocabId];
        last.ambiguous = true;
      } else if (last && r.vocabId === last.vocabId && r.at === last.at + last.length + 1 && !last.shared) {
        // The next word of a phrase.
        last.length = r.at + r.length - last.at;
      } else if (!last || r.at >= last.at + last.length) out.push({ ...r });
    }
    const done: AyahTarget[] = [];
    for (const t of out) {
      const ids = [t.vocabId, ...(t.shared ?? [])];
      const met = ids.find(knows);
      if (!met) continue;
      const others = ids.filter((id) => id !== met);
      const practice = t.ambiguous || !confirmed(example.id, t.segment, met);
      done.push({ at: t.at, length: t.length, vocabId: met, practice, ...(others.length > 0 ? { shared: others } : {}) });
    }
    return done;
  };

  const measure = (example: ExampleRow, targets: AyahTarget[]): Candidate => {
    const tokens = tokensOf(example.arabicText).filter((t) => t.word);
    return { example, targets, words: tokens.length, covered: tokens.filter((t) => targetAt(targets, t) >= 0).length };
  };

  /** Every ayah that could be a card: short enough to read on a phone, with at least one studied word. */
  const candidates = (): Candidate[] => {
    const { minWords, maxWords } = PATH.translate;
    const out: Candidate[] = [];
    const add = (example: ExampleRow) => {
      const targets = targetsOf(example);
      if (targets.length === 0) return;
      const c = measure(example, targets);
      if (c.words >= minWords && c.words <= maxWords) out.push(c);
    };
    if (course.quran) {
      for (const a of course.quran.ayahs) {
        if (a.words < minWords || a.words > maxWords || a.links.length === 0) continue;
        if (readAyah(a, knows).readable === 0) continue;
        add(exampleFromAyah(a));
      }
    } else {
      const seen = new Set<string>();
      for (const e of course.examples) {
        if (!isExampleEligible(e) || seen.has(e.arabicText)) continue;
        seen.add(e.arabicText);
        add(e);
      }
    }
    return out;
  };

  /** A word of the Qur'an text that is a form of this entry, for a wrong choice that looks like the right one. */
  const formOf = (id: string): string | null => {
    const v = byId.get(id);
    if (!v) return null;
    if (v.linkAs === 'over') return v.arabic.normalize('NFC');
    const first = course.quran?.byVocab.get(id)?.[0];
    const ayah = first !== undefined ? course.quran?.ayahs[first] : undefined;
    const link = ayah?.links.find((l) => l.vocabId === id);
    return ayah && link ? ayah.tokens[link.token] : v.arabic.normalize('NFC');
  };

  /** One ayah as a card. */
  const card = (c: Candidate, from: AyahCard['from'], reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem => {
    const { example } = c;
    const targets = c.targets.map((t, n): AyahTarget => {
      const v = byId.get(t.vocabId) as VocabRow;
      const own = `${seed}:${example.id}:${n}`;
      if (from === 'ar') {
        const wrong = pickDistractors(course, v, own, 'meaning', 3).filter((id) => !(t.shared ?? []).includes(id));
        return { ...t, meanings: shuffled([t.vocabId, ...wrong], `${own}:order`) };
      }
      const right = targetText(example, t);
      const forms: string[] = [];
      const offer = (text: string | null) => {
        if (text && forms.length < 3 && !sameLetters(text, right) && !forms.some((f) => sameLetters(f, text))) forms.push(text);
      };
      // The other gaps of the same ayah first: they are in the same hand and all plausible here.
      for (const o of shuffled(c.targets.filter((x) => x !== t), `${own}:near`)) offer(targetText(example, o));
      for (const id of pickDistractors(course, v, own, 'arabic', 6)) offer(formOf(id));
      return { ...t, forms: shuffled([right, ...forms], `${own}:order`) };
    });
    const base: Format = from === 'ar' ? (input.settings.recallInput === 'self' ? 'ayah-self' : 'ayah-typed') : input.settings.arabicInput === 'select' ? 'ayah-fill-chosen' : 'ayah-fill';
    return {
      key: '',
      ...itemShape(targets[0].vocabId, base),
      reason,
      state: 'pending',
      exampleId: example.id,
      group: [...new Set(targets.map((t) => t.vocabId))],
      ayahCard: { from, targets },
      ...(targets.every((t) => t.practice) ? { practiceOnly: true } : {}),
      ...tags,
    };
  };

  const share = (c: Candidate) => c.covered / c.words;
  const tie = (c: Candidate) => hashString(`${seed}:${c.example.id}`);
  /** The most studied words first; among equals, the ayah with more of them; then an order that changes with the seed. */
  const byShare = (a: Candidate, b: Candidate) => share(b) - share(a) || b.covered - a.covered || tie(a) - tie(b);

  /**
   * Ayahs for a step: each holds at least one of the step's words, and ayahs
   * that bring in a step word not yet covered come first. Among those, the
   * ayahs with the largest share of studied words.
   */
  const forStep = (pool: Candidate[], stepWords: string[], count: number, exclude: Set<string>): Candidate[] => {
    const step = new Set(stepWords);
    const own = (c: Candidate) => [...new Set(c.targets.map((t) => t.vocabId).filter((id) => step.has(id)))];
    let left = pool.filter((c) => own(c).length > 0 && !exclude.has(c.example.id)).sort(byShare);
    const covered = new Set<string>();
    const texts = new Set<string>();
    const out: Candidate[] = [];
    while (out.length < count && left.length > 0) {
      const fresh = (c: Candidate) => own(c).filter((id) => !covered.has(id)).length;
      // `left` is already in share order, so the first of the best is the one wanted.
      const best = left.reduce((b, c) => (fresh(c) > fresh(b) ? c : b), left[0]);
      left = left.filter((c) => c !== best);
      if (texts.has(best.example.arabicText)) continue;
      texts.add(best.example.arabicText);
      own(best).forEach((id) => covered.add(id));
      out.push(best);
    }
    return out;
  };

  /** Ayahs for the Translate section: the largest share of studied words first, ayahs not yet translated before any that were. */
  const forSection = (pool: Candidate[], count: number, done: Set<string>): Candidate[] => {
    const texts = new Set<string>();
    const out: Candidate[] = [];
    for (const c of [...pool.filter((x) => !done.has(x.example.id)).sort(byShare), ...pool.filter((x) => done.has(x.example.id)).sort(byShare)]) {
      if (out.length >= count) break;
      if (texts.has(c.example.arabicText)) continue;
      texts.add(c.example.arabicText);
      out.push(c);
    }
    return out;
  };

  return { targetsOf, candidates, card, forStep, forSection, hasVerse: input.hasVerse };
}

/** How far a step's translating stage has got, read from its answers. */
export interface TranslateProgress {
  /** Whole-ayah cards answered, each ayah once per direction. */
  done: number;
  /** How many the stage was built with; null before its first answer. */
  size: number | null;
  ar: number;
  en: number;
  /** The ayahs already used, so the stage does not show one twice. */
  ayahs: Set<string>;
  complete: boolean;
}

/** `events` are the answers tagged with the translating stage of one step. */
export function translateProgress(events: EventRow[]): TranslateProgress {
  const keys = new Set<string>();
  const ayahs = new Set<string>();
  let size: number | null = null;
  for (const e of events) {
    keys.add(ayahCardKey(e));
    if (e.exampleId) ayahs.add(e.exampleId);
    if (e.runSize && (size === null || e.runSize < size)) size = e.runSize;
  }
  const en = [...keys].filter((k) => k.endsWith('|en')).length;
  return { done: keys.size, size, ar: keys.size - en, en, ayahs, complete: size !== null && keys.size >= size };
}

export interface TranslateSessionInput {
  translate: Translator;
  /** Which way: both, or one only. English to Arabic is left out for any ayah this copy has no verse for. */
  ways: 'both' | 'ar' | 'en';
  count: number;
  /** Ayahs translated before, in any session. */
  done: Set<string>;
  tags: Partial<SessionItem>;
  /** Only these ayahs (example ids), when given: the repeated ayahs, say. */
  only?: Set<string>;
}

/** The cards of a Translate section session. Empty when nothing the learner has met stands in a usable ayah. */
export function buildTranslateSession(input: TranslateSessionInput): SessionItem[] {
  const { translate, ways, count } = input;
  const pool = translate.candidates().filter((c) => (ways !== 'en' || translate.hasVerse(quranExampleId(c.example))) && (!input.only || input.only.has(c.example.id)));
  const picked = translate.forSection(pool, count, input.done);
  return picked.map((c, i) => {
    const en = ways === 'en' || (ways === 'both' && i % 2 === 1 && translate.hasVerse(quranExampleId(c.example)));
    return translate.card(c, en ? 'en' : 'ar', 'extra', input.tags);
  });
}
