# Decisions waiting for you

Nothing here blocked the local build. Each item is something only you can decide or do. Prepared material is named so you can review it before saying yes.

| # | Decision | What is ready | What happens if you say yes | Current state |
|---|---|---|---|---|
| 1 | ~~Merge `build/local-platform` into `main`~~ | Done 2026-10-10 at your request: [pull request 1](https://github.com/randy-schutt1/quran-class-mastery/pull/1) | — | Merged. `main` is the working app and is what the hosted site is built from |
| 2 | ~~Whether the hosted copy carries the course~~ | Decided 2026-10-10: the course is fixed into the app everywhere | — | Done. https://quran-class-mastery.vercel.app has the course built in; nothing to import on the phone |
| 3 | **Test on the physical iPhone** | Checklist below; the https address now exists | You confirm or report what breaks | Not done; needs the device |
| 4 | ~~Wire into the Forge Portal~~ | Done 2026-10-10 at your request | — | Listed under Personal Projects on the portal (http://localhost:3010); its Launch button starts the app on port 3036. The change is committed in the portal's folder but **not pushed**, because that branch also holds another session's unpushed commits |
| 5 | **Review held-back and noted content** | Owner tools → Review, with evidence per record. Also `course/link-rules.json`: 32 rules for the Qur'an-wide links, each with its reason | Each decision is stored with your note; corrections create a new revision | 1 word held back, 36 spelling notes, 119 example links held back (11 added on 2026-10-10 because the grammar file shows a different word). The Qur'an-wide links are unreviewed |
| 7 | ~~Put the course text in the private GitHub repository~~ | Decided 2026-10-10 with item 2 | — | Done. `course/pack.json` is committed. The PDFs are still not in the repository |
| 6 | ~~Switch sync on for real~~ | Done 2026-10-10 at your request: schema applied, exposed through the API, builds configured, deployed as 0.4.0, checked end to end | — | Live. **Your part:** on the Mac open Settings → Sync → "Turn on sync on this device", copy the code, and paste it in the same place on the phone |

| 8 | **Merge and publish 0.7.0 (the Path in steps)** | [Pull request 5](https://github.com/randy-schutt1/quran-class-mastery/pull/5), squash-merged as `eb4df22`; checks in `log.md` | The hosted site and the phone have the new Path. Words already introduced stay as they are | **Done 2026-10-11**, on your "merge and publish". Take a backup before studying in it |
| 9 | **The ten choices the plan left to you** (its section 10) | Each was taken as the plan recommended and is a setting or a line in `src/domain/path-config.ts` | Nothing; say which to change | Taken by default, not confirmed by you |
| 10 | ~~Permission for the verse translation~~ | Decided 2026-10-11: you have permission to use it, and the course PDFs, for personal study and not commercially | — | **Built as 0.8.0.** Neither is in Git or the hosted app. Both are kept in a private bucket in "Personal Projects" and reach a device that has your sync code (`quran/README.md`, `supabase/README.md`). The word-by-word gloss's words stay on the Mac; only the places it points at travel. Publishing the translation to anyone else would still need the publisher |
| 11 | **Confirm translation links, lesson by lesson** | Owner tools → Translation, on any device that has your sync code. Two per word are enough. Your decisions travel to your other devices | Gap-fill exercises in both languages, and the "notice the wording" card, appear for those words | 0 confirmed |
| 12 | **Merge and publish 0.7.1 (the rest of the plan)** | [Pull request 6](https://github.com/randy-schutt1/quran-class-mastery/pull/6), squash-merged as `8969e76`; checks in `log.md` | The hosted site has tiles for every multi-part entry, stages reopening after a hard check, in-ayah recall at the milestone on reviewed links, and the guard on loading again after a deployment. Nothing of the translation or the word-by-word gloss is published | **Done 2026-10-11**: asked, and you answered "Merge and publish" |
| 13 | ~~Switch on the private files (0.8.0)~~ | Done 2026-10-11 on your "Yes, all of it" and "Yes, merge if the check passes" | — | The migration is applied, the files-only test code registered, 9 objects (186.6 MB) uploaded and read back whole, and nothing readable without a code. [Pull request 7](https://github.com/randy-schutt1/quran-class-mastery/pull/7) merged. **Your part:** on each device open Settings → Sync; a device that already has your code needs nothing, and a new one needs the code pasted once |
| 14 | ~~Switch on the profile (0.9.0)~~ | Done 2026-10-11 on your "Yes, apply and publish" | — | The migration is applied and read back, and 0.9.0 is live ([pull request 9](https://github.com/randy-schutt1/quran-class-mastery/pull/9)). **Your part:** on a device that has your sync code, Settings → Your profile → "Choose a passphrase"; then type it on your other copies |

## Item 9: the ten choices, as taken

1. The readiness gate and the slower pace: on. 2. The daily new-word limit applies on the Path. 3. Entries spelled the same are one prompt; order inside a lesson is unchanged. 4. Meaning-in-ayah on unconfirmed links is practice only. 5. Arabic is supplied by choosing. 6. Translation from QuranEnc, pinned, local builds only. 7. Two confirmed links per word, by you. 8. Meaning-to-Arabic is part of every step, by choosing. 9. Typed recall is the default. 10. Everything already reached stays open.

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

## Added 2026-10-11, with the branch `learning-upgrades`

| # | Decision | What is ready | What happens if you say yes | Current state |
|---|---|---|---|---|
| 12 | **Merge the branch `learning-upgrades`** | The branch, local only; [learning-upgrades-run/completion-report.md](learning-upgrades-run/completion-report.md) | It is pushed, merged into `main`, and Vercel publishes it. The version becomes 0.11.0. Then `npm run scan:hosted` and `npm run e2e:hosted` | **Done 2026-10-12**, on the owner's "Merge and publish": pull request 11, 0.11.0, live checks in `log.md` |
| 13 | **Bring the copy on port 3036 up to that version** | 0.11.0 is published | The published `main` is built in a scratch folder and copied over `./out` | **Done 2026-10-12**, on the owner's "Yes, update the copy on port 3036": 0.11.0, build `mv530095` |
| 18 | **Bring the copy on port 3036 up to 0.11.1** | 0.11.1 is published (pull request 12) | The published `main` is built in a scratch folder and copied over `./out` | **Done 2026-10-12**, on the owner's "Yes, update the copy on port 3036": 0.11.1, build `mv5abx43` |
| 14 | **A qualified reader for the course and for new teaching content** | [content-review-packet.md](learning-upgrades-run/content-review-packet.md), [pilot-spec.md](learning-upgrades-run/pilot-spec.md), [unseen-assessment-spec.md](learning-upgrades-run/unseen-assessment-spec.md) | The first lesson's pilot and the unseen-context assessment can be written and then built | No reviewer named |
| 15 | **Rights**: the course on the hosted site, the translation, the links, a reviewer's text | Section B of the content review packet | Whatever you decide is recorded and the app keeps to it | Open; present behaviour unchanged |
| 16 | **Run the four-week evaluation** | [evaluation-protocol.md](learning-upgrades-run/evaluation-protocol.md) | You pick a day 0 and study as usual; the attempts CSV carries what the report needs | Not started |
| 17 | **Whether a flashcard turned over and left unmarked should be saved as a miss when the session is ended** | Known issue L68, decision log | If no: such a card is left unsaved, and the word may be asked afresh the same day with its answer already seen | Built as "saved as shown" |
