import { sameLetters } from '@/lib/arabic-match';
import { shuffled } from '@/lib/random';
import { type MappingReview, type TranslationIndex } from './alignment';
import { exampleOf, pickDistractors, typableArabic } from './cards';
import { isVocabEligible } from './content';
import { itemShape } from './formats';
import { meaningsOverlap } from './grading';
import type { CourseData } from './planner';
import type { ItemReason, SessionItem, VocabRow } from './types';

// Two-language exercises: a word of an ayah beside the words that render it
// in the published translation. Built only from mappings a person confirmed.
//
// There are two things one could ask for and they are kept apart:
//   meaning   what the word means here. Typed. The course's own meaning is
//             accepted, and so is the translation's wording. Counts as recall
//             in context.
//   wording   which words complete the published translation. Chosen from
//             options, because nobody should have to guess a translator's
//             exact wording from nothing. Practice only.
// And the other direction:
//   arabic    read the English, supply the Arabic word that stands there.
// And one that asks nothing:
//   notice    where a person marked the translation as wording the word
//             differently from the course, both are shown side by side. It
//             is never asked and never scored: the translation's wording
//             there is not the meaning the course teaches for the word.

export type BilingualKind = 'meaning' | 'wording' | 'arabic' | 'notice';

export interface BilingualInput {
  course: CourseData;
  translation: TranslationIndex;
  /** Confirmed links whose words carry the course's meaning. The only ones an exercise may ask about. */
  mappings: Map<string, MappingReview[]>;
  /** Confirmed links where the translators worded the word differently. Shown, never asked. */
  notices?: Map<string, MappingReview[]>;
  /** The learner has switched on writing Arabic (letter tiles or a keyboard): the English-to-Arabic gap is then written, not chosen. */
  writeArabic?: boolean;
}

const verseOf = (translation: TranslationIndex, exampleId: string) => translation.byAyah.get(exampleId.slice('quran:'.length));

/** The translation's words for a mapping, exactly as published. */
export function spanText(translation: TranslationIndex, m: MappingReview): string {
  const verse = verseOf(translation, m.exampleId);
  return verse && m.english ? verse.text.slice(m.english.start, m.english.end) : '';
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function bilingualCard(input: BilingualInput, vocab: VocabRow, seed: string, kind: BilingualKind, reason: ItemReason = 'step'): SessionItem | null {
  const { course, translation, mappings } = input;
  if (kind === 'notice') {
    const noted = input.notices?.get(vocab.id);
    if (!noted || noted.length === 0) return null;
    const n = shuffled(noted, `${seed}:pick`)[0];
    return { key: '', reason, state: 'pending' as const, exampleId: n.exampleId, segmentIndex: n.segmentIndex, mappingId: n.id, practiceOnly: true, ...itemShape(vocab.id, 'notice') };
  }
  const own = mappings.get(vocab.id);
  if (!own || own.length === 0) return null;
  const m = shuffled(own, `${seed}:pick`)[0];
  const base = { key: '', reason, state: 'pending' as const, exampleId: m.exampleId, segmentIndex: m.segmentIndex, mappingId: m.id };

  if (kind === 'meaning') return { ...base, ...itemShape(vocab.id, 'context-typed') };

  if (kind === 'wording') {
    // The other choices are wordings from other confirmed mappings, none of which could also be right here.
    const answer = spanText(translation, m);
    const others: { id: string; text: string }[] = [];
    for (const [otherId, list] of shuffled([...mappings.entries()], `${seed}:others`)) {
      if (others.length >= 3) break;
      const other = course.vocab.find((v) => v.id === otherId);
      if (!other || otherId === vocab.id || !isVocabEligible(other) || meaningsOverlap(other.meanings, vocab.meanings)) continue;
      const text = spanText(translation, list[0]);
      if (!text || same(text, answer) || others.some((o) => same(o.text, text))) continue;
      others.push({ id: otherId, text });
    }
    if (others.length < 2) return null;
    const order = shuffled([{ id: vocab.id, text: answer }, ...others], `${seed}:order`);
    return { ...base, ...itemShape(vocab.id, 'cloze-en'), choices: order.map((o) => o.id), options: order.map((o) => o.text) };
  }

  // English to Arabic: the ayah with the word left out, and words from the Qur'an text to choose from.
  const target = exampleOf(course, m.exampleId)?.segments[m.segmentIndex]?.text;
  if (!target) return null;
  // With writing switched on, the word is written instead. Not for an entry written with a gap in it.
  if (input.writeArabic && typableArabic(vocab)) return { ...base, ...itemShape(vocab.id, 'cloze-en-ar-typed') };
  const others: { id: string; text: string }[] = [];
  for (const id of pickDistractors(course, vocab, `${seed}:ar`, 'arabic', 8)) {
    if (others.length >= 3) break;
    const from = mappings.get(id)?.[0];
    const text = from ? exampleOf(course, from.exampleId)?.segments[from.segmentIndex]?.text : undefined;
    const shown = text ?? course.vocab.find((v) => v.id === id)?.arabic;
    if (!shown || sameLetters(shown, target) || others.some((o) => sameLetters(o.text, shown))) continue;
    others.push({ id, text: shown });
  }
  if (others.length < 2) return null;
  const order = shuffled([{ id: vocab.id, text: target }, ...others], `${seed}:order`);
  return { ...base, ...itemShape(vocab.id, 'cloze-en-ar'), choices: order.map((o) => o.id), options: order.map((o) => o.text) };
}
