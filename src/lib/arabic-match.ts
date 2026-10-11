import { baseLetters } from './arabic';

// Comparing Arabic a learner supplied with a course entry or a word of the
// Qur'an text. For comparison only: nothing here is ever shown or stored in
// place of the original.
//
// Three things are kept apart on purpose. Knowing which word it is counts.
// Getting its letters right is spelling, reported separately. Vowel marks are
// never required: typing them is a keyboard skill, not the thing being learned.

export type Spelling = 'exact' | 'letters' | 'near' | 'wrong';

const DAGGER_ALEF = /ٰ/g;

/** The ways the letters of a word may fairly be written: with the small alef left out, or written as a full alef. */
export function letterForms(text: string): Set<string> {
  return new Set([baseLetters(text), baseLetters(text.replace(DAGGER_ALEF, 'ا'))].filter(Boolean));
}

/** Do two written forms spell the same letters? Marks and writing conventions are ignored. */
export function sameLetters(a: string, b: string): boolean {
  const fa = letterForms(a);
  for (const f of letterForms(b)) if (fa.has(f)) return true;
  return false;
}

// Vowel marks only, with the two ways of writing a sukun treated as one. Everything else (pause signs, tatweel) is dropped.
function vowelled(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[ۡ۟]/g, 'ْ')
    .replace(/[^ء-يً-ْٰ]/g, '');
}

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/**
 * How close is what was written to the target?
 *   exact    the letters and the marks that were written all agree
 *   letters  the letters are right; marks were left out or differ
 *   near     one letter out: worth a second try, not a miss
 *   wrong    a different word
 */
export function compareWritten(input: string, target: string): Spelling {
  const typed = baseLetters(input);
  if (!typed) return 'wrong';
  const forms = letterForms(target);
  if (forms.has(typed)) return vowelled(input) === vowelled(target) ? 'exact' : 'letters';
  for (const f of forms) if (editDistance(f, typed) === 1) return 'near';
  return 'wrong';
}

/** The letters of a word one by one, for building it from tiles. */
export function lettersOf(text: string): string[] {
  return [...baseLetters(text)];
}

const ALPHABET = [...'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];

/** A few letters that are not in the word, to stand among its tiles. Picked from `seed`, so the same card always shows the same tiles. */
export function decoyLetters(text: string, count: number, seed: number): string[] {
  const used = new Set(lettersOf(text));
  const free = ALPHABET.filter((l) => !used.has(l));
  const out: string[] = [];
  for (let i = 0; out.length < count && i < free.length; i += 1) {
    const pick = free[(seed + i * 7) % free.length];
    if (!out.includes(pick)) out.push(pick);
  }
  return out;
}
