import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { baseLetters, withoutVowelMarks } from '@/lib/arabic';
import { agrees, compareWritten, letterForms, letters, sameLetters, shape, unify } from '@/lib/arabic-forms.mjs';
import { COURSE_FILES } from '../../scripts/course-files.mjs';

// One module compares Arabic for the app and for the script that links the
// course to the Qur'an text. These tests hold it to the real course and the
// real text: every entry, and every word of the text the links tie to an entry.
//
// No course word is written out here. Invented letter sequences are built from
// code points; the real ones are read from the course files.

const cp = (...points: number[]) => String.fromCodePoint(...points);
const ALEF = 0x627, BA = 0x628, TA = 0x62a, LAM = 0x644, WAW = 0x648, YA = 0x64a, HAMZA = 0x621, MADDA_ALEF = 0x622, WASLA = 0x671, MAQSURA = 0x649;
const FATHA = 0x64e, SUKUN = 0x652, UTHMANI_SUKUN = 0x6e1, SMALL_ALEF = 0x670, SHADDA = 0x651, KASRA = 0x650, TATWEEL = 0x640, HAMZA_ABOVE = 0x654;

interface Entry { id: string; arabic: string }
const pack = JSON.parse(readFileSync(COURSE_FILES.pack, 'utf8')) as { vocabulary: Entry[] };
// Entries of one word: no spaces, slashes, brackets, arrows or ellipses.
const singles = pack.vocabulary.filter((v) => !/[\s/(){}.←→۞]/.test(v.arabic.trim()));

describe('one writing convention', () => {
  it('reads the Uthmani signs as the letters they stand for', () => {
    // A waw carrying a small alef is read as an alef; a small alef on its own is an alef; the wasla is a plain alef.
    expect(unify(cp(BA, FATHA, WAW, SMALL_ALEF, TA))).toBe(cp(BA, FATHA, ALEF, TA));
    expect(unify(cp(BA, FATHA, SMALL_ALEF, TA))).toBe(cp(BA, FATHA, ALEF, TA));
    expect(unify(cp(WASLA, LAM))).toBe(cp(ALEF, LAM));
    // An alef with madda is a hamza and an alef, however it is encoded; so is a hamza written above a tatweel.
    expect(unify(cp(MADDA_ALEF, BA))).toBe(cp(HAMZA, ALEF, BA));
    expect(unify(cp(LAM, TATWEEL, FATHA, HAMZA_ABOVE, ALEF))).toBe(cp(LAM, HAMZA, FATHA, ALEF));
    // The two signs for "no vowel" are one, and a final ya is a ya with or without its dots.
    expect(unify(cp(BA, UTHMANI_SUKUN))).toBe(cp(BA, SUKUN));
    expect(unify(cp(BA, MAQSURA))).toBe(cp(BA, YA));
  });

  it('a link needs the same letters and no vowel that disagrees', () => {
    const word = cp(BA, FATHA, TA, SUKUN, LAM, FATHA);
    expect(agrees(shape(word), shape(cp(BA, TA, LAM)))).toBe(true);
    expect(agrees(shape(word), shape(cp(BA, KASRA, TA, LAM)))).toBe(false);
    expect(agrees(shape(word), shape(cp(BA, TA, SHADDA, LAM)))).toBe(false);
    // A case ending may differ when the caller says so.
    expect(agrees(shape(word), shape(cp(BA, TA, LAM, KASRA)))).toBe(false);
    expect(agrees(shape(word), shape(cp(BA, TA, LAM, KASRA)), true)).toBe(true);
    expect(letters(shape(word))).toBe(cp(BA, TA, LAM));
  });
});

