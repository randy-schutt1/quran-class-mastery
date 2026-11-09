import { baseLetters } from '@/lib/arabic';
import { letterDistance, sameLetters } from '@/lib/arabic-match';
import { shuffled } from '@/lib/random';
import { isVocabEligible, usableSegmentIndex } from './content';
import { itemShape } from './formats';
import { meaningsOverlap, sameListedMeaning } from './grading';
import type { CourseData } from './planner';
import { ayahByExampleId, contextChoices, exampleFromAyah, MARK_ONLY, quranExampleId } from './quran';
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

// A run of Arabic letters and marks. The ornament some entries put between forms (U+06DE) is not part of a word.
const ENTRY_WORD = /[\u0600-\u06DD\u06DF-\u06FF\u0750-\u077F\u08A0-\u08FF]+/g;

export interface EntryPart {
  text: string;
  /** A word of the entry, to be supplied; otherwise what the course writes between its words, which is given. */
  word: boolean;
}

/**
 * An entry the course lists in more than one word, as its words in order and
 * whatever the course writes between them: a slash between alternatives,
 * brackets round a second form, an arrow, a gap. Every such entry can be
 * built from word tiles: the frame is given and the words are put into it.
 * Null for an entry of one word.
 */
export function entryParts(arabic: string): EntryPart[] | null {
  const text = arabic.normalize('NFC').trim();
  const parts: EntryPart[] = [];
  let at = 0;
  for (const m of text.matchAll(ENTRY_WORD)) {
    const between = text.slice(at, m.index).trim();
    if (between) parts.push({ text: between, word: false });
    parts.push({ text: m[0], word: true });
    at = m.index + m[0].length;
  }
  const tail = text.slice(at).trim();
  if (tail) parts.push({ text: tail, word: false });
  return parts.filter((p) => p.word).length >= 2 ? parts : null;
}

/** The words of an entry listed in more than one word, in order; null for an entry of one word. */
export function entryWords(arabic: string): string[] | null {
  return entryParts(arabic)?.filter((p) => p.word).map((p) => p.text) ?? null;
}

/** One key per written form: entries that share it cannot be told apart by the Arabic alone. */
export const spellingKey = (v: Pick<VocabRow, 'arabic'>): string => v.arabic.normalize('NFC');

/**
 * Whether an entry is asked to be typed in Arabic. Not one written with a gap ("... "), and not a phrase of more than
 * two words: the word bank asks for its words in order, and typing it letter by letter would test the keyboard.
 */
export const typableArabic = (v: Pick<VocabRow, 'arabic'>): boolean => !v.arabic.includes('...') && v.arabic.trim().split(/\s+/).length <= 2;

/** Is this entry written nearly like the target: a letter or two apart (one, for a very short word), but not the same letters? */
function nearlyAlike(target: VocabRow, other: VocabRow): boolean {
  const d = letterDistance(target.arabic, other.arabic);
  return d > 0 && d <= (baseLetters(target.arabic).length <= 3 ? 1 : 2);
}

/**
 * Plausible wrong choices that cannot also be right. A choice is left out if
 * its meaning is one the course lists for the target's spelling (under the
 * target or under an entry spelled the same), or if it is written with the
 * target's letters. So neither direction can offer two acceptable answers.
 *
 * Support fades: at first the wrong choices are other words of the lesson.
 * With `harder`, words written nearly like the target come first, from
 * anywhere in the course, so the choice can no longer be made on shape alone.
 */
