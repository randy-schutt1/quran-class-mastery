// Arabic text helpers. Everything here is for comparison, search and an
// explicit display option; stored text is never modified.

// Vowel marks, Qur'anic annotation marks, tatweel and direction controls.
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿـ‌-‏‪-‮⁦-⁩]/g;
const ARABIC_CHAR = /[؀-ۿݐ-ݿࢠ-ࣿ]/;

export function hasArabic(text: string): boolean {
  return ARABIC_CHAR.test(text);
}

export function stripMarks(text: string): string {
  return text.normalize('NFC').replace(MARKS, '');
}

/** Folded form used for search: no marks, alef and ya variants unified. */
export function foldArabic(text: string): string {
  return stripMarks(text)
    .replace(/[آأإٱٲٳٵ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي');
}

export function baseLetters(text: string): string {
  return foldArabic(text).replace(/[^ء-ي]/g, '');
}

/** Display option for vocabulary prompts only. Never applied to ayah text. */
export function withoutVowelMarks(text: string): string {
  return text.normalize('NFC').replace(/[ً-ْٖ-ٰٟ۟-۪ۤۧۨ-ۭ]/g, '');
}

export function foldLatin(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼʻʿʾ]/g, "'")
    .toLowerCase();
}

/** One folded string usable for both Arabic and English queries. */
export function foldForSearch(text: string): string {
  return foldArabic(foldLatin(text)).replace(/\s+/g, ' ').trim();
}

export function compareArabic(a: string, b: string): number {
  return foldArabic(a).localeCompare(foldArabic(b), 'ar');
}
