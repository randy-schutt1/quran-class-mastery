import { baseLetters } from './arabic';

// What a learner wrote, compared with a course entry or a word of the Qur'an
// text. The comparison itself lives in arabic-forms.mjs, which the script that
// links the course to the text uses too; this file adds only what the letter
// tiles need.
//
// Three things are kept apart on purpose. Knowing which word it is counts.
// Getting its letters right is spelling, reported separately. Vowel marks are
// never required: typing them is a keyboard skill, not the thing being learned.

export { compareWritten, letterDistance, letterForms, sameLetters, type Spelling } from './arabic-forms.mjs';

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