export function pickDistractors(course: CourseData, target: VocabRow, seed: string, mode: 'meaning' | 'arabic' = 'meaning', count = 3, harder = false): string[] {
  const lessonPart = new Map(course.lessons.map((l) => [l.id, l.partId]));
  const targetLetters = baseLetters(target.arabic);
  const acceptable = [...target.meanings, ...sameSpelling(course.vocab, target).flatMap((t) => t.meanings)];
  // When the choices are Arabic, a word written like any entry that carries the target's meaning would be a second right answer.
  const lettersWithMeaning = new Set(mode === 'arabic' ? course.vocab.filter((v) => !v.retired && meaningsOverlap(v.meanings, target.meanings)).map((v) => baseLetters(v.arabic)) : []);
  lettersWithMeaning.add(targetLetters);
  const usable = course.vocab.filter((v) => v.id !== target.id && isVocabEligible(v) && !meaningsOverlap(v.meanings, acceptable) && !lettersWithMeaning.has(baseLetters(v.arabic)));
  const near = harder ? usable.filter((v) => nearlyAlike(target, v)) : [];
  const far = harder ? usable.filter((v) => !near.includes(v)) : usable;
  const tiers = [
    near,
    far.filter((v) => v.lessonId === target.lessonId),
    far.filter((v) => v.lessonId !== target.lessonId && lessonPart.get(v.lessonId) === lessonPart.get(target.lessonId)),
    far.filter((v) => lessonPart.get(v.lessonId) !== lessonPart.get(target.lessonId)),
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

/** An ayah to read a word in, and the confirmed link to the translation's words when that ayah has one. */
export interface AyahToRead extends ContextOption {
  mappingId: string | null;
}

/**
 * One ayah to show a word in once a card has been answered. It is read, never
 * asked, and it is the same one each time, so that the word keeps one place to
 * be remembered in. An ayah where a person has confirmed which words of the
 * translation stand for the word comes first. Then the course's own examples,
 * then the shortest ayahs of the rest of the text; among those, an ayah where
 * the word stands in its plain form, and one where the translators are known
 * to word it differently only if there is no other. Without a confirmed link
 * there is none for a spelling the course lists twice: a link made by rule
 * cannot say which of the two entries is meant.
 */
export function ayahToRead(course: CourseData, vocab: VocabRow, confirmed: { id: string; exampleId: string; segmentIndex: number }[] = [], differs: { exampleId: string }[] = []): AyahToRead | null {
  for (const m of confirmed) {
    if (exampleOf(course, m.exampleId)?.segments[m.segmentIndex]) return { exampleId: m.exampleId, segmentIndex: m.segmentIndex, mappingId: m.id };
  }
  if (sameSpelling(course.vocab, vocab).length > 0) return null;
  // A course example and the same ayah of the wider text carry different ids; the place in the Qur'an is what is compared.
  const placeOf = (exampleId: string): string => {
    const e = exampleOf(course, exampleId);
    return e ? quranExampleId(e) : exampleId;
  };
  const worded = new Set(differs.map((d) => placeOf(d.exampleId)));
  const rank = (o: ContextOption): number => (worded.has(placeOf(o.exampleId)) ? 2 : 0) + (sameLetters(exampleOf(course, o.exampleId)?.segments[o.segmentIndex]?.text ?? '', vocab.arabic) ? 0 : 1);
  // A stable sort: among equals the course's own examples stay first, then the shorter ayahs.
  const best = contextOptionsFor(course, vocab.id)
    .map((o) => ({ o, r: rank(o) }))
    .sort((a, b) => a.r - b.r)[0];
  return best ? { ...best.o, mappingId: null } : null;
}


// ---------- Building cards ----------

export interface CardMakerInput {
  course: CourseData;
  seed: string;
  /** Has the learner met this entry? Decides whether entries that share a spelling or a meaning are asked together. */
  known: (vocabId: string) => boolean;
  recallInput: 'typed' | 'self';
  /** Is this word past its first stage (recalled on a later day)? Such a word is met in the longer of its short ayahs. */
  seasoned?: (vocabId: string) => boolean;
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
  const partnersOf = (v: VocabRow) => reps(course.vocab.filter((o) => o.id !== v.id && isVocabEligible(o) && known(o.id) && spellingKey(o) !== spellingKey(v) && sameListedMeaning(o.meanings, v.meanings)));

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

  /**
   * Arabic to meaning by choosing. Four choices from the lesson at first; for a word already recalled on a later day
   * (or when the caller says so), six, with the meanings of words written nearly like it first.
   */
  const chooseMeaning = (v: VocabRow, reason: ItemReason, tags: Partial<SessionItem> = {}, harder: boolean = input.seasoned?.(v.id) ?? false): SessionItem => {
    const twins = twinsOf(v);
    const wrong = pickDistractors(course, v, `${seed}:m:${v.id}`, 'meaning', harder ? 5 : 3, harder);
    if (twins.length > 0) {
      const group = [v.id, ...twins.map((t) => t.id)];
      return item(v, 'contrast', reason, { ...tags, ask: 'meaning', group, choices: shuffled([...group, ...wrong.slice(0, Math.max(2, 4 - group.length))], `${seed}:mo:${v.id}`) });
    }
    return item(v, 'mc-meaning', reason, { ...tags, choices: shuffled([v.id, ...wrong], `${seed}:mo:${v.id}`) });
  };

  /**
   * Meaning to Arabic by choosing. A meaning with several known words becomes "tap every one". The first choice
   * (four words) is among words of the lesson; the word bank, which always comes after it, and any choice for a
   * word already recalled on a later day, put words written nearly like it first.
   */
  const chooseArabic = (v: VocabRow, format: 'mc-arabic' | 'bank-arabic', wrongCount: number, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem => {
    const partners = partnersOf(v);
    const harder = format === 'bank-arabic' || (input.seasoned?.(v.id) ?? false);
    const wrong = pickDistractors(course, v, `${seed}:a:${format}:${v.id}`, 'arabic', wrongCount, harder);
    if (partners.length > 0) {
      const group = [v.id, ...partners.map((p) => p.id)];
      return item(v, 'contrast', reason, { ...tags, ask: 'arabic', group, choices: shuffled([...group, ...wrong.slice(0, Math.max(2, wrongCount + 1 - group.length))], `${seed}:ao:${format}:${v.id}`) });
    }
    // Nothing plausible to choose between: say it aloud and grade oneself.
    if (wrong.length === 0) return item(v, 'say-arabic', reason, tags);
    // In the word bank an entry listed in more than one word is built from word tiles, put in order into the frame
    // the course writes it in, with a couple of words that do not belong.
    const own = format === 'bank-arabic' ? entryWords(v.arabic) : null;
    if (own) {
      const spare = wrong.flatMap((id) => {
        const other = byId.get(id);
        return other ? (entryWords(other.arabic) ?? [other.arabic.normalize('NFC').trim()]) : [];
      });
      const decoys: string[] = [];
      for (const w of spare) {
        if (decoys.length >= 2) break;
        if (!own.some((o) => sameLetters(o, w)) && !decoys.some((d) => sameLetters(d, w))) decoys.push(w);
      }
      return item(v, format, reason, { ...tags, ask: 'arabic', choices: [v.id, ...wrong.slice(0, 2)], options: shuffled([...own, ...decoys], `${seed}:tiles:${v.id}`) });
    }
    return item(v, format, reason, { ...tags, choices: shuffled([v.id, ...wrong], `${seed}:ao:${format}:${v.id}`) });
  };

  const segmentText = (o: ContextOption): string | null => exampleOf(course, o.exampleId)?.segments[o.segmentIndex]?.text ?? null;
  const wordsIn = (o: ContextOption): number => exampleOf(course, o.exampleId)?.arabicText.split(' ').filter((t) => t && !MARK_ONLY.test(t)).length ?? 99;
  /**
   * Ayahs for a word. Those where it stands alone (no particle written onto it)
   * come first, so a word's first encounters are with its plain form. Among
   * them the shorter ayahs come first while the word is new, and the longer
   * once it has been recalled on a later day. None for a spelling the course
   * lists twice.
   */
  const ayahsFor = (v: VocabRow): ContextOption[] => {
    if (sameSpelling(course.vocab, v).length > 0) return [];
    const all = contextOptionsFor(course, v.id).slice(0, 8);
    const longer = input.seasoned?.(v.id) ?? false;
    const ordered = (list: ContextOption[], tag: string): ContextOption[] => {
      const byLength = shuffled(list, `${seed}:${tag}:${v.id}`).sort((a, b) => wordsIn(a) - wordsIn(b));
      const half = Math.ceil(byLength.length / 2);
      // Within each half the order varies from session to session, so the same ayah is not always the one shown.
      const short = shuffled(byLength.slice(0, half), `${seed}:${tag}s:${v.id}`);
      const long = shuffled(byLength.slice(half), `${seed}:${tag}l:${v.id}`);
      return longer ? [...long, ...short] : [...short, ...long];
    };
    // The text and the course write some words differently; the shared comparison evens that out.
    const plain = all.filter((o) => sameLetters(segmentText(o) ?? '', v.arabic));
    const rest = all.filter((o) => !plain.includes(o));
    return [...ordered(plain, 'ay'), ...ordered(rest, 'ay2')];
  };
  const spot = (v: VocabRow, o: ContextOption, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem => item(v, 'spot-form', reason, { ...tags, exampleId: o.exampleId, segmentIndex: o.segmentIndex });
  const cloze = (v: VocabRow, o: ContextOption, reason: ItemReason, tags: Partial<SessionItem> = {}): SessionItem | null => {
    const target = segmentText(o);
    if (!target) return null;
    // Four choices while the word is new; six, with words written nearly like it first, once it has been recalled on a later day.
    const harder = input.seasoned?.(v.id) ?? false;
    const wrong = pickDistractors(course, v, `${seed}:c:${v.id}`, 'arabic', harder ? 10 : 6, harder);
    // Every choice is a word as it stands in the Qur'an text, so the style of writing gives nothing away.
    const fromText: { id: string; text: string }[] = [];
    for (const id of wrong) {
      if (fromText.length >= (harder ? 5 : 3)) break;
      const first = byId.has(id) ? contextOptionsFor(course, id)[0] : undefined;
      const text = first ? segmentText(first) : null;
      if (!text || sameLetters(text, target) || fromText.some((p) => sameLetters(p.text, text))) continue;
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
