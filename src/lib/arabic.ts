// Arabic text helpers. Everything here is for comparison, search and an
// explicit display option; stored text is never modified.

// The folds themselves are in arabic-forms.mjs, shared with the script that links the course to the Qur'an text.
import { baseLetters, foldArabic, stripMarks } from './arabic-forms.mjs';

export { baseLetters, foldArabic, stripMarks };

const ARABIC_CHAR = /[؀-ۿݐ-ݿࢠ-ࣿ]/;

export function hasArabic(text: string): boolean {
  return ARABIC_CHAR.test(text);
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
