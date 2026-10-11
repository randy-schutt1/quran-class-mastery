import { baseLetters } from '@/lib/arabic';
import { shuffled } from '@/lib/random';
import { isVocabEligible, usableSegmentIndex } from './content';
import { itemShape } from './formats';
import { meaningsOverlap } from './grading';
import type { CourseData } from './planner';
import { ayahByExampleId, contextChoices, exampleFromAyah, quranExampleId } from './quran';
import type { ExampleRow, Format, ItemReason, SessionItem, VocabRow } from './types';

// The cards themselves: what a question about a word offers, and which other
// entries may stand beside it. Everything that keeps a question to one right
// answer lives here, so that every session is built by the same rules.

/**
 * Has a person confirmed that this word in this ayah is the course entry, in
 * its listed sense? The course's own example links count once the owner has
 * approved them. Links made by rule across the Qur'an say only that the word
 * is a form of the entry, so a meaning question on one of them is practice.
 */
export function contextReviewed(course: CourseData, option: ContextOption, vocabId: string): boolean {
  if (course.reviewedLinks?.has(`${option.exampleId}|${vocabId}`)) return true;
  return course.examples.find((e) => e.id === option.exampleId)?.segments[option.segmentIndex]?.linkStatus === 'source-checked';
}

/** Entries that share this entry's exact spelling (the prompt alone cannot tell them apart). */
export function sameSpelling(vocab: VocabRow[], v: VocabRow): VocabRow[] {
  return vocab.filter((o) => o.id !== v.id && !o.retired && o.arabic.normalize('NFC') === v.arabic.normalize('NFC'));
}

/** Entries with the same consonant letters: easy to confuse, useful to contrast. */
export function lookAlikes(vocab: VocabRow[], v: VocabRow): VocabRow[] {
  const letters = baseLetters(v.arabic);
  if (!letters) return [];
  return vocab.filter((o) => o.id !== v.id && !o.retired && baseLetters(o.arabic) === letters);
}

/** One key per written form: entries that share it cannot be told apart by the Arabic alone. */
export const spellingKey = (v: Pick<VocabRow, 'arabic'>): string => v.arabic.normalize('NFC');

/**
 * Plausible wrong choices that cannot also be right. A choice is left out if
 * its meaning is one the course lists for the target's spelling (under the
 * target or under an entry spelled the same), or if it is written with the
 * target's letters. So neither direction can offer two acceptable answers.
 */
export function pickDistractors(course: CourseData, target: VocabRow, seed: string, mode: 'meaning' | 'arabic' = 'meaning', count = 3): string[] {
  const lessonPart = new Map(course.lessons.map((l) => [l.id, l.partId]));
  const targetLetters = baseLetters(target.arabic);
  const acceptable = [...target.meanings, ...sameSpelling(course.vocab, target).flatMap((t) => t.meanings)];
  // When the choices are Arabic, a word written like any entry that carries the target's meaning would be a second right answer.
  const lettersWithMeaning = new Set(mode === 'arabic' ? course.vocab.filter((v) => !v.retired && meaningsOverlap(v.meanings, target.meanings)).map((v) => baseLetters(v.arabic)) : []);
  lettersWithMeaning.add(targetLetters);
  const usable = course.vocab.filter((v) => v.id !== target.id && isVocabEligible(v) && !meaningsOverlap(v.meanings, acceptable) && !lettersWithMeaning.has(baseLetters(v.arabic)));
  const tiers = [
    usable.filter((v) => v.lessonId === target.lessonId),
    usable.filter((v) => v.lessonId !== target.lessonId && lessonPart.get(v.lessonId) === lessonPart.get(target.lessonId)),
    usable.filter((v) => lessonPart.get(v.lessonId) !== lessonPart.get(target.lessonId)),
  ];
  const chosen: VocabRow[] = [];
  for (const tier of tiers) {
    for (const cand of shuffled(tier, `${seed}:${mode}:${tier.length}`)) {
      if (chosen.length >= count) break;
      // Two choices must not read the same either: not the same meaning, not the same letters.
      const clash = chosen.some((c) => meaningsOverlap(c.meanings, cand.meanings) || baseLetters(c.arabic) === baseLetters(cand.arabic));
      if (!clash) chosen.push(cand);
    }
    if (chosen.length >= count) break;
  }
  return chosen.map((c) => c.id);
}

export interface ContextOption {
  exampleId: string;
  segmentIndex: number;
}

