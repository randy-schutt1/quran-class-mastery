# Known issues and verification boundaries

Release 0.2.0, 2026-10-10. "Local-ready" and "phone-ready" are separate; only the first is claimed. Severity is the impact on the owner's study if left as is.

## Not verified

| ID | Boundary | Severity | What exists instead | To close it |
|---|---|---|---|---|
| V1 | Never opened on a physical iPhone. Install to Home Screen, offline use, storage persistence, keyboard behaviour and restore on iOS are unknown. | High | Phone-sized Chromium and WebKit (Playwright's Mac build) pass layout, study and offline tests | Approval queue item 3 |
| V2 | The phone copy has no course until you put one there. The app is hosted at https://quran-class-mastery.vercel.app without the course text, so on the phone you import the pack once or restore a backup that includes the course. | Medium | Hosted build verified in three browser configurations, including offline | Approval queue item 2; a private course download after sign-in would remove the step |
| V3 | No content verified by the owner or a teacher. Vowel marks on 408 of 467 words were not compared with the source. | High for accuracy | Automated and agent checks, recorded per word; the review queue in Owner tools | Approval queue item 5 |
| V4 | The hosted app has no sign-in. The address is public and unlisted; it serves an empty app shell and holds no data, so there is nothing on the host to protect yet. Hosted behaviour was tested in desktop browsers only. | Low today | Security headers and `noindex` verified on the live address; hosted files scanned clean of course text | Revisit when sign-in or sync is added |
| V5 | Midnight, DST and timezone behaviour were tested with fixed clocks in unit tests, and due dates with a moved clock in the browser. Nobody waited real days. | Low | 100 unit tests, 1 moved-clock browser test | Use over a week |
| V6 | The cloud schema is applied and tested (locally on every test run, and once on the live database with everything rolled back), but it has not been used through the REST API by a real signed-in user, because it is not exposed and there is no sign-in. | n/a until sync | 16 schema tests; live check table in `supabase/README.md` | Approval queue item 6 |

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
| L17 | Forge Portal entry and card are not installed. | Low | Snippets in `docs/forge/` | Approval queue item 4 |
| L18 | The keyboard-focus browser test is skipped in WebKit (Tab order depends on a macOS setting). | Low | Passes in Chromium | Accepted |
| L19 | The server started by `./start.sh` does not survive a reboot. | Low | Run `./start.sh` again, or launch from the Forge Portal once wired | Accepted |
| L20 | The app shell works offline only after it has loaded once online in that browser, and again once after each update. | Low | Open it once while connected | By design |
| L21 | npm 11 reported one dependency install script (`unrs-resolver`, used by the linter's import resolver) as not approved. It was left unapproved; lint runs without it. | None observed | `npm install-scripts approve unrs-resolver` if you want it | Open |

| L22 | The build made on this Mac contains the course text (`out/course/pack.json`), because the owner asked for no import step. Publishing that build would publish the workbook's word lists, which the workbook marks as personal use, not for distribution. | High if hosted carelessly | The hosted copy is built on Vercel with `npm run build:public` and cannot include the course; `.vercelignore` keeps the private folders off the host; `npm run deploy` scans the live files afterwards | Guarded |
| L23 | "Everything in the folder" is not all in the course. The two extra word lists (80% and 85%) are in the Library as PDFs but their words were not added as study content: one is page images with no text, the other has no readable Arabic text, and typing Arabic in by eye would add unchecked text. | Low to medium | Read them in the Library. They overlap heavily with the course: 183 of its 467 English glosses also appear in the 80% list | Open; needs a person to transcribe and check |
| L24 | Flashcards no longer have an "I don't know" button. | Low | Turn the card and choose "Missed it"; it is saved the same way for scheduling | By design |
| L25 | A course imported by hand is never replaced by the built-in one. After "Reset → also remove the course", the built-in course returns without earlier corrections or review decisions. | Low | Restore a backup that includes the course to bring corrections back | By design |

## Fixed during the build

Found by the browser tests and fixed before this release: session ownership lost on reload of the same tab; exam corrections not applying at once; "Update now" doing nothing on the visit that installed the shell; route probes failing offline; selects 23px tall in WebKit; PDFs refused by WebKit when stored as Blobs; file inputs exposed twice to assistive technology; a settings section labelled by its whole content; a review dialog losing its confirmation message.

Log new issues here with an id, impact, steps, workaround and status. Do not replace this list with "none" while any boundary above is open.
