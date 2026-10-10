# The built-in course

`pack.json` is the course every copy of the app ships with: the word lists and ayah examples from the workbook "How to understand 85% of the Qur'an", Parts I–III. The owner decided on 2026-10-10 to fix it into the app so nothing has to be installed, on this Mac, on the hosted site or on a phone.

- 35 lessons, 467 words, 232 ayah examples. One word is held back and 36 carry a spelling note; see [docs/content-audit.md](../docs/content-audit.md) for what was and was not checked. Nothing in it has been verified by the owner or a teacher.
- The text was copied unchanged from the inherited pack. The audit added a status and evidence to each record; it corrected nothing.
- The build copies this file to `public/course/` (generated, ignored by Git) together with a small manifest holding its SHA-256. The app checks that hash before installing.
- The workbook is marked personal use, not for distribution. This file is in a private repository and is served by the hosted app at an unlisted address. The PDFs themselves are not in the repository and are not served.

## Changing it

The file is the source of truth; do not edit it by hand. To refresh it after re-running the audit on the Mac that has the private materials:

```bash
npm run audit:content   # rewrites private-content/quran-class-mastery-pack.v2.json
npm run course:update   # copies it here
```

Give the pack a new `version` when its content changes. Devices that already have the built-in course replace it with the new one on their next launch; a course imported by hand is never replaced.
