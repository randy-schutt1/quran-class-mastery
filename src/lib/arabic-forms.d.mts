// Types for arabic-forms.mjs, which is plain JavaScript so that Node scripts can load it as it is.

/** One letter of a word with the marks on it: its vowel class, and whether it is doubled. */
export interface MarkedLetter {
  c: string;
  v: 'a' | 'u' | 'i' | '0' | null;
  d: boolean;
}

export type Spelling = 'exact' | 'letters' | 'near' | 'wrong';

export const VOWELS: Set<string>;
export const SHADDA: string;
export const VOWEL_CLASS: Record<string, 'a' | 'u' | 'i' | '0'>;

/** One spelling convention for the course, the text and the grammar file. Marks stay; only their encoding is unified. */
export function unify(s: string): string;
/** Letters with the marks on each. */
export function shape(s: string): MarkedLetter[];
export function letters(sh: MarkedLetter[]): string;
/** Same letters, the same doubled letters, and no vowel that disagrees. `looseEnd` ignores the vowel on the last letter. */
export function agrees(a: MarkedLetter[], b: MarkedLetter[], looseEnd?: boolean): boolean;

export function stripMarks(text: string): string;
/** Folded form used for search: no marks, alef and ya variants unified. */
export function foldArabic(text: string): string;
export function baseLetters(text: string): string;

/** The ways the letters of a word may fairly be written: with the small alef left out, or written as a full alef. */
export function letterForms(text: string): Set<string>;
/** Do two written forms spell the same letters? Marks and writing conventions are ignored. */
export function sameLetters(a: string, b: string): boolean;
/** How close is what was written to the target: exact, letters only, one letter out, or a different word. */
export function compareWritten(input: string, target: string): Spelling;
/** How many letters apart two words are: letters added, left out or changed. Marks are ignored. */
export function letterDistance(a: string, b: string): number;
