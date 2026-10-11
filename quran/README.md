# The Qur'an text and its word-by-word grammar

Two reference files, downloaded on 2026-10-10 at the owner's request, so that ayahs from the whole Qur'an can be linked to the course's words. Since 0.5.0 the text is built into the app, unchanged, and the grammar file is used by `scripts/link-ayahs.mjs` to make `course/ayah-links.json`. The grammar file itself is not in the build. How the links are made and how far to trust them: [docs/ayah-links.md](../docs/ayah-links.md).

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

## The English verse translation (added 2026-10-10)

For exercises that put an ayah beside its English, the app can carry one verse translation: the text widely known as **Saheeh International**, taken from [QuranEnc.com](https://quranenc.com/en/browse/english_saheeh) under its key `english_saheeh`.

| File | What it is | In Git |
|---|---|---|
| `translation/en-saheeh.json` | One row per ayah (surah, ayah, translation, footnotes), exactly as QuranEnc delivers it | **No.** Fetched by `npm run translation:fetch`; reaches the owner's devices from private storage (below) |
| `sources.json` entry | Where it came from, its version, date, size and SHA-256 | Yes |
| `../course/translation-links.json` | The owner's confirmed links between a word of an ayah and its words in the translation. Positions only, no translation text | Yes, once there are some |

**Never edit the translation file.** Fetch it again instead. `npm run translation:check` compares the file on disk with the record.

`npm run translation:align` reads the translation and proposes, for every usable course entry, where its meaning stands in the verses it occurs in. It writes `work/translation-candidates.json`: positions in each verse and none of the translation's words, and not tracked. A proposal is not a link; only what the owner confirms in Owner tools → Translation is ever filed or used. It needs Node 22.18 or newer.

`npm run wbw:fetch` fetches a second, independent source for those proposals: the word-by-word English of the [Quranic Arabic Corpus](https://corpus.quran.com), one gloss for each word of the text in the order of the grammar file, from the corpus author's code repository at a pinned commit. It is saved as `wbw/word-by-word.txt`, recorded in `sources.json`, and never tracked. With it on the machine, each proposal also says whether a word of that gloss stands where the course meaning was found and, where the course meaning is not in the verse, where a word of the gloss stands. It is evidence for the person deciding and nothing else: never an answer, never shown in an exercise.

**The gloss's own words never leave this Mac** (owner's decision, 2026-10-11). That repository states no licence (the corpus's website says GNU GPL with terms of use), and the owner's permission may not cover it. What goes to private storage with the proposals is only the places the gloss points at, as positions in the verse; `npm run files:prepare` removes the gloss text and refuses to go on if any is left. On the owner's other devices the review screen therefore says that a second source agrees with a place, or marks the place it points at, and names the corpus, without showing what the gloss says. A build made on this Mac with `QCM_BUNDLE_TRANSLATION=1` still shows the gloss text, and is never published.

### On what terms, and where it may be (owner's decision, 2026-10-11)

**The owner has permission to use this translation for personal study, not commercially.** On that footing:

- It is **not in Git and not in the hosted app.** The hosted app has no login, so anything in it can be fetched by anyone who has the address. That would be handing it out, which personal use does not cover.
- It is kept in a **private storage bucket** in the owner's database project, which hands it only to a device that presents the sync code (`supabase/README.md`). A device with the code fetches it once and keeps it in the browser; every other device, and anyone without the code, gets nothing. `npm run files:upload` puts it there from this Mac and `npm run files:check` reads it back and confirms that it cannot be read without a code.
- Every build names the one translation it accepts, by the checksum recorded in `sources.json` (`translationPinned` in the course manifest). A device uses the text from storage only when it is that file exactly.
- `QCM_BUNDLE_TRANSLATION=1` builds the text itself into a copy, for work on this Mac. Such a build must never be published: the build refuses the flag on a host, and `npm run scan:hosted` fails if a published copy has the text or names it as built in.

Still true, and unchanged by that decision:

- **QuranEnc's terms** (on the page above) allow its translations to be downloaded and republished unchanged, provided the publisher and QuranEnc.com are named, the version number is stated, the transcript information is kept, notes are reported back, the copy is kept up to date, and no inappropriate advertising accompanies it. The app meets the naming, version and unchanged-text conditions wherever the text is shown.
- **QuranEnc currently titles this translation "English Translation - Noor International Center"**, not Saheeh International. The wording is the familiar Saheeh International text. Whether it is the same edition that Quran.com labels Sahih International has not been confirmed with the source.
- **Compared with Tanzil's copy** of the translation it names Saheeh International (`en.sahih`, last updated there in April 2011), ayah by ayah, by `npm run translation:compare`: of 6,236 ayahs, 3,176 have the same wording; 1,947 more have the same words with different punctuation or capitals; 1,113 differ in at least one word. Most of that is the newer text's extra explanations in square brackets: with everything in brackets set aside on both sides, 5,597 ayahs (89.8%) read the same. That fits one translation in an earlier and a later edition. It is not the same text word for word. Tanzil's file is kept on this Mac only (`translation/tanzil-en-sahih.txt`, not tracked, never built in, never uploaded); the counts are in `sources.json`.
- **Publishing it to anyone else would need more than this.** The print edition reserves all rights, and Tanzil, which also distributes this translation, allows non-commercial use only. Nothing here does that.
- **Whether hiding a word of the translation on screen is acceptable** under "no modification" is not stated anywhere. The stored text is never changed and the verse is shown whole once a card is answered.

Until the translation is on a device, every exercise that would use it falls back to one that needs no translation, and nothing is shown as a translation of an ayah.

### How it is used

- The text is stored and shown byte for byte: macrons, quotation marks, the translators' square brackets and the footnote marks. Square brackets around a number are a footnote mark; around words they are words the translators supplied. Neither is ever hidden as an answer or matched against a course meaning.
- Verses are keyed by `surah:ayah` in the order of Tanzil's text. The fetch stops if any surah has a different number of ayahs. The translation gives the basmala only as 1:1, so nothing has to be removed in front of other surahs, and no English basmala is ever made up.
- Wherever it is shown it is credited: the translation's name, QuranEnc.com with a link, and the version number.
- A new version is fetched on purpose (`npm run translation:fetch`). The fetch says how many ayahs changed and keeps the version it replaced beside the new one as `translation/en-saheeh.previous.json` (not tracked). `npm run translation:links` then keeps each confirmed link whose verse reads exactly as it did, and sends back to review each one whose verse changed. File the decisions made on a device first (Owner tools → Translation → Download decisions, then `npm run translation:links -- --apply <file>`): a decision still only on the devices and in the cloud copy belongs to the old version and is not used with the new one. Then `npm run translation:align` and `npm run files:upload`, and publish the build that names the new version; a device goes on using the old text with the old build until both have arrived.
- The owner's decisions about links travel between the owner's devices with sync, as positions and ids only. For one link the newest decision stands on every device, and a decision taken back is taken back everywhere.
