# Decision log

| Date | Decision | Reason | Tradeoff |
|---|---|---|---|
| 2026-10-09 | New isolated quran-class-mastery folder | Owner explicitly requested new project | Old app remains reference, not silently replaced |
| 2026-10-09 | Local-first, cloud activation at end | No overnight keys/SQL dependency | Cross-device sync unavailable until activated |
| 2026-10-09 | Next.js default, reuse audited old modules | Workspace standard and Vercel direction | Offline client boundaries require care |
| 2026-10-09 | Real /goal, no shadow command | Installed CLI/current official docs support it | Permissions/usage/sleep can still interrupt |
| 2026-10-09 | Private GitHub code-only repository | Owner authorized code storage | Source materials need separate local transfer |
| 2026-10-09 | One scheduler, per-skill evidence | Prevent incompatible review queues/false mastery | Slightly richer data model |
| 2026-10-09 | Source flags not new verification | Pack inventory is not textual evidence | Some examples may remain quarantined |
| 2026-10-09 | Minimal meaningful gamification | Encourage consistency without obstructing learning | No leaderboards/hearts |
| 2026-10-09 | Next.js static export, fully client-rendered | Offline use and no server surface for private content | No server routes; ids travel in query strings |
| 2026-10-09 | Scheduler: ts-fsrs 5.4.2 (FSRS-6, MIT), fuzz off, default parameters | Established library; deterministic rebuild from events | Not personalised; intervals are not jittered |
| 2026-10-09 | Mastery judged from evidence counters, not from FSRS intervals | Prevents predicted intervals being shown as retention | Extra fields on each schedule |
| 2026-10-09 | Multiple choice and reading a word never move a schedule | Recognition is weaker evidence than recall | Slower visible progress for beginners |
| 2026-10-09 | Derived v2 pack with per-record status and evidence; legacy pack still importable | Keeps inherited flags apart from checks | Ayah examples from a legacy import stay out of practice until checked |
| 2026-10-09 | Words passing automated checks stay "source-provided", never "verified" | The checks do not confirm vowel marks | Only owner decisions can raise status |
| 2026-10-09 | Words with a spelling note stay in practice; the one positional discrepancy is held back | Same word and meaning versus a doubtful entry | 36 entries may differ from the workbook by one mark |
| 2026-10-09 | Missing slot shown as reference reading | It is an explanatory addendum, not a word list | Path shows 36 items, 35 countable |
| 2026-10-09 | Private pack reaches the browser through a loopback-only launcher route or the file picker | Browser cannot read Mac paths; route cannot be deployed | A clone has no course until imported |
| 2026-10-09 | Hand-written service worker, update only on request | Small, auditable, no reload during a session | One online load needed after each update |
| 2026-10-10 | Library files stored as Blob with ArrayBuffer fallback | WebKit refused Blobs; Chromium stalled on large ArrayBuffers | Two storage shapes to read |
| 2026-10-10 | Forge Portal not edited; snippets prepared | Portal repository mid-change on another branch, daemon-tied | Workspace completion gate stays open |
| 2026-10-10 | `agentRules: false` in the Next config | `next dev` otherwise appends to the owner's AGENTS.md | Agents must be told to read the bundled Next docs themselves |
| 2026-10-10 | Course built into local builds from `private-content/` at build time; not committed | Owner: no pack to load, content will not change | The local build contains course text; a GitHub build does not; hosting needs a choice |
| 2026-10-10 | Built-in course replaces only an earlier built-in course, never a hand-imported one | Do not overwrite the owner's own import | Two ways a course can arrive |
| 2026-10-10 | Flashcard is a two-sided card; no separate "I don't know" | Owner asked for Quizlet/Brainscape-style flipping | "Shown the answer" is no longer recorded for flashcards; "Missed it" covers it |
| 2026-10-10 | Ayahs open when the first of their words is introduced; unknown words are not highlighted | Owner: the ayah section should grow with what is learned | An ayah can be open while most of its course words are still unlit |
| 2026-10-10 | The 80% and 85% word lists were not transcribed into the course | No readable Arabic text layer; typing by eye would add unchecked text | Those lists are reference PDFs only |
| 2026-10-10 | The audited course pack is fixed into the app: committed as `course/pack.json`, built into every copy, served by the hosted app | Owner: no install step anywhere; chose this over building a separate course pack from the folder | The word lists are in the private repository and reachable at the unlisted hosted address. PDFs stay private. Reverses the earlier "content packs stay out of GitHub" rule for this one file |
| 2026-10-10 | Sync uses a one-time sync code per device, not email or password. The database holds one hashed code in a single slot and checks it on every request | Owner: single user, no account setup wanted. An emailed link would also open in Safari rather than the Home Screen app on iOS | The code is the only protection; losing it on every device means resetting the cloud copy by hand. The account-based tables applied earlier the same day are replaced, unused |
| 2026-10-10 | Sync carries review events and plan versions only; each device rebuilds schedules and day totals from the merged events | Same merge-and-rebuild path as a merged backup restore, already tested; events are the source of truth | Notes, favourites, settings and session summaries do not sync yet |
| 2026-10-10 | Reference Qur'an text is Tanzil's Uthmani v1.1; word-by-word grammar is a fork of the Quranic Arabic Corpus v0.4. Both kept unedited in `quran/` with checksums | Owner asked for the standard text and a root file so ayahs across the Qur'an can be linked to course words. Tanzil's text is the same text the existing ayahs were checked against | Tanzil must be credited and linked when its text is shown. The grammar fork states no licence and is one person's revision; treat its roots and dictionary forms as evidence, not authority |
| 2026-10-10 | Course words are linked to the whole Qur'an by rule: phrase, written form, then dictionary form; verbs by root and pattern; strict on vowels and doubled letters; hand-written rules for words with several uses | Owner asked to go through the entire Qur'an and wire the ayahs in | Links are unreviewed and say nothing about meaning. 15 of the pack's own example links were shown to mark a different word and are held back |
| 2026-10-10 | The Qur'an text ships as Tanzil's file, unchanged, beside a links file, rather than being copied into the course pack | Tanzil's licence forbids changing the text; 6,236 ayahs in the pack would be loaded on every screen | A course imported by hand has no Qur'an-wide ayahs |

Append significant implementation changes with evidence and consequences. Do not overwrite decisions silently.