/** Every ayah in which this entry can be asked: the course's own examples, then short ayahs from the rest of the Qur'an. */
export function contextOptionsFor(course: CourseData, vocabId: string): ContextOption[] {
  const own = course.examples.map((e) => ({ exampleId: e.id, segmentIndex: usableSegmentIndex(e, vocabId), ayah: quranExampleId(e) })).filter((o) => o.segmentIndex >= 0);
  const taken = new Set(own.map((o) => o.ayah));
  const wider = course.quran ? contextChoices(course.quran, vocabId).filter((o) => !taken.has(o.exampleId)) : [];
  return [...own.map(({ exampleId, segmentIndex }) => ({ exampleId, segmentIndex })), ...wider.map(({ exampleId, segmentIndex }) => ({ exampleId, segmentIndex }))];
}

export function contextExampleFor(course: CourseData, vocabId: string, seed: string): ContextOption | null {
  const options = contextOptionsFor(course, vocabId);
  if (options.length === 0) return null;
  return shuffled(options, seed)[0];
}

/** The example behind an id: one of the course's own, or an ayah of the whole Qur'an. */
export function exampleOf(course: CourseData, exampleId: string): ExampleRow | undefined {
  const own = course.examples.find((e) => e.id === exampleId);
  if (own || !course.quran) return own;
  const ayah = ayahByExampleId(course.quran, exampleId);
  return ayah ? exampleFromAyah(ayah) : undefined;
}


// ---------- Building cards ----------

export interface CardMakerInput {
  course: CourseData;
  seed: string;
  /** Has the learner met this entry? Decides whether entries that share a spelling or a meaning are asked together. */
  known: (vocabId: string) => boolean;
  recallInput: 'typed' | 'self';
}

export type CardMaker = ReturnType<typeof cardMaker>;

/**
 * The constructors for every kind of card, bound to one course and one seed.
 * Used by the Path stages and by the daily reviews, so that a word is asked
 * the same way wherever it comes up.
 */
