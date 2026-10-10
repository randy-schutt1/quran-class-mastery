# Decisions waiting for you

Nothing here blocked the local build. Each item is something only you can decide or do. Prepared material is named so you can review it before saying yes.

| # | Decision | What is ready | What happens if you say yes | Current state |
|---|---|---|---|---|
| 1 | ~~Merge `build/local-platform` into `main`~~ | Done 2026-10-10 at your request: [pull request 1](https://github.com/randy-schutt1/quran-class-mastery/pull/1) | — | Merged. `main` is the working app and is what the hosted site is built from |
| 2 | ~~Whether the hosted copy carries the course~~ | Decided 2026-10-10: the course is fixed into the app everywhere | — | Done. https://quran-class-mastery.vercel.app has the course built in; nothing to import on the phone |
| 3 | **Test on the physical iPhone** | Checklist below; the https address now exists | You confirm or report what breaks | Not done; needs the device |
| 4 | **Wire into the Forge Portal** | `docs/forge/forge-portal-entry.snippet.txt` and `docs/forge/forge-card.snippet.txt`; port 3036 is unused there | The card launches `./start.sh` | Not applied. The portal repository is on branch `codex/forge-resource-os` with five uncommitted files, and its launcher is tied to live daemons, so I left it alone |
| 5 | **Review held-back and noted content** | Owner tools → Review, with evidence per record. Also `course/link-rules.json`: 32 rules for the Qur'an-wide links, each with its reason | Each decision is stored with your note; corrections create a new revision | 1 word held back, 36 spelling notes, 119 example links held back (11 added on 2026-10-10 because the grammar file shows a different word). The Qur'an-wide links are unreviewed |
| 7 | ~~Put the course text in the private GitHub repository~~ | Decided 2026-10-10 with item 2 | — | Done. `course/pack.json` is committed. The PDFs are still not in the repository |
| 6 | ~~Switch sync on for real~~ | Done 2026-10-10 at your request: schema applied, exposed through the API, builds configured, deployed as 0.4.0, checked end to end | — | Live. **Your part:** on the Mac open Settings → Sync → "Turn on sync on this device", copy the code, and paste it in the same place on the phone |

## Item 2: what was decided

You chose to fix the workbook's course into the app rather than build a separate course pack. So the hosted copy serves the word lists and ayah examples (not the PDFs) to anyone who has the address. The address is unlisted and marked not to be indexed. The workbook is marked personal use, not for distribution; if that ever matters, `npm run build:public` followed by a deploy publishes a copy without the course, and removing the file from the repository's history is a separate job.

## Item 3: iPhone checklist

1. Open the https address in Safari. Complete setup.
2. The course should already be there. Confirm the counts in Owner tools: 466 of 467 words, 232 of 232 examples.
3. Share → Add to Home Screen. Open from the icon.
4. Study a session. Close the app fully and reopen: the session or its summary is still there.
5. Turn on Airplane Mode. Open from the icon, study, close, reopen.
6. Check that Arabic is large enough and that buttons are comfortable with one thumb; that the keyboard does not cover the Check button in typed recall.
7. Library: add the workbook PDF, follow a word's source link. Note whether the page shows inline or needs "Open in a new tab".
8. Settings → Download backup (with the course). Then restore it. Confirm the counts.
9. After a week: confirm nothing was cleared by iOS.

## Item 5: the records

- **Held back (1)**: Part II, list 3, the entry with two spellings of a name; workbook PDF page 85, printed page 73. Evidence and the page link are in the review dialog.
- **Spelling notes (36)**: entries ending in the letter the workbook prints with a small alef above it. Five were seen at 300 dpi on PDF page 181; 31 follow the same pattern and were not individually compared. Filter Words by "Has a spelling note".
- **Ayah links (108)**: Owner tools → Review → Ayah links held back. Each shows the ayah, the highlighted word, the entry it is linked to, and why it was held back.

## Already authorised and done

Local build, dependency installs, tests, source copies, private GitHub storage of code and documentation. On 2026-10-10: publication to Vercel, the `quran_mastery` schema in Supabase, and the course fixed into the app and committed.
