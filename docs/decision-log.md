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

Append significant implementation changes with evidence and consequences. Do not overwrite decisions silently.
