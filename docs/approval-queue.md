# Decisions waiting for you

Nothing here blocked the local build. Each item is something only you can decide or do. Prepared material is named so you can review it before saying yes.

| # | Decision | What is ready | What happens if you say yes | Current state |
|---|---|---|---|---|
| 1 | **Merge `build/local-platform` into `main`** | Branch pushed; all checks listed in the morning report | I open a pull request and merge it, or you merge it yourself | Waiting. `main` holds the planning baseline only |
| 2 | **How to reach the app from your phone** | Static build in `out/` (2.6 MB, no private content); `vercel.json` with security headers and `noindex`; `.vercelignore` | The app shell is published at an https address. It contains no course and no progress; you import the pack on the phone | Not deployed. See the options below |
| 3 | **Test on the physical iPhone** | Checklist below | You confirm or report what breaks | Not done; cannot be done without the device and an https address |
| 4 | **Wire into the Forge Portal** | `docs/forge/forge-portal-entry.snippet.txt` and `docs/forge/forge-card.snippet.txt`; port 3036 is unused there | The card launches `./start.sh` | Not applied. The portal repository is on branch `codex/forge-resource-os` with five uncommitted files, and its launcher is tied to live daemons, so I left it alone |
| 5 | **Review held-back and noted content** | Owner tools → Review, with evidence per record | Each decision is stored with your note; corrections create a new revision | 1 word held back, 36 spelling notes, 108 ayah links held back |
| 6 | **Cloud sync** | `supabase/migrations/20261010000000_quran_mastery_progress.sql` and `supabase/README.md` | A further build: sign-in, outbox, merge, two-device test. The SQL must first be run on a local or branch database | Not built. The SQL has never been executed |

## Item 2: options for the phone

| Option | Effort | Trade-off |
|---|---|---|
| **A. Vercel, unlisted address** (recommended to start) | One deploy | The address is public to anyone who has it. They would get an empty app: no course, no progress. Your data never leaves your phone |
| B. Vercel with deployment protection | One deploy plus a setting | Only you can load the shell. Depends on your plan's protection features |
| C. Same Wi-Fi preview from this Mac (`node scripts/serve.mjs --host 0.0.0.0`) | None | Plain http: usable in the phone's browser on a network you trust, but no install and no offline shell. The private-file shortcut stays loopback-only |

Whichever you choose, the app shell is not the security boundary for your data; the phone is.

## Item 3: iPhone checklist

1. Open the https address in Safari. Complete setup.
2. Get the pack onto the phone (AirDrop or Files), then import it. Confirm the counts: 466 of 467 words, 232 of 232 examples.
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

Local build, dependency installs, tests, source copies, private GitHub storage of code and documentation.
