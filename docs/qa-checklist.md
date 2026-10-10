# QA checklist and evidence

Checked 2026-10-09/10 on this Mac (Apple M4, macOS 26.3.1, Node 26.9.0, Playwright 1.64.0 with Chromium build 1248 and WebKit 27.2). A ticked box means the named check was run and passed. Unit tests are in `tests/unit`, browser tests in `tests/e2e`. Raw output: `evidence/logs/`; screenshots: `evidence/screens/` (both ignored by Git). Passing these does not prove behaviour on a deployed site or a real phone.

## Build and launch

- [x] Clean install from lockfile; no required environment file. *Fresh `git clone`, `npm ci`, typecheck, 100 tests and build with no `.env` and no private folders.*
- [x] `./start.sh` launches from an arbitrary caller directory; port availability checked. *Run from `/tmp`; second run reports port 3036 in use and exits.*
- [x] Production build, typecheck, lint and unit tests pass. *18 routes in 0.1.0 (15 screens plus the not-found page, `health.json` and the manifest), 19 in 0.2.0; 0 lint problems; 100 unit tests in 0.1.0, 104 in 0.2.0.*
- [x] App opens; direct routes, reload, back, More and search work; console has no errors. *`features.spec` "health page… direct routes reload"; `core.spec` tests assert an empty error list.*
- [x] Safe `/health` and owner storage diagnostics report true state. *`/health.json` describes the build only; the Health page and Owner tools run a real write/read/delete probe.*

## Learning and data

- [x] Real pack import used in a local browser; counts and exclusions visible. *`real-pack.spec` (466 of 467, 232 of 232, 35 of 36 slots, 291 words with context).*
- [x] Correct, incorrect, hinted, revealed, recognition, production and context outcomes remain distinct. *`study.test` "keeps wrong, hinted, revealed and correct outcomes distinct", "recognition and teaching never create or move a recall schedule", "keeps per-skill state"; `core.spec` session test.*
- [x] FSRS transitions deterministic across time fixtures; actual library API tested. *`scheduler.test` (7 tests against `ts-fsrs` 5.4.2).*
- [x] Duplicate tap, command or retry yields one event, one schedule advance and one reward. *`study.test` "a double tap or retry…"; `core.spec` "double taps and replays save one answer"; XP is derived, `scheduler.test` "is a pure function of the log".*
- [x] Reload, close and resume preserve completed attempts and position. *`core.spec` reload mid-session; `updates.spec` reload.*
- [x] Delayed mastery never awarded from immediate repeats; sibling leakage controlled. *`scheduler.test` "never reaches the retention milestone from immediate repeats"; `study.test` "never puts two cards for the same word in one session", "interleaves without ever testing a word before it has been shown".*
- [x] Midnight, timezone and DST changes, idle time, rest days and plan edits covered. *`time.test`; `study.test` dates section; `grading.test` active timer; `scheduler.test` streaks. Fixed clocks, not real waiting.*
- [ ] Background-tab behaviour observed in a real browser. *Covered only by the timer's unit tests (hidden time is not counted).*
- [x] Two tabs avoid clobbering and duplicate credit; failure surfaces safe recovery. *`features.spec` "two tabs…" and "a failed save is reported as not saved…".*
- [x] Backup export and import restore exact records; invalid, corrupt, version and quota failures leave the original intact. *`backup.test` (8 tests); `features.spec` backup test; `real-pack.spec` full backup.*
- [x] Content edits and version changes preserve previous event references. *`backup.test` "re-importing a changed pack…", "owner edits and decisions are versioned…"; `features.spec` owner tools.*

## Interface and content

- [x] Search Arabic, English and notes; filters, sorts, clear-all and zero results exercised. *`features.spec` words and global search tests.*
- [x] Every visible button and link audited with a real outcome. *[button-audit.md](button-audit.md).*
- [x] Readable Arabic and diacritics, RTL/LTR and source-page references checked visually. *Screenshots reviewed: study card, context card, review dialog, Library at PDF page 19. `layout.spec` asserts `lang="ar"`, `dir="rtl"` and that the local Arabic font loaded.*
- [x] Quran context records have textual and reference evidence; uncertain records quarantined. *232/232 exact against the published text; 108 links held back. [content-audit.md](content-audit.md).*
- [x] Keyboard, focus, contrast, reduced motion and 44px targets reviewed. *`layout.spec`: axe WCAG 2.1 A/AA on 12 screens plus the study card, light and dark; target-size sweep at four widths; skip link, dialog focus return, reduced motion.*
- [ ] VoiceOver walkthrough by a person. *Not done. Labels and roles are covered by axe only.*
- [x] Onboarding and settings persist; no unknown empty states or sample stats. *`core.spec` first launch (zero events, schedules and words before import); `features.spec` settings.*
- [x] Owner admin import, edit, verify, diagnostics and destructive confirmations exercised. *`features.spec` owner tools; reset needs typed RESET.*

## Production, offline, security

- [x] Nothing of the app is kept in the browser; an open copy studies through a dropped connection and everything answered is there after a reload. *`updates.spec` in Chromium and WebKit on localhost. Since 0.6.0 the app does not open with no connection.*
- [x] A newer build published during an active session waits for the session, preserves data and avoids a reload loop. *`updates.spec`: exactly one reload per build. `scripts/check-updates.mjs`: real builds, and a browser holding the 0.5.0 shell.*
- [x] Storage failure is honest; no save-success message on failure. *`features.spec` failed-save test; `study.test` rollback test; `backup.test` failed-restore test.*
- [ ] Private-browsing mode tried by hand. *Not done. The storage-unavailable screen exists and is reached when the database cannot open.*
- [x] Git tracked and staged files contain no PDFs, private sources, secrets or private screenshots, and course text only in `course/pack.json`. *`npm run scan -- --git`: clean, 688 fingerprints.*
- [x] Build output contains course text only in the built-in course files (owner decision, 0.3.0), no PDF, and no developer seed endpoint. *Build scan names `out/course/` and is clean elsewhere. The `/__local/*` routes exist only in the local launcher.*
- [x] Mobile widths 360, 390, 430 and desktop 1440 inspected; WebKit recorded separately. *`layout.spec` passes in desktop Chromium, phone Chromium and phone WebKit; screenshots per width.*
- [ ] Hosted owner and RLS tests. *Pending activation. Nothing is hosted.*
- [ ] Physical iPhone install, offline and restore. *Pending owner and device.*

## Release gates

- [x] Requirements P0/P1 traced to implementation and evidence. *[requirements-trace.md](requirements-trace.md).*
- [x] Safe branch pushed; launch instructions exact; known issues and morning report updated.
- [ ] Forge registration and launch tested. *Pending: snippets in `docs/forge/`, not applied (see approval queue).*
- [x] Deployment and live SQL approval packet ready; no unapproved external change. *`vercel.json`, `.vercelignore`, `supabase/`; nothing deployed or applied.*
