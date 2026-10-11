// Comparing Arabic written under different conventions. One module, used by
// the app and by the script that links the course to the Qur'an text
// (scripts/link-ayahs.mjs), so that the two can never disagree about what
// counts as the same word.
//
// It is plain JavaScript so that a Node script can load it without a build.
// Its types are in arabic-forms.d.mts.
//
// Everything here is for comparison only. Nothing it returns is ever shown or
// stored in place of the original text.
//
// Three levels, strictest first:
//   agrees        same letters, same doubled letters, and no vowel mark that
//                 disagrees. This is what makes a link to an ayah.
//   sameLetters   the letters alone, with the ways a keyboard or a spelling
//                 convention may fairly differ evened out. This is what a
//                 written answer is held to.
//   baseLetters   a looser fold for search and for telling look-alikes.

// ---------------------------------------------------------------- one writing convention

export const VOWELS = new Set(['ً', 'ٌ', 'ٍ', 'َ', 'ُ', 'ِ', 'ْ']);
export const SHADDA = 'ّ';
// Tanween counts as its short vowel; the course never depends on the difference.
export const VOWEL_CLASS = { 'ً': 'a', 'َ': 'a', 'ٌ': 'u', 'ُ': 'u', 'ٍ': 'i', 'ِ': 'i', 'ْ': '0' };

/** One spelling convention for the course, the text and the grammar file. Marks stay; only their encoding is unified. */
export function unify(s) {
  return s
    .replace(/ۡ/g, 'ْ') // the Uthmani sukun sign
    .replace(/ـ([ً-ْ]*)ٔ/g, 'ء$1') // a hamza written above a tatweel
    .replace(/آ/g, 'ءا') // alef with madda, as one letter = hamza + alef
    .replace(/أٓ/g, 'ءا') // alef-hamza with a madda sign = hamza + alef
    // Any other madda sign only lengthens the vowel. It is removed here, before
    // letters are composed, so that alef + madda sign is not mistaken for the letter above.
    .replace(/[ـٓۖ-ۜ۟۠ۢ-۪ۨ-ۭ‌-‏]/g, '') // tatweel, madda sign, recitation signs
    .normalize('NFC')
    .replace(/ٱ/g, 'ا') // alef wasla
    .replace(/ىٰ/g, 'ى') // alef maqsura carrying a small alef
    .replace(/وٰ/g, 'ا') // waw carrying a small alef, read as alef
    .replace(/ٰ/g, 'ا') // small alef standing for an alef
    .replace(/ى/g, 'ي'); // the text writes a final ya without dots; the course writes the dots
}

/** Letters with the marks on each. A long alef needs no vowel before it, so a fatha before alef is dropped. */
export function shape(s) {
  const out = [];
  for (const ch of unify(s)) {
    if (VOWELS.has(ch)) {
      if (out.length) out[out.length - 1].v = VOWEL_CLASS[ch];
    } else if (ch === SHADDA) {
      if (out.length) out[out.length - 1].d = true;
    } else if (/\p{L}/u.test(ch)) out.push({ c: ch, v: null, d: false });
  }
  for (let i = 0; i + 1 < out.length; i += 1) if (out[i + 1].c === 'ا' && out[i].v === 'a') out[i].v = null;
  return out;
}

export const letters = (sh) => sh.map((x) => x.c).join('');

/**
 * Same letters, the same doubled letters, and no vowel that disagrees.
 * `looseEnd` ignores the vowel on the last letter (a case ending).
 */
export function agrees(a, b, looseEnd = false) {
  if (a.length !== b.length || a.length === 0) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].c !== b[i].c) return false;
    const last = i === a.length - 1;
    if (a[i].d !== b[i].d) return false;
    if (a[i].v && b[i].v && a[i].v !== b[i].v && !(last && looseEnd)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- letters only

// Vowel marks, Qur'anic annotation marks, tatweel and direction controls.
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿـ‌-‏‪-‮⁦-⁩]/g;

/** @param {string} text */
export function stripMarks(text) {
  return text.normalize('NFC').replace(MARKS, '');
}

/** Folded form used for search: no marks, alef and ya variants unified. */
export function foldArabic(text) {
  return stripMarks(text)
    .replace(/[آأإٱٲٳٵ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي');
}

/** @param {string} text */
export function baseLetters(text) {
  return foldArabic(text).replace(/[^ء-ي]/g, '');
}

// ---------------------------------------------------------------- what a learner wrote

const SMALL_ALEF = /\u0670/g;
const HAMZA_THEN_ALEF = /\u0621\u0627/g;

/**
 * The letters of a word for comparing writing. The writing conventions are
 * evened out first (`unify`), so a word of the Qur'an text and the same word
 * in the course's spelling come out alike. An alef with madda and a plain alef
 * count as one letter here: leaving the madda off is a keyboard habit.
 * @param {string} text
 * @param {boolean} smallAlef  read a small alef as a full alef (true) or leave it out (false)
 */
function written(text, smallAlef) {
  return baseLetters(stripMarks(unify(smallAlef ? text : text.replace(SMALL_ALEF, ''))).replace(HAMZA_THEN_ALEF, '\u0627'));
}

/**
 * The ways the letters of a word may fairly be written: with the small alef left out, or written as a full alef.
 * @param {string} text
 * @returns {Set<string>}
 */
export function letterForms(text) {
  return new Set([written(text, true), written(text, false)].filter(Boolean));
}

/**
 * Do two written forms spell the same letters? Marks and writing conventions are ignored.
 * @param {string} a
 * @param {string} b
 */
export function sameLetters(a, b) {
  const fa = letterForms(a);
  for (const f of letterForms(b)) if (fa.has(f)) return true;
  return false;
}

// Vowel marks only, with the two ways of writing a sukun treated as one. Everything else (pause signs, tatweel) is dropped.
/** @param {string} text */
function vowelled(text) {
  return text
    .normalize('NFC')
    .replace(/[ۡ۟]/g, 'ْ')
    .replace(/[^ء-يً-ْٰ]/g, '');
}

/**
 * @param {string} a
 * @param {string} b
 */
function editDistance(a, b) {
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
 * How many letters apart two words are: letters added, left out or changed. Marks are ignored.
 * @param {string} a
 * @param {string} b
 */
export function letterDistance(a, b) {
  return editDistance(baseLetters(a), baseLetters(b));
}

/**
 * How close is what was written to the target?
 *   exact    the letters and the marks that were written all agree
 *   letters  the letters are right; marks were left out or differ
 *   near     one letter out: worth a second try, not a miss
 *   wrong    a different word
 * @param {string} input
 * @param {string} target
 * @returns {'exact' | 'letters' | 'near' | 'wrong'}
 */
export function compareWritten(input, target) {
  const typed = letterForms(input);
  if (typed.size === 0) return 'wrong';
  const forms = letterForms(target);
  for (const t of typed) if (forms.has(t)) return vowelled(input) === vowelled(target) ? 'exact' : 'letters';
  for (const t of typed) for (const f of forms) if (editDistance(f, t) === 1) return 'near';
  return 'wrong';
}
