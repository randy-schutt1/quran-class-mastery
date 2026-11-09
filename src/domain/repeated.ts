import { readAyah, type QuranAyah, type QuranIndex } from './quran';

// The ayahs the Qur'an repeats word for word, as the Top 50 Verses list ranks them. The file that ships with the
// app (course/repeated-ayahs.json, made by scripts/course-merge-yaqeen.mjs) holds places only; the text is read
// from Tanzil's, like every other ayah. A repeat is one ayah however many places it stands in.

export interface RepeatedFile {
  format: 'qcm-repeated-ayahs';
  version: 1;
  quran: { sha256: string };
  items: { rank: number; refs: string[]; inside: { ref: string }[]; bookCount: number; transliteration?: string }[];
}

export function isRepeatedFile(value: unknown): value is RepeatedFile {
  const v = value as Partial<RepeatedFile> | null;
  return !!v && v.format === 'qcm-repeated-ayahs' && v.version === 1 && Array.isArray(v.items) && typeof v.quran?.sha256 === 'string';
}

export interface RepeatedAyah {
  rank: number;
  /** The first place it stands, for its text. */
  ayah: QuranAyah;
  /** Every place it stands as a whole ayah. */
  places: string[];
  /** Places where it is part of a longer ayah. */
  inside: string[];
  /** How many times the list says it is repeated. */
  bookCount: number;
  transliteration: string | null;
  words: number;
  /** Words that are themselves a form of an entry in the chosen set (see readAyah). */
  linked: number;
}

/** The list against the text, with how many words of each are forms of entries in the chosen set. Empty if the file is for another text. */
export function repeatedAyahs(file: RepeatedFile, index: QuranIndex, knows: (vocabId: string) => boolean): RepeatedAyah[] {
  if (file.quran.sha256 !== index.textSha256) return [];
  const byRef = new Map(index.ayahs.map((a) => [`${a.surah}:${a.ayah}`, a]));
  const out: RepeatedAyah[] = [];
  for (const item of file.items) {
    const ayah = item.refs.map((r) => byRef.get(r)).find((a): a is QuranAyah => !!a);
    if (!ayah) continue;
    out.push({
      rank: item.rank,
      ayah,
      places: item.refs,
      inside: item.inside.map((x) => x.ref),
      bookCount: item.bookCount,
      transliteration: item.transliteration ?? null,
      words: ayah.words,
      linked: readAyah(ayah, knows).readable,
    });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/** The places of the repeated ayahs whose every word is a form of an entry in the chosen set. */
export function repeatedSummary(list: RepeatedAyah[]): { total: number; everyWord: number; places: number; placesEveryWord: number } {
  const every = list.filter((r) => r.words > 0 && r.linked === r.words);
  return { total: list.length, everyWord: every.length, places: list.reduce((n, r) => n + r.places.length, 0), placesEveryWord: every.reduce((n, r) => n + r.places.length, 0) };
}
