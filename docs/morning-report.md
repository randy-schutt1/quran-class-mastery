# Morning report — 2026-10-10

> **Update, later on 2026-10-10 (release 0.2.0).** After your first look you asked for three changes; all are in. Flashcards now turn over and back. A "Words in ayahs" screen opens ayahs as you learn their words. The course is built into the app, so there is nothing to import: open http://localhost:3036 and start. Checks after the change: typecheck and lint clean, 104 unit tests, 57 browser tests passed and 1 skipped. Details are in [release-notes.md](release-notes.md); what building the course in means for hosting is item 2 in [approval-queue.md](approval-queue.md). The rest of this report describes 0.1.0 and still holds except where it mentions importing the pack.

> **Update, 2026-10-10 (0.4.0).** Sync between devices is live, with a one-time sync code and no account. Turn it on in Settings → Sync on the Mac, then paste the code on the phone. Item 7 in "Not done" below no longer applies.
>
> **Update, 2026-10-10 (0.3.0).** You chose to fix the workbook's course into the app. It is now committed as `course/pack.json` and built into every copy, including the hosted one, so nothing is imported anywhere. Where this report mentions importing the pack or keeping it out of GitHub, that no longer applies.
>
> **Update, 2026-10-10 (0.2.1).** At your request the app is now published at https://quran-class-mastery.vercel.app (without the course) and the cloud schema is applied in Supabase. Items 2 and 7 in "Not done" below are superseded; see [cloud-and-deployment.md](cloud-and-deployment.md) and `supabase/README.md`.

**The local platform is built and running on this Mac. Every P0 and P1 requirement has a working implementation and a passing check.** It has not been deployed, has not been opened on a physical iPhone, and no cloud service is connected. Those three are decisions for you, listed in [approval-queue.md](approval-queue.md).

## Open it

- **URL: http://localhost:3036** (running now, started with `./start.sh`, process `node scripts/serve.mjs`, localhost only).
- If it is not running (after a reboot, for example): `cd ~/projects/apps/quran-class-mastery && ./start.sh`
- On first open: choose your settings or skip, then press **Use the pack found on this Mac** and **Install this course**. Nothing has been imported into your everyday browser for you; each browser has its own storage and yours starts empty.

Branch `build/local-platform`, pushed to the private repository https://github.com/randy-schutt1/quran-class-mastery. `main` still holds only the planning baseline.

## What was checked, and the result

All commands were run on 2026-10-09/10 on this Mac (Apple M4, 24 GB, macOS 26.3.1, Node 26.9.0). Full output is in `evidence/logs/` (ignored by Git).

| Check | Command | Result |
|---|---|---|
| Types | `npx tsc --noEmit` | Clean |
| Lint | `npx eslint` | 0 errors, 0 warnings |
| Unit tests | `npx vitest run` | 100 of 100 passed, 5 files |
| Production build | `npm run build` | 18 routes exported (15 screens plus the not-found page, `health.json` and the manifest; an earlier version of this report said 16); offline shell precaches 128 files (2.23 MB) |
| Private content in the build | part of `npm run build` | Clean against 688 strings taken from the private pack |
| Private content in Git | `npm run scan -- --git` | Clean; no PDF, pack or credential tracked |
| Browser tests | `npx playwright test` | 53 passed, 1 skipped, 0 failed (6.5 min) |
| Clean clone | `git clone` → `npm ci` → typecheck → tests → build, with no `.env` and no private folders | All passed |
| Launch | `./start.sh` run from `/tmp` | Served on 3036; second launch reports the port is in use and exits |
| Runtime dependencies | `npm audit --omit=dev` | 0 vulnerabilities |

The one skipped browser test is the keyboard-focus test in WebKit, where Tab order depends on a macOS setting; it passes in Chromium.

