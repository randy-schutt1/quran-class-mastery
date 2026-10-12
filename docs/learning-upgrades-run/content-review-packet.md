# P04. Content and rights review packet

**Status: READY FOR REVIEW. Nothing here has been reviewed, approved or changed.** This is the queue a qualified reader and the owner would work through, in risk order, with what each decision would unlock. Counts were read from the files named below on 2026-10-11; nothing in the course was edited to produce them.

This page holds no course text, no Arabic and no translation text. Entries, lessons and ayahs are named by id and count. The reviewer works in the app (Owner tools, Review) and in the workbook itself.

## What exists, and under what

| File | Identity | What its status establishes |
|---|---|---|
| `course/pack.json` | `htu85-parts-1-3`, version `2026.10.10-1`; 35 lessons, 467 entries, 232 ayah examples | Text inherited from an earlier pack. 408 entries tied to their workbook page by an automated check of gloss and consonants; 59 compared by eye by the build agent. **None compared by the owner or a teacher.** |
| Workbook PDF | SHA-256 begins `549c1cd1472c3525`; 267 pages | The source of every entry. Held on this Mac and in private storage; never in Git or a published build. |
| `quran/text/quran-uthmani.txt` | Tanzil Uthmani 1.1; SHA-256 begins `7f30c647331a6110` | Byte-for-byte what was downloaded. Shown unchanged and credited. |
| `quran/morphology/quran-morphology.txt` | A revision of Quranic Arabic Corpus morphology 0.4; SHA-256 begins `742bfac59941b2cb` | The grammar file the links are made from. **The revision states no licence.** |
| `course/ayah-links.json` | Made by `scripts/link-ayahs.mjs` from the three files above and `course/link-rules.json` | Links between written forms, by rule. **No person has checked any link.** A link does not say the word carries the entry's meaning there. |
| Verse translation | QuranEnc `english_saheeh`; SHA-256 begins `f67127220000a4b9`; not tracked | Checksum-pinned, shown unchanged and credited. Used only through links the owner confirmed one by one. |
| Word-by-word gloss | SHA-256 begins `f732efe12ed56c36`; not tracked | Evidence for reviewing translation links only. Its words never leave this Mac. **Its repository states no licence.** |

An entry's `source-provided` status and its inherited `verified` flag are the source's own assertion. A `source-checked` ayah text means its wording matched a published text. Neither is a scholar's review, and neither says anything about what a marked word means where it stands.

## Queue A. Content, for a qualified reader of Arabic and of the Qur'an

In the order that most reduces the risk of teaching something wrong.

| # | What | How much | What the reader decides | What it unlocks |
|---|---|---|---|---|
| A1 | The one entry held back | 1 entry, `htu85-p2-l03-007` (lesson `part-2-l03`): the pack has two spellings of a name in the opposite positions to the workbook's page | Which is right | The entry returns to practice, or is rejected |
| A2 | Held example links | 119 of 480 (Part I 54 of 144, Part II 31 of 168, Part III 34 of 168). Most in `part-1-l06` (15), `part-3-l16` (11), `part-1-l03` (10) | For each: is the marked word the entry, a related word, or a different word | Each confirmed link returns to ayah practice; the rest stay out |
| A3 | Spelling notes | 36 entries (Part I 8, Part II 3, Part III 25) where the workbook prints a mark the pack text lacks, 31 of them flagged by pattern only | The correct spelling of each | A corrected entry is a new content revision; history is kept |
| A4 | Vowel marks | 408 entries whose marks were never compared with the page | Mark-by-mark agreement with the workbook | The first statement that any entry's diacritics were checked by a person |
| A5 | Entries sharing a spelling or a gloss | 10 entries under 5 shared spellings; 30 entries that share a gloss with another | Whether the glosses as given are enough to tell them apart, and what does tell them apart | The contrasts a concept card would state (see `pilot-spec.md`) |
| A6 | Rules of judgment in `course/link-rules.json` | 32 rules, among them linking two question words also where they are relatives or conditionals | Whether each rule is sound | Confidence in, or removal of, several thousand links |
| A7 | Contextual sense, for any ayah used to teach | Only the ayahs chosen for the pilot and for the reserved sets | Whether the marked word carries the taught sense there | Those ayahs, and no others, may carry a meaning question |
| A8 | New teaching content | The pilot's 2 to 3 concept cards and 6 to 10 exercises, to be written by or with the reader | Explanation, contrasts, examples, wrong options, accepted answers | The pilot (gate G01) |
| A9 | Assessment key | 12 passages per sitting | The draw, the accepted senses, the relationship key, the three levels of phrase meaning | The unseen-context assessment |

Nothing in A1 to A6 needs new code. Each decision is recorded in Owner tools with the reviewer's name, the date, the method and the source page, which is what the app already stores as evidence. A9 and A8 need the reviewer first and code second.

**What the reader is not asked to do:** correct Qur'an text (it is Tanzil's, unchanged, and stays so), correct the translation (shown unchanged; a disagreement is recorded as a note against the link), or approve anything in bulk.

## Queue B. Rights, for the owner

These are decisions, not checks. Until each is made the present, narrower behaviour stays.

| # | Question | What is true today | What stays closed until it is decided |
|---|---|---|---|
| B1 | May the extracted course (`course/pack.json`) be served by the hosted app? | It is, by the owner's decision of 2026-10-10, at an unlisted address. The workbook is marked personal use, not for redistribution. An unlisted, no-index site can be fetched by anyone who has the address. | Any wider sharing of the address or the repository. This run changes nothing here. |
| B2 | May the verse translation be shown beyond the owner's devices? | No. It is in private storage and never in a published build; `npm run scan:hosted` fails if it is on the host. | Building it into the site. |
| B3 | Under what terms may data derived from the morphology file (the links) be published? | The links are in the repository and the hosted app. The revision used states no licence; the corpus it derives from publishes terms of its own. | Describing the links as openly licensed, or publishing them apart from the app. |
| B4 | Who owns a reviewer's explanations and keys, and where may they be shown? | No such content exists. The gate requires recorded rights with evidence, and compares their reach with the copy of the app (`mayShow`). | Putting reviewed content anywhere but private storage. |
| B5 | May the word-by-word gloss be used at all beyond this Mac? | No, by the owner's decision of 2026-10-11. | Carrying its text to another device. |

## What would make a claim true

| Claim | What it would take |
|---|---|
| "The course's entries were checked against the workbook by a person" | A1, A3 and A4 complete, with the evidence recorded per entry |
| "The ayah examples mark the right words" | A2 complete |
| "The grammar explanations were reviewed" | A8, with `mayShow` returning yes for each card |
| "Understanding of unfamiliar phrases was measured" | A9, a sitting taken, and its three scores reported with their counts |
| "The app covers N percent of the Qur'an's words" | Already answerable, as a count of links: see Words in ayahs, "How far the course's words reach". It is not a share understood. |
