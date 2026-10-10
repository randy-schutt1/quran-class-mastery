# The Qur'an text and its word-by-word grammar

Two reference files, downloaded on 2026-10-10 at the owner's request, so that ayahs from the whole Qur'an can be linked to the course's words. **Nothing in the app uses them yet.** They are not in the build and are not served by the hosted app.

**Never edit either file.** Tanzil's terms forbid changing the text, and every link made from these files is only as good as the files are. `quran/sources.json` records where each came from and its SHA-256; `tests/unit/quran-sources.test.ts` fails if either file differs from that record.

| File | What it is | Size |
|---|---|---|
| `text/quran-uthmani.txt` | Tanzil Project's Uthmani text, version 1.1: 6,236 ayahs in 114 surahs, one per line as `surah|ayah|text`, with Tanzil's copyright block at the end | 1.4 MB |
| `morphology/quran-morphology.txt` | For each part of each of the 77,429 words: its written form, part of speech, root (`ROOT:`) and dictionary form (`LEM:`). One line per part as `surah:ayah:word:part`, tab-separated | 6.3 MB |
| `morphology/UPSTREAM-README.md` | The morphology file's own readme, unchanged | |

## Where they came from, and on what terms

- **Text:** [tanzil.net](https://tanzil.net/download/), Uthmani, with pause marks, sajdah signs, rub-el-hizb signs and the tatweel under the small alef. Creative Commons Attribution 3.0. Verbatim copies only; the source must be named with a link to tanzil.net; the copyright block must stay in the file and be reproduced in anything that contains a substantial part of the text. **If the app later shows ayahs from this file, it must credit Tanzil Project and link to tanzil.net.**
- **Grammar:** [github.com/mustafa0x/quran-morphology](https://github.com/mustafa0x/quran-morphology), a fork of the [Quranic Arabic Corpus](https://corpus.quran.com) morphology v0.4 that writes it in Arabic script and corrects some roots and dictionary forms. The fork states no licence of its own. The corpus it derives from is published under the GNU General Public License and asks to be named as the source with a link to corpus.quran.com. The official v0.4 file was not used because its download page asks for an email address. **This is the less certain of the two files, both for licence and because it is one person's revision of the corpus.** It is a work of scholarship with known errors, not an authority.

## What was checked on arrival

- The text has 6,236 ayahs in 114 surahs and Tanzil's copyright block is intact.
- The same text fetched from quran.com (`text_uthmani`, the source the course's existing ayahs were checked against) is identical in 6,124 ayahs. The other 112 are the first ayah of each surah except 1 and 9: Tanzil's file puts the basmala in front of that ayah, and quran.com leaves a stray leading space there instead. Apart from that layout difference the two are the same text.
- The grammar file has a line for every ayah, 77,429 words and 130,030 parts, with no malformed lines. Its word count per ayah agrees with the text in 6,120 of 6,236 ayahs; the rest are the 112 basmala openings and four ayahs where the two files differ by one word (2:181, 8:6, 13:37, 37:130), which will need a look before those ayahs are linked.
- Neither file was read through by a person. Nobody compared the text with the printed mushaf.

## A first, rough look at linking

Not a result, only a sense of scale. Ignoring vowel marks, 337 of the course's 467 entries are spelled like a dictionary form in the grammar file, 52 more are spelled like a word that occurs in the text, and 78 match nothing directly (67 entries are written as more than one word). Matching without vowel marks will confuse different words that share letters, so these numbers overstate what can be linked safely. Matched words occur in a median of 38 ayahs each.