describe('what a learner wrote', () => {
  it('accepts the standard spelling of a word the text writes in its own way', () => {
    const inText = cp(BA, FATHA, LAM, FATHA, WAW, SMALL_ALEF, TA);
    expect(compareWritten(cp(BA, LAM, ALEF, TA), inText)).toBe('letters');
    expect(sameLetters(cp(BA, LAM, ALEF, TA), inText)).toBe(true);
    // The old fold kept the waw, and so refused the standard spelling.
    expect(baseLetters(inText)).not.toBe(baseLetters(cp(BA, LAM, ALEF, TA)));
  });

  it('a small alef may be written as an alef or left out; a madda may be left off', () => {
    const word = cp(BA, FATHA, SMALL_ALEF, TA);
    expect(letterForms(word)).toEqual(new Set([cp(BA, ALEF, TA), cp(BA, TA)]));
    expect(compareWritten(cp(BA, TA), word)).toBe('letters');
    expect(compareWritten(cp(BA, ALEF, TA), word)).toBe('letters');
    expect(compareWritten(cp(ALEF, BA), cp(MADDA_ALEF, BA))).toBe('letters');
    expect(compareWritten(cp(HAMZA, FATHA, ALEF, BA), cp(MADDA_ALEF, BA))).toBe('letters');
  });

  it('every course entry is accepted as itself, with its marks or without them', () => {
    expect(singles.length).toBeGreaterThan(350);
    const refused: string[] = [];
    for (const v of singles) {
      if (compareWritten(v.arabic, v.arabic) !== 'exact') refused.push(`${v.id} as written`);
      if (compareWritten(withoutVowelMarks(v.arabic), v.arabic) === 'wrong' || compareWritten(withoutVowelMarks(v.arabic), v.arabic) === 'near') refused.push(`${v.id} without marks`);
    }
    expect(refused).toEqual([]);
  });

  it('never takes two different entries for one: it merges only the entries already known to share their letters', () => {
    const merged: string[] = [];
    for (let i = 0; i < singles.length; i += 1) {
      for (let j = i + 1; j < singles.length; j += 1) {
        const same = sameLetters(singles[i].arabic, singles[j].arabic);
        const known = baseLetters(singles[i].arabic) === baseLetters(singles[j].arabic);
        if (same !== known) merged.push(`${singles[i].id} ${singles[j].id}`);
      }
    }
    expect(merged).toEqual([]);
  });
});

describe('the course against the words the links tie to it', () => {
  interface Links { vocab: string[]; ayahs: [number, [number, number, number][]][] }
  const links = JSON.parse(readFileSync(COURSE_FILES.links, 'utf8')) as Links;
  const lines = readFileSync('quran/text/quran-uthmani.txt', 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  const byId = new Map(singles.map((v) => [v.id, v]));
  const shapes = new Map(singles.map((v) => [v.id, shape(v.arabic)]));
  const forms = singles.map((v) => ({ v, forms: letterForms(v.arabic) }));

  it('each entry matches its own words in the text, and no word of the text matches a different entry', () => {
    let own = 0;
    let oldFoldRefused = 0;
    const refused: string[] = [];
    const crossed = new Set<string>();
    const explained = new Set<string>();
    links.ayahs.forEach(([, raw], index) => {
      const tokens = lines[index].split('|')[2].split(' ');
      for (const [token, vocabIndex, kind] of raw) {
        // Links made because the written word is the entry (kinds "form" and "shared"), not by its dictionary form.
        if (kind !== 1 && kind !== 4) continue;
        const v = byId.get(links.vocab[vocabIndex]);
        const word = tokens[token];
        if (!v || !word) continue;
        // The strict comparison that makes a link: is this whole word the entry as written?
        if (!agrees(shape(word), shapes.get(v.id) ?? [], true)) continue;
        own += 1;
        if (!sameLetters(word, v.arabic) || compareWritten(word, v.arabic) === 'wrong') refused.push(`${v.id} at line ${index}`);
        if (baseLetters(word) !== baseLetters(v.arabic)) oldFoldRefused += 1;
        const wordForms = letterForms(word);
        for (const other of forms) {
          if (other.v.id === v.id || baseLetters(other.v.arabic) === baseLetters(v.arabic)) continue;
          if (![...other.forms].some((f) => wordForms.has(f))) continue;
          crossed.add(`${v.id} ${other.v.id}`);
          // The one fair way this can happen: the text writes a small alef, and a learner may leave it out.
          // Read as the full alef it stands for, the word matches its own entry alone.
          if (word.includes(cp(SMALL_ALEF)) && !sameLetters(word.replaceAll(cp(SMALL_ALEF), cp(ALEF)), other.v.arabic)) explained.add(`${v.id} ${other.v.id}`);
        }
      }
    });
    expect(own).toBeGreaterThan(10_000);
    expect(refused).toEqual([]);
    // The fold used before this module would have refused some of these words as answers.
    expect(oldFoldRefused).toBeGreaterThan(0);
    expect([...crossed].filter((c) => !explained.has(c))).toEqual([]);
    expect(crossed.size).toBeLessThanOrEqual(2);
  });
});
