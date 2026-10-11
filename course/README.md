# The built-in course

`pack.json` is the course every copy of the app ships with: the word lists and ayah examples from the workbook "How to understand 85% of the Qur'an", Parts I–III. The owner decided on 2026-10-10 to fix it into the app so nothing has to be installed, on this Mac, on the hosted site or on a phone.

- 35 lessons, 467 words, 232 ayah examples (version 2026.10.10-1). One word is held back and 36 carry a spelling note; 119 of the 480 example links are held back; see [docs/content-audit.md](../docs/content-audit.md) for what was and was not checked. Nothing in it has been verified by the owner or a teacher.
- The text was copied unchanged from the inherited pack. The audit added a status and evidence to each record; it corrected nothing.
- The build copies this file to `public/course/` (generated, ignored by Git) together with a small manifest holding its SHA-256. The app checks that hash before installing.
- The workbook is marked personal use, not for distribution. This file is in a private repository and is served by the hosted app at an unlisted address. The PDFs themselves are not in the repository and are not served.

## The other two files

- `ayah-links.json` ties the words of every ayah of the Qur'an to the entries of this course. It is made by `scripts/link-ayahs.mjs` from this pack, the files in `quran/` and the rules below. Do not edit it; a test fails if it is out of date. See [docs/ayah-links.md](../docs/ayah-links.md).
- `link-rules.json` holds the hand-written rules for entries that cannot be matched by spelling alone, each with its reason. They are the build agent's judgment and should be read by the owner or a teacher.

`npm run link:ayahs` does two things: it holds back any of the pack's own example links that the grammar file shows to be a different word (status and note only; nothing is deleted or corrected), then writes the links file.

## Changing it

The file is the source of truth; do not edit it by hand. To refresh it after re-running the audit on the Mac that has the private materials:

```bash
npm run audit:content   # rewrites private-content/quran-class-mastery-pack.v2.json
npm run course:update   # copies it here
npm run link:ayahs      # holds back contradicted example links again, and remakes the links
```

Give the pack a new `version` when its content changes. Devices that already have the built-in course replace it with the new one on their next launch; a course imported by hand is never replaced.

## `translation-links.json` (from 0.7.0)

The owner's confirmed links between one word of an ayah and the words that render it in the English verse translation. It holds positions only, never translation text. It is made by `npm run translation:links -- --apply <file>` from decisions downloaded in Owner tools → Translation; do not edit it by hand. It belongs to one exact version of the translation: if a newer version is fetched, the links go back to review. The file does not exist until some links have been confirmed. See [quran/README.md](../quran/README.md) for the translation itself.