export function cardMaker(input: CardMakerInput) {
  const { course, seed, known } = input;
  const byId = new Map(course.vocab.map((v) => [v.id, v]));
  const item = (v: VocabRow, format: Format, reason: ItemReason, extra: Partial<SessionItem> = {}): SessionItem => ({ key: '', ...itemShape(v.id, format), reason, state: 'pending', ...extra });

  /** One representative per written form, in the order given: entries spelled alike are one prompt. */
  const reps = (words: VocabRow[]): VocabRow[] => {
    const seen = new Set<string>();
    return words.filter((v) => (seen.has(spellingKey(v)) ? false : (seen.add(spellingKey(v)), true)));
  };
  const twinsOf = (v: VocabRow) => sameSpelling(course.vocab, v).filter((t) => isVocabEligible(t) && known(t.id));
  /** Entries written differently that the course lists with the same meaning, one per spelling. */
  const partnersOf = (v: VocabRow) => reps(course.vocab.filter((o) => o.id !== v.id && isVocabEligible(o) && known(o.id) && spellingKey(o) !== spellingKey(v) && meaningsOverlap(o.meanings, v.meanings)));

  const recallFormat: Format = input.recallInput === 'self' ? 'flash-meaning' : 'typed-meaning';

  /** Arabic to meaning, from memory. A spelling with several known entries asks for all of them. */
  const recall = (v: VocabRow, reason: ItemReason, tags: Partial<SessionItem> = {}, format: Format = recallFormat): SessionItem => {
    const twins = twinsOf(v);
    const wrong = pickDistractors(course, v, `${seed}:down:${v.id}`, 'meaning', 3);
    return item(v, format, reason, {
      ...tags,
      ...(twins.length > 0 ? { group: [v.id, ...twins.map((t) => t.id)] } : {}),
      // A missed answer comes back first as a choice. Not for a spelling with several meanings: that is a "choose all".
      ...(twins.length === 0 && wrong.length > 0 ? { stepDown: { format: 'mc-meaning' as Format, choices: shuffled([v.id, ...wrong], `${seed}:downo:${v.id}`) } } : {}),
    });
  };

  const chooseMeaning = (v: VocabRow, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem => {
    const twins = twinsOf(v);
    const wrong = pickDistractors(course, v, `${seed}:m:${v.id}`, 'meaning', 3);
    if (twins.length > 0) {
      const group = [v.id, ...twins.map((t) => t.id)];
      return item(v, 'contrast', reason, { ...tags, ask: 'meaning', group, choices: shuffled([...group, ...wrong.slice(0, Math.max(2, 4 - group.length))], `${seed}:mo:${v.id}`) });
    }
    return item(v, 'mc-meaning', reason, { ...tags, choices: shuffled([v.id, ...wrong], `${seed}:mo:${v.id}`) });
  };

  /** Meaning to Arabic by choosing. A meaning with several known words becomes "tap every one". */
  const chooseArabic = (v: VocabRow, format: 'mc-arabic' | 'bank-arabic', wrongCount: number, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem => {
    const partners = partnersOf(v);
    const wrong = pickDistractors(course, v, `${seed}:a:${format}:${v.id}`, 'arabic', wrongCount);
    if (partners.length > 0) {
      const group = [v.id, ...partners.map((p) => p.id)];
      return item(v, 'contrast', reason, { ...tags, ask: 'arabic', group, choices: shuffled([...group, ...wrong.slice(0, Math.max(2, wrongCount + 1 - group.length))], `${seed}:ao:${format}:${v.id}`) });
    }
    // Nothing plausible to choose between: say it aloud and grade oneself.
    if (wrong.length === 0) return item(v, 'say-arabic', reason, tags);
    return item(v, format, reason, { ...tags, choices: shuffled([v.id, ...wrong], `${seed}:ao:${format}:${v.id}`) });
  };

  const segmentText = (o: ContextOption): string | null => exampleOf(course, o.exampleId)?.segments[o.segmentIndex]?.text ?? null;
  /** Ayahs for a word, those where it stands alone (no particle written onto it) first. None for a spelling the course lists twice. */
  const ayahsFor = (v: VocabRow): ContextOption[] => {
    if (sameSpelling(course.vocab, v).length > 0) return [];
    const all = contextOptionsFor(course, v.id).slice(0, 6);
    const plain = all.filter((o) => baseLetters(segmentText(o) ?? '') === baseLetters(v.arabic));
    const rest = all.filter((o) => !plain.includes(o));
    return [...shuffled(plain, `${seed}:ay:${v.id}`), ...shuffled(rest, `${seed}:ay2:${v.id}`)];
  };
  const spot = (v: VocabRow, o: ContextOption, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem => item(v, 'spot-form', reason, { ...tags, exampleId: o.exampleId, segmentIndex: o.segmentIndex });
  const cloze = (v: VocabRow, o: ContextOption, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem | null => {
    const target = segmentText(o);
    if (!target) return null;
    const wrong = pickDistractors(course, v, `${seed}:c:${v.id}`, 'arabic', 6);
    // Every choice is a word as it stands in the Qur'an text, so the style of writing gives nothing away.
    const fromText: { id: string; text: string }[] = [];
    for (const id of wrong) {
      if (fromText.length >= 3) break;
      const first = byId.has(id) ? contextOptionsFor(course, id)[0] : undefined;
      const text = first ? segmentText(first) : null;
      if (!text || baseLetters(text) === baseLetters(target) || fromText.some((p) => baseLetters(p.text) === baseLetters(text))) continue;
      fromText.push({ id, text });
    }
    // Failing that, every choice (the right one too) is shown as the course writes it.
    const pairs = fromText.length >= 2 ? [{ id: v.id, text: target }, ...fromText] : [v.id, ...wrong.slice(0, 3)].map((id) => ({ id, text: (byId.get(id) as VocabRow).arabic }));
    if (pairs.length < 2) return null;
    const order = shuffled(pairs, `${seed}:co:${v.id}`);
    return item(v, 'cloze-ar', reason, { ...tags, exampleId: o.exampleId, segmentIndex: o.segmentIndex, choices: order.map((p) => p.id), options: order.map((p) => p.text) });
  };
  /** Told apart from the entries written with the same letters. */
  const lookAlikeDrill = (v: VocabRow, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem | null => {
    const alike = reps(lookAlikes(course.vocab, v).filter((o) => isVocabEligible(o) && spellingKey(o) !== spellingKey(v) && !meaningsOverlap(o.meanings, v.meanings)));
    if (alike.length === 0) return null;
    return item(v, 'contrast', reason, { ...tags, ask: 'arabic', group: [v.id], choices: shuffled([v.id, ...alike.slice(0, 3).map((o) => o.id)], `${seed}:la:${v.id}`) });
  };

  return { byId, item, reps, twinsOf, recallFormat, recall, chooseMeaning, chooseArabic, ayahsFor, spot, cloze, lookAlikeDrill };
}
