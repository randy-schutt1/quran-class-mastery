# Known issues and verification boundaries

Release 0.7.0 (branch `path/units-and-stages`), 2026-10-10. Entries up to L35 date from 0.2.0 to 0.6.1. "Local-ready" and "phone-ready" are separate; only the first is claimed. Severity is the impact on the owner's study if left as is.

## Not verified

| ID | Boundary | Severity | What exists instead | To close it |
|---|---|---|---|---|
| V1 | Never opened on a physical iPhone. Install to Home Screen, offline use, storage persistence, keyboard behaviour and restore on iOS are unknown. | High | Phone-sized Chromium and WebKit (Playwright's Mac build) pass layout, study and offline tests | Approval queue item 3 |
| V2 | Progress moves between devices only once sync is turned on on each of them (Settings → Sync). Until then the phone copy has the course but no history. | Low | Sync is live; backup and restore also work | Owner: turn sync on |
| V3 | No content verified by the owner or a teacher. Vowel marks on 408 of 467 words were not compared with the source. | High for accuracy | Automated and agent checks, recorded per word; the review queue in Owner tools | Approval queue item 5 |
| V4 | The hosted app has no sign-in. The address is public and unlisted; anyone who has it gets the app and the built-in course, and no personal data, since progress lives only in each browser. Hosted behaviour was tested in desktop browsers only. | Low today | Security headers and `noindex` verified on the live address; live files checked on every deploy | Revisit when sync is added |
| V5 | Midnight, DST and timezone behaviour were tested with fixed clocks in unit tests, and due dates with a moved clock in the browser. Nobody waited real days. | Low | 100 unit tests, 1 moved-clock browser test | Use over a week |
| V6 | Sync is live but has not been used by the owner yet, and never on a physical iPhone. It was exercised end to end on the hosted app with two desktop-driven browsers (Chromium, and WebKit with a phone profile) and the real database, using a throwaway code that was then removed. | Medium | That check, plus 14 schema tests, 15 sync tests and 3 two-device browser tests | Turn sync on and use it; report anything odd |

## Limitations

| ID | Issue | Severity | Workaround | Status |
|---|---|---|---|---|
| L1 | Inline PDF viewer is blank in WebKit (the Library frame stays empty). It renders at the right page in Chromium. | Medium on iPhone | "Open in a new tab" or "Save a copy" on the same screen. The page jump may not be honoured there. | Open; needs a real Safari check |
| L2 | The 158 MB mushaf PDF could not be stored in the WebKit test session. Chromium stored it in about 1 s. | Low | Use Chromium on the Mac for that file, or do not add it on the phone. The app reports the refusal and changes nothing. | Open |
| L3 | 1 word held back (two spellings of a name in the opposite positions to the workbook, PDF page 85). | Low | Decide in Owner tools → Review | Waiting for owner |
| L4 | 36 words carry a spelling note (a small alef the workbook prints and the pack omits). 5 seen, 31 by pattern. They stay in practice. | Low | Correct in Owner tools if you want the mark | Waiting for owner |
| L5 | 108 of 480 highlighted-word links in ayahs are held back; 176 words have no context practice. | Medium for context practice | Approve links one by one in Owner tools → Review → Ayah links | Waiting for owner |
| L6 | No ayah translations in the pack. Context practice asks for the course gloss of the highlighted word and says so. | By design | None; the app invents no translation | Accepted |
| L7 | No audio, transliteration or frequency data. Audio switch is disabled with the reason; frequency sort is disabled; transliteration shows only what you type yourself. | Low | Type your own transliteration on a word's page | Accepted |
| L8 | No verb-form drills: Part III entries carry only the name of their measure. | Low | None | Accepted |
| L9 | The two related word-list PDFs were not merged into the course (no usable Arabic text layer). | Low | Add them to the Library as references | Accepted |
| L10 | Typed answers are checked against the pack's wording with rules for slashes, brackets and "to". Unusual glosses will sometimes be marked wrong. | Low | "My answer meant the same" before saving, with an option to always accept that wording | Accepted |
| L11 | FSRS runs on default parameters and is not fitted to your history. | Low | Adjust target recall in Settings | Revisit after 30 days |
| L12 | Changing the milestone rule applies from each word's next attempt. | Low | Settings → Rebuild from attempt history | Accepted |
| L13 | The browser may clear site data under storage pressure unless it grants persistence. | Medium | Owner tools → Diagnostics → "Ask the browser to keep this data"; regular backups; Today reminds you after 7 days | Open |
| L14 | A duplicated browser tab shares its tab id, so both tabs believe they own a session. | Low | The per-answer revision check still refuses the stale tab's save | Accepted |
| L15 | Reminders are a downloadable calendar file. The app cannot notify while closed. | By design | Import the `.ics` or set a phone alarm | Accepted |
| L16 | The content security policy allows inline scripts and styles, which the static export needs. | Low while private | Tighten with hashes if it is ever public | Open |
| L17 | The Forge Portal registration is committed in the portal's folder on this Mac but not pushed to GitHub: the portal's working branch has another session's unpushed commits and uncommitted files, which were left alone. The portal's hosted copy does not list this app. | Low | Works locally: listed under Personal Projects, Launch starts the app | Goes up when that branch is next pushed |
| L18 | The keyboard-focus browser test is skipped in WebKit (Tab order depends on a macOS setting). | Low | Passes in Chromium | Accepted |
| L19 | The server started by `./start.sh` does not survive a reboot. | Low | Run `./start.sh` again, or launch from the Forge Portal once wired | Accepted |
| L20 | Since 0.6.0 the app does not open without a connection: nothing of it is kept in the browser. A copy that is already open carries on (the five tabs and a session), but screens not yet opened may not load until the connection is back. | Medium | Open it while connected and leave it open | Owner's decision 2026-10-10 |
| L21 | npm 11 reported one dependency install script (`unrs-resolver`, used by the linter's import resolver) as not approved. It was left unapproved; lint runs without it. | None observed | `npm install-scripts approve unrs-resolver` if you want it | Open |

| L22 | The course text (word lists and ayah examples, not the PDFs) is committed to the private repository and served by the hosted app, by the owner's decision on 2026-10-10. The workbook is marked personal use, not for distribution. | Owner's call | Unlisted address, `noindex`; `npm run build:public` plus a deploy publishes a copy without the course | Accepted by the owner |
| L23 | "Everything in the folder" is not all in the course. The two extra word lists (80% and 85%) are in the Library as PDFs but their words were not added as study content: one is page images with no text, the other has no readable Arabic text, and typing Arabic in by eye would add unchecked text. | Low to medium | Read them in the Library. They overlap heavily with the course: 183 of its 467 English glosses also appear in the 80% list | Open; needs a person to transcribe and check |
| L24 | Flashcards no longer have an "I don't know" button. | Low | Turn the card and choose "Missed it"; it is saved the same way for scheduling | By design |
| L25 | A course imported by hand is never replaced by the built-in one. After "Reset → also remove the course", the built-in course returns without earlier corrections or review decisions. | Low | Restore a backup that includes the course to bring corrections back | By design |
| L26 | Sync carries answers and study plans only. Notes, favourites, your own transliterations and accepted answers, settings, lesson unlocks, finished-session summaries and library files stay on the device they were made on. Typed answers are never uploaded. | Medium | A backup file carries all of those | Open; could be added |
| L27 | The sync code is the only protection on the cloud copy. Anyone who gets it can read the study history and add to it; it cannot be changed from the app. If every device loses it, the cloud copy must be reset by hand. | Medium | The code is 32 random bytes, stored hashed in the database, shown only on request | `supabase/README.md`, Resetting |
| L28 | The single sync-code slot is first come, first served, and it is empty until the owner turns sync on. Until then anyone who found the address could take it. They would gain nothing, and the owner would see "already set up with a code from another device". | Low | Turn sync on on the Mac now | Reset as in L27 if it happens |
| L29 | With sync on, a "replace" restore of a backup does not stay a replacement: the next sync brings back everything in the cloud copy. A reset turns sync off on that device and leaves the cloud copy alone. | Low | Turn sync off first if you want a device to differ from the cloud copy | By design |
| L30 | Answers from other devices are fetched only when no study session is open on this device, so schedules never change under a session in progress. | Low | Finish or end the session, then it syncs | By design |
| L31 | Two devices that each change the study plan before syncing both keep both plans; the same rule picks the winner on each (higher version, then newer). The losing edit is kept but not used. | Low | Change the plan on one device and let it sync | Accepted |
| L32 | Links between the Qur'an's words and the course are made by rule and have not been checked by anyone. A link says the word is a form of the entry, not that it has the entry's meaning there. Words with several senses will sometimes show a meaning that does not fit the ayah. | Medium for accuracy | The method, the numbers and every judgment call are in [ayah-links.md](ayah-links.md); the app says this wherever ayahs are shown | Owner or teacher review of `course/link-rules.json` and of a sample of ayahs |
| L33 | The word-by-word grammar file used for matching is one person's revision of the Quranic Arabic Corpus and states no licence; the corpus itself is GPL. Only the links made from it ship in the app, not the file. | Low | Recorded in `quran/README.md` | Replace with the official corpus file if it matters |
| L34 | The Qur'an text and the links are about 2 MB and, since 0.6.0, are fetched from the server when a screen first needs them rather than stored with an offline shell. | Low | The browser's ordinary cache may keep them | Accepted |
| L35 | A course imported by hand gets no Qur'an-wide ayahs; the links were made for the built-in course. | Low | It still has its own examples | By design |

## Added with 0.7.0 (the Path in steps)

| ID | Issue | Severity | Workaround | Status |
|---|---|---|---|---|
| V7 | 0.7.0 has not been used on a physical iPhone, on the hosted site, or across real days. Its day-to-day behaviour (warm-up on a later day, lesson checks, the weekly mix, reviews changing form) was exercised with fixed clocks in unit tests and one moved-clock browser test | High for confidence | 193 unit tests; the browser suite in three configurations; a full step walked by hand in a phone-sized browser | Use it for a week; report anything odd |
| V8 | The move of an existing history to the Path was tested only with made-up histories. The owner's own study history was never opened | Medium | Words already introduced are treated as "introduced earlier": never taught again, never locked. Back up before first use of 0.7.0 | Check on first launch that every lesson you had reached is still open |
| L36 | New words come more slowly: about 13 to 16 minutes of practice per five words, against eight words in about four minutes before | By design | Settings → Practice in each Path step → Standard | Owner's goal; adjustable |
| L37 | Step size, the pass mark, how many words may wait for a later-day recall, and the other numbers are starting values, not tuned from results | Medium | All are in `src/domain/path-config.ts`; four are in Settings | Tune after a few weeks, from Progress → First recall on a later day |
| L38 | Finding a word in an ayah and filling an Arabic gap ask about the written form and the wording of an ayah just read. They are not a test of understanding the ayah | By design | None needed; the cards say what they ask | Accepted |
| L39 | The verse translation is not in the hosted copy and not in Git. The publisher's permission is not obtained; QuranEnc titles the text "Noor International Center"; whether hiding a word on screen is acceptable is not stated | High for two-language exercises | Local build with `QCM_BUNDLE_TRANSLATION=1`. Everything else works without it | Owner: see the approval queue |
| L40 | Decisions about translation links stay on the device they were made on (and in its backups). They do not sync | Medium | Owner tools → Translation → Download decisions, then `npm run translation:links -- --apply <file>` builds them into every copy | Open |
| L41 | The app proposes a link only where the course meaning appears in the verse. For Part I that is 422 of 759 possible links (56%); in 331 the translators used other words, and in 6 the meaning appears more than once. 61 of 90 Part I words have at least one single-hit proposal | Medium | "Mark the words" in the review tool handles the rest by hand | Measured by `tests/unit/alignment.test.ts`; expected |
| L42 | Words introduced before 0.7.0 do not go through the stages. There is no separate placement check; the lesson exam on each lesson's page serves | Low | Take the lesson exam; weak words surface in reviews | Accepted |
| L43 | A device still on 0.6.1 keeps every answer from a device on 0.7.0, but shows the older Path, which opens lessons on coverage. Until the hosted copy is updated, the phone and a local 0.7.0 build will describe the same history differently | Medium while versions differ | Publish 0.7.0, or study on one of them until then | Goes away on publish |
| L44 | Seventeen groups of entries share a listed meaning (for example two entries glossed the same way) and the course gives no note to tell them apart. The app asks for all of them together rather than guess | Low | A note per entry could be added in Owner tools | Needs someone who knows the Arabic |
| L45 | The "First study day" milestone can be earned from chosen answers alone, before any recall | Low | None | Open; older than 0.7.0 |
| L46 | `./start.sh` rebuilds `./out` when sources are newer. Run on this branch, it replaces the copy served on port 3036 with 0.7.0, against the real study history in that browser | Medium | Download a backup first (Settings → Your data) | Owner's step |
| L47 | The Path reads every step-tagged answer each time a screen opens. Fine for thousands; not measured for tens of thousands | Low | None needed yet | Revisit after a year of use |

## Fixed during the build

Found by the browser tests and fixed before this release: session ownership lost on reload of the same tab; exam corrections not applying at once; "Update now" doing nothing on the visit that installed the shell; route probes failing offline; selects 23px tall in WebKit; PDFs refused by WebKit when stored as Blobs; file inputs exposed twice to assistive technology; a settings section labelled by its whole content; a review dialog losing its confirmation message.

Log new issues here with an id, impact, steps, workaround and status. Do not replace this list with "none" while any boundary above is open.
