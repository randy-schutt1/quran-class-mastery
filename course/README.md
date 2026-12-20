# The built-in course

## Where the files are (from 2026-12-19)

The repository is **public**. It was described here and in `docs/decision-log.md` as private; it is not. Asked on 2026-12-19, the owner chose to take the course out of the repository rather than make the repository private. So the three files made from the books are no longer tracked:

| File | Made from | Where it is now |
|---|---|---|
| `pack.json` | the workbook's lists and ayah examples, and the Yaqeen Books lists | `private-content/course/pack.json` |
| `ayah-links.json` | the pack: every word of the Qur'an tied to its entries, in its order | `private-content/course/ayah-links.json` |
| `repeated-ayahs.json` | the Yaqeen Top 50 Verses list: its choice, ranks, counts and transliteration | `private-content/course/repeated-ayahs.json` |

`private-content/` is ignored by Git and lives on the owner's Mac. Every script and test reads these paths from `scripts/course-files.mjs`; `.gitignore` also keeps the old paths in this folder out of Git, and `npm run scan -- --git` fails if any of the three is tracked again. What stays tracked here is the project's own: this file and `link-rules.json` (rules the build agent wrote; they quote a few of the course's meanings by way of reason).

- **On the Mac with the private files:** every build carries the same course as before.
- **In a checkout without them** (a clone from GitHub): the build makes a copy with no course built in, as `npm run build:public` does, and the app asks for a pack file. The unit tests that read the real course cannot run there.
- **Publishing:** `npm run deploy` from the Mac uploads these three files, and nothing else from `private-content/` (`.vercelignore`), and Vercel builds with them. A production build on Vercel without them stops rather than publish the site with no course, so a merge into `main` no longer publishes by itself: the build Vercel starts from GitHub fails, and the site stays as it was until `npm run deploy`.
- The files are still in the repository's history and on its other branches (`handoff.md`, External blockers).

`pack.json` is the course every copy of the app ships with: the word lists and ayah examples from the workbook "How to understand 85% of the Qur'an", Parts I–III. The owner decided on 2026-10-10 to fix it into the app so nothing has to be installed, on this Mac, on the hosted site or on a phone.

- 35 lessons, 467 words, 232 ayah examples (version 2026.10.10-1). One word is held back and 36 carry a spelling note; 119 of the 480 example links are held back; see [docs/content-audit.md](../docs/content-audit.md) for what was and was not checked. Nothing in it has been verified by the owner or a teacher.
- The text was copied unchanged from the inherited pack. The audit added a status and evidence to each record; it corrected nothing.
- The build copies this file to `public/course/` (generated, ignored by Git) together with a small manifest holding its SHA-256. The app checks that hash before installing.
- The workbook is marked personal use, not for distribution. This file was in the repository until 2026-12-19, which was described as private but is public (see above); it is now kept on the owner's Mac only, and is served by the hosted app at an unlisted address. The PDFs themselves are not in the repository and are not served.

## The other files

- `ayah-links.json` ties the words of every ayah of the Qur'an to the entries of this course. It is made by `scripts/link-ayahs.mjs` from this pack, the files in `quran/` and the rules below. Do not edit it; a test fails if it is out of date. See [docs/ayah-links.md](../docs/ayah-links.md).
- `link-rules.json` holds the hand-written rules for entries that cannot be matched by spelling alone, each with its reason. They are the build agent's judgment and should be read by the owner or a teacher.

`npm run link:ayahs` does two things: it holds back any of the pack's own example links that the grammar file shows to be a different word (status and note only; nothing is deleted or corrected), then writes the links file.

## The Top 500 lists and the repeated ayahs (from 2026.11.09-1)

From version 2026.11.09-1 the pack also holds two parts from three Yaqeen Books lists (Quran Memorization Guide), which the owner keeps in `private-materials/` (`docs/decision-log.md`, 2026-11-09):

- **Part IV, Common words:** words of the Top 500 Words list that are not in the workbook. Their ids start `yq-w-`.
- **Part V, Common phrases:** phrases of the Top 500 Phrases list. Their ids start `yq-p-`.
- Workbook entries the list names carry `lists`, `transliteration`, `frequency` and, for a verb, `forms`. Nothing else about them changes.
- `repeated-ayahs.json` lists the places of the 50 ayahs the Top 50 Verses list ranks: places and transliteration only, no Arabic. The app reads the text from Tanzil's.

Every Arabic word or phrase in these parts was taken from Tanzil's text or the grammar file, where it agrees with the book's. The book's own Arabic cannot be used as text.

These entries carry `linkAs`, which keeps them from taking a word from the workbook (`scripts/link-ayahs.mjs`):

- `after`: linked only to words the workbook's entries leave without a link.
- `over`: laid over its words, each word keeping its own link.

To make them again:

```bash
npm run extract:yaqeen   # reads the PDFs into private-content/yaqeen-*.json; review lists in work/yaqeen/
npm run course:yaqeen    # adds Parts IV and V to pack.json, writes repeated-ayahs.json, remakes the links
node scripts/course-merge-yaqeen.mjs --check
```

The merge first takes out whatever it added before, so it can be run again. It must be run after `course:update`, which copies the workbook's pack alone.

## Changing it

The file is the source of truth; do not edit it by hand. To refresh it after re-running the audit on the Mac that has the private materials:

```bash
npm run audit:content   # rewrites private-content/quran-class-mastery-pack.v2.json
npm run course:update   # copies it to private-content/course/
npm run link:ayahs      # holds back contradicted example links again, and remakes the links
```

Give the pack a new `version` when its content changes. Devices that already have the built-in course replace it with the new one on their next launch; a course imported by hand is never replaced.

## `translation-links.json` (from 0.7.0)

The owner's confirmed links between one word of an ayah and the words that render it in the English verse translation. It holds positions only, never translation text. It is made by `npm run translation:links -- --apply <file>` from decisions downloaded in Owner tools → Translation; do not edit it by hand. It belongs to one exact version of the translation: if a newer version is fetched, the links go back to review. The file does not exist until some links have been confirmed. See [quran/README.md](../quran/README.md) for the translation itself.