Browser tests ran in three configurations: desktop Chromium 1440px, phone-sized Chromium 390px, and phone-sized **WebKit 27.2 (Playwright's build, iPhone 14 profile)**. That WebKit is the Safari engine on a Mac, driven by a test harness. **It is not an iPhone and not iOS Safari.**

### What the tests demonstrate

- **Saving**: each answer is one transaction. A triple-click in the same instant saved one answer. A reload mid-session resumed at the same card with nothing lost. A simulated storage failure showed "Not saved", wrote nothing, and the retry saved exactly once. A second tab was told the session was in use and could not overwrite it.
- **Honest outcomes**: correct, missed, hinted and revealed answers are stored distinctly; a wrong or hinted answer is never rated Hard/Good/Easy; multiple choice and reading a new word never create or move a schedule.
- **No day-one mastery**: twenty perfect answers in a row on one day leave a word at "Learning" with no milestone. After the clock was moved three days, the same words came back as due, and the delayed result was counted with its real denominator (missed answers included, labelled "small sample").
- **Dates**: study dates follow the plan timezone, roll at local midnight, survive both DST changes, and a task spanning midnight is split across the two days. A later timezone change leaves earlier answers on their original date. These are unit tests with fixed clocks; nobody waited for a real midnight.
- **Plans and streaks**: 5/10/15/20/30/custom minutes, study days, class date and assignment save as a new version; a goal already met is not revoked by raising the plan; rest days do not break the streak.
- **Offline**: with the network off, a full reload, navigation between screens, a direct load of a deep link, a study session, another reload mid-session, and a brand-new page all worked, in Chromium and in WebKit. This used the real service worker on localhost, which browsers treat as a secure context.
- **Updates**: a new app shell published mid-session showed "update ready", did not reload on its own, and after "Update now" reloaded once with the session and all answers intact.
- **Backup**: export → reset → restore returned identical records. A truncated file, an edited file (checksum), a non-backup file and a newer-format file were all refused with the data unchanged. A restore made to fail half-way left the original data intact. Merging the same backup twice duplicated nothing.
- **Layout**: no horizontal overflow and no control under 44px at 360, 390, 430 and 1440px across 12 screens, in all three browser configurations. Automated accessibility checks (axe, WCAG 2.1 A/AA) pass on 12 screens plus the study card in light and dark themes.
- **Search at scale**: on a 1,000-word synthetic course, a search took 33–111 ms from keystroke to painted result and a re-sort 54–60 ms (three runs), measured in headless Chromium on this Mac including test-driver overhead.

### With your real course

A separate walkthrough used the audited pack through the local launcher (it skips itself on any machine without the pack). It passed: import preview showed the audited counts, a first session ran on real words, the Path showed three parts and the reference slot, all 467 words were searchable (Arabic without vowel marks included), context practice showed ayah text identical to what is stored, the workbook PDF added to the Library matched its recorded SHA-256 and a word's source link opened it at PDF page 19, a session ran offline, and a full backup restored 467 words after wiping everything. Screenshots are in `evidence/screens/real/` (private).

## Your course content

Details and method: [content-audit.md](content-audit.md).

| | Count |
|---|---|
| Lessons in the pack | 35 of 36 course slots |
| Words | 467: **466 usable, 1 held back** |
| Ayah examples | 232, all matching the published Uthmani text character for character |
| Examples usable for context practice | 212, covering 291 words |
| Highlighted-word links held back | 108 of 480 |
| Words with a spelling note | 36 |
| Anything checked by you or a teacher | 0 |

| Part | Lessons | Words | Usable | Held back |
|---|---|---|---|---|
| Part I | 7 + 1 reference slot | 90 | 90 | 0 |
| Part II | 12 | 194 | 193 | 1 |
| Part III | 16 | 183 | 183 | 0 |

- **The 36th slot** (`part-1-l08`) is an explanatory addendum in the workbook (PDF pages 63–70), not a word list. It appears on the Path as reference reading that opens the Library, and is never counted as a lesson or toward any total.
- **The pack's "verified" flags are shown as inherited claims.** What was actually done: 408 words passed two automated checks against the workbook's text layer (the gloss is on the cited page; the right letters are on its row). The other 59 were compared by eye on rendered pages by the build agent. **Vowel marks on those 408 were not compared with the source.**
- **One real discrepancy**, held back: an entry on PDF page 85 has two spellings of a name in the opposite positions to the workbook. It was not corrected.
- **36 spelling notes**: the workbook prints a small alef over the final letter of some entries; the pack omits it. Seen at high zoom on 5, flagged by pattern on 31 more. These stay in practice with the note visible.
- **108 ayah links held back** because a text match cannot tell which sense of a word an ayah uses. The ayah text itself is fine.
- The two related word-list PDFs were not merged in: one has no text layer and the other has no usable Arabic layer.

## How scheduling and grading work

- FSRS-6 via `ts-fsrs` 5.4.2 (MIT), default parameters, fuzz off, target recall 90% (Settings: 80–95%). It is not fitted to your history.
- Again = wrong, revealed or hinted. Hard / Good / Easy only for an unaided correct answer.
- Retention milestone: unaided recall on 3 separate days, the latest at least 7 days after the attempt before it (both adjustable).
- Defaults: 10 minutes every day, up to 8 new words a day, meaning recall plus ayah context, device timezone. A review backlog pauses new words automatically.

## Not done, not tested, or limited

Ordered by how much they matter. Full list with workarounds: [known-issues.md](known-issues.md).

1. **No physical iPhone test.** Install, offline use, storage persistence and restore on your phone are unverified.
2. **Not reachable from a phone.** It runs on this Mac's localhost only until you choose a hosting option.
3. **No content has been verified by you or a teacher.** See the table above.
4. **Inline PDF viewing is blank in WebKit.** It renders in Chromium at the right page. In WebKit the page falls back to "Open in a new tab" and "Save a copy"; jumping to the page may not work there.
5. **The 158 MB mushaf PDF** stores in Chromium in about a second but was refused in the WebKit test session; the app reported it and left the library unchanged. Files up to 100 MB have a fallback path in WebKit, tested with the 3.3 MB workbook.
6. **Forge Portal is not wired.** Its repository is on another branch with uncommitted work, so I did not edit its live files. Ready-to-paste snippets are in `docs/forge/`.
7. **Cloud sync does not exist.** A schema draft is in `supabase/`; it has never been run.
8. **No audio, transliteration, frequency data or ayah translations** exist in the pack, so the audio switch is disabled with an explanation, frequency sorting is disabled, and context practice asks for the course gloss only.
9. **Time-dependent behaviour** was verified with fixed clocks, not by waiting days.

## Decisions waiting for you

In [approval-queue.md](approval-queue.md): merge the branch, choose how to reach it from your phone, test on the iPhone, wire the Forge Portal, review the held-back content, and whether to pursue cloud sync.

## Backing up and moving devices

- **Back up**: More → Settings → Your data → Download backup. Turn on "Include the course" to make one file that sets up a new device by itself.
- **New browser or device**: open the app there, skip setup, then Settings → Your data → Choose a backup file. Without the course in the backup, import the pack first (`private-content/quran-class-mastery-pack.v2.json`; a Git clone does not contain it).
- **If something looks wrong**: Settings → "Rebuild from attempt history" recomputes schedules and day totals from your answers. Before any restore or reset the app keeps a snapshot you can restore from the same screen.

## If you want to re-run the checks

```bash
cd ~/projects/apps/quran-class-mastery
npm run check        # typecheck, lint, unit tests, build + scan
npx playwright test  # browser tests (starts its own server on port 3046)
```
