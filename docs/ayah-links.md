# Ayahs across the Qur'an

Since 0.5.0 the app links the course's words to the whole Qur'an, not only to the 232 example ayahs that came with the course pack. This page says how the links are made, how far they can be trusted, and what was left out.

**Every link is made by rule from a grammar file. No person has checked any of them.** A link says "this word in this ayah is a form of this course entry". It does not say the word has the entry's listed meaning in that ayah.

## Numbers (course version 2026.10.10-1)

| | |
|---|---|
| Ayahs | 6,236 |
| Ayahs with at least one word that is a course entry | 6,081 |
| Ayahs in which at least half the words are course entries | 5,286 |
| Ayahs in which every word is a course entry | 218 |
| Words in the text | 77,433 |
| Words that are themselves a form of a course entry | 50,605 (65.4%) |
| Words with any link, counting particles written onto them ("and", "in", "for") | 57,796 (74.6%) |
| The same two, for usable entries only (one entry is held back) | 50,524 (65.2%) and 57,734 (74.6%) |
| Course entries linked to at least one ayah | 465 of 467 |
| Ayahs per linked entry, median | 39 |

The two entries with no ayah are verbs the grammar file does not record in that pattern anywhere in the Qur'an ("to return" in pattern IV, "to become green"). Twelve entries have fewer than five ayahs.

Links by kind: 34,436 by the written form, 15,188 by dictionary form, 18,591 attached particles, 770 parts of a phrase, 422 where the course lists one spelling under several entries.

## How a word is matched

`scripts/link-ayahs.mjs` reads the course (`course/pack.json`), Tanzil's text and the grammar file (`quran/`), and the rules (`course/link-rules.json`), and writes `course/ayah-links.json`. Running it again gives the same file; a test fails if the file is out of date.

1. **The text and the grammar file must describe the same words.** Four ayahs where they count words differently are left out whole (2:181, 8:6, 13:37, 37:130), and two single words spelled differently are left out.
2. **Spelling is compared strictly.** The same letters, the same doubled letters, and vowel marks that agree wherever both sides have one. The same letters with different vowels is never a match. Differences that are only conventions of writing are evened out first (the Uthmani sukun sign, the small alef, the long-vowel sign, final ya with or without dots, the run-on doubling mark on a word's first letter).
3. **Most specific match wins**: a phrase, then the word as written, then its dictionary form.
4. **Verbs are matched by root and pattern.** The grammar file names many verbs by a form that occurs in the Qur'an rather than the dictionary form the course lists, so the letters of the dictionary form are derived by rule from the root and pattern number and compared with the course's letters. Vowels are not compared for verbs. All 181 linked verb entries were read through by the build agent against the verb they matched.
5. **Verb lessons match only verbs; other lessons match only non-verbs**, with five named exceptions.
6. **One spelling, several entries.** Where the course teaches the same spelling twice ("this" and "these"), the word is linked to each and marked as one of several. The app shows the meanings you have started and does not use such a word for a meaning question.

## Judgment calls, all in `course/link-rules.json`

Thirty-three rules, each with its reason. The ones that are opinion rather than bookkeeping:

- **"What?" and "who?"** are also linked where the same word means "that which" or "the one who", or "whatever" and "whoever". That is 1,287 of the 1,390 words linked to "what?" and 789 of the 823 linked to "who?"; only 103 and 34 are questions. Remove `REL` and `COND` from those two rules to undo it.
- **"Not" (ma)** only where the grammar file marks a negative; **"if" (in)** only where it marks a condition; **"which?"** only as a question.
- **Salih and Hud** only where the grammar file marks a proper name, since the first is also the ordinary word "righteous".
- **"Yes"** only where the grammar file marks an answer particle (added 2026-10-18). Its letters also spell a noun for livestock, which had been linked three times by spelling and dictionary form.
- **Four entries are spelled in the course differently from the Qur'an text** ("but", "every", "father", "enemy"). They are matched against the text's spelling. The entries themselves were not changed, and each is worth a look in the workbook.

## Known weaknesses

- **Meaning is not checked.** "Religion" is linked wherever the word occurs, including where it means "judgment". The plural taught as "oaths" is also "right hands". Expect this for any word with more than one sense.
- **The grammar file is one revision of the Quranic Arabic Corpus**, by one person, with no stated licence. Its roots and dictionary forms have known errors.
- **Related words are not linked.** A verb entry is not linked to its verbal noun or participle, a noun not to its feminine where the grammar file lists that separately.
- **Vowels on verbs are not compared**, so a course verb whose vowels differ from the Qur'an's would still be linked.

## What it found in the course's own examples

The 232 example ayahs that came with the pack each mark a word as a course entry. Those marks were made by an earlier app from spelling alone. Compared with the grammar file:

| Verdict | Marks |
|---|---|
| The same word | 357 |
| A related word of the same root (a noun for a verb entry, a feminine form) | 65 |
| **A different word** | **15** |
| Cannot tell (the grammar file gives no root) | 6 |

The fifteen include "to promise" marked on a word meaning "its lentils", "to be evil" on "women", "religion" on "parents", and "to open" on "so search". Nine of them were in use in practice. Eleven have now been held back (four already were); they appear in Owner tools → Review with the reason. Nothing was deleted and no wording was changed. Course version went from 2026.10.09-1 to 2026.10.10-1; ayah links in use are 361 of 480, held back 119.

## In the app

- **Words in ayahs** lists every ayah with a form of a word you have started, the ones with the largest share of such words first, with counts for "every word linked", "half or more" and "at least one". It does not say a word is known. A second view lights only words recalled after a gap and not since lapsed.
- **A word's page** shows where it occurs across the Qur'an, shortest ayahs first.
- **Words-in-ayahs practice** draws on the course's own examples and on the ten shortest ayahs (22 words at most) that contain the word. Far more words can be asked in context than the 291 the course's examples covered.
- The text is credited to Tanzil Project by name, with a link, on Words in ayahs and in Settings. On a study card the last line of an ayah's box is its place, and for an ayah from Tanzil's text that place is a link to the ayah on tanzil.net (owner's decision, 2026-10-12: no source line on cards). The licence asks that the source be named and linked in the app.
- A course imported by hand does not get these links; they were made for the built-in course.

## One denominator (2026-10-11)

The numbers above are stated over **every word of the text as the app shows it**: all 6,236 ayahs, pause and prostration signs not counted as words, the basmala printed before a surah's first ayah not counted. The four ayahs the linker leaves out are in the total (50 words) and can never be linked. A word is counted once however many entries it is linked to.

The links file used to carry only the linker's own working total, 77,383 words, which leaves those four ayahs out, while the app's screen counted 77,433. Both were right about different things and they were easy to mix. The file now carries the whole-text counts as well (`textWords` and the fields beside it), made by the same script, and a unit test holds them to what the app computes. The app shows them, for usable entries, under "How far the course's words reach".

None of these is a share of the Qur'an that is understood, and none is the workbook's own figure of 80 to 85 percent, which states no method. They do not show that figure to be wrong. They show that these links, under these rules, do not reach it.
