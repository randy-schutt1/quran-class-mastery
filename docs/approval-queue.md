# Decisions waiting for you

Nothing here blocked the local build. Each item is something only you can decide or do. Prepared material is named so you can review it before saying yes.

| # | Decision | What is ready | What happens if you say yes | Current state |
|---|---|---|---|---|
| 1 | **Merge `build/local-platform` into `main`** | Branch pushed; all checks listed in the morning report | I open a pull request and merge it, or you merge it yourself | Waiting. `main` holds the planning baseline only |
| 2 | **Whether the hosted copy carries the course** | Hosted at https://quran-class-mastery.vercel.app **without** the course (option A below), deployed 2026-10-10 at your request | Options B or B2 below would put the course text on the host | Deployed without the course. On the phone, import the pack once or restore a backup that includes the course. Say so if you want option B instead |
| 3 | **Test on the physical iPhone** | Checklist below; the https address now exists | You confirm or report what breaks | Not done; needs the device |
| 4 | **Wire into the Forge Portal** | `docs/forge/forge-portal-entry.snippet.txt` and `docs/forge/forge-card.snippet.txt`; port 3036 is unused there | The card launches `./start.sh` | Not applied. The portal repository is on branch `codex/forge-resource-os` with five uncommitted files, and its launcher is tied to live daemons, so I left it alone |
| 5 | **Review held-back and noted content** | Owner tools → Review, with evidence per record | Each decision is stored with your note; corrections create a new revision | 1 word held back, 36 spelling notes, 108 ayah links held back |
| 7 | **Put the course text in the private GitHub repository** | Nothing needed; one commit | A fresh clone would build with the course, and any build from GitHub would contain it | Not done. You asked for no import step, which the local build now gives you. Committing the text is a separate, hard-to-undo step, and the project rules you wrote said to keep it out of GitHub, so I left it for you to decide |
| 6 | **Cloud sync** | Schema `quran_mastery` applied to the Supabase project "Personal Projects" on 2026-10-10 at your request, tested locally and on the live database; see `supabase/README.md` | A further build: sign-in, outbox, merge, two-device test. Needs your choice of sign-in method | Database side ready and locked (empty allowlist, not exposed through the API). App side not built; the app still sends nothing |

## Item 2: options for the phone

Since 0.2.0 the course is built into the app on this Mac. **Option A is what is deployed.** A hosted copy can go either way:

| Option | Effort | Trade-off |
|---|---|---|
| **A. Hosted without the course, unlisted address** (recommended to start) | One deploy from GitHub | Anyone with the address gets an empty app. On the phone you import the pack once (AirDrop the file, or restore a backup that includes the course). Nothing of the workbook is published |
| B. Hosted with the course built in, behind deployment protection | A deploy from this Mac plus a protection setting | No import on the phone. The course text sits on the host, reachable only after sign-in. Depends on your plan's protection features. The workbook is marked personal use, not for distribution |
| B2. Hosted with the course built in, unprotected | One deploy from this Mac | No import on the phone, but anyone with the address can download the word lists. I do not recommend this |
| C. Same Wi-Fi preview from this Mac (`node scripts/serve.mjs --host 0.0.0.0`) | None | Plain http: usable in the phone's browser on a network you trust, but no install and no offline shell. The private-file shortcut stays loopback-only |

Whichever you choose, the app shell is not the security boundary for your data; the phone is.

## Item 3: iPhone checklist

1. Open the https address in Safari. Complete setup.
2. If the hosted copy has no course: get the pack onto the phone (AirDrop or Files) and import it. Either way, confirm the counts in Owner tools: 466 of 467 words, 232 of 232 examples.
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

Local build, dependency installs, tests, source copies, private GitHub storage of code and documentation. On 2026-10-10: publication to Vercel (without the course) and the `quran_mastery` schema in Supabase.
