# Architecture

## Proposed stack

Next.js App Router + TypeScript, Tailwind and accessible shadcn-style controls, IndexedDB via a maintained small library (Dexie is a candidate), pinned FSRS library, PWA manifest/service worker. No cloud dependencies on critical path. Next.js matches apps workspace convention; old Vite app is reference. A documented Vite reuse is acceptable if it materially improves reliability and can deploy an app shell to Vercel.

## Separation

UI → application commands/session planner → domain scheduler/content rules → repository interface → local IndexedDB. Reports derive from immutable review events and versioned content; mutable projections are rebuildable. Keep storage and scheduler calls out of individual components.

Suggested folders: src/app (routes), components (accessible UI), features (today/path/practice/words/progress/library/settings/admin), domain (types/rules), services (planner/scoring/reports), storage (repositories/migrations), lib (search/time/validation), public (licensed shell assets only), tests, docs, scripts. private-* never imported by production modules.

## Transaction contract

One completed answer command atomically inserts an immutable event, advances the relevant schedule, checkpoints the session, and updates/rebuilds projections. Idempotency key prevents double-tap/retry duplicates. Debouncing is insufficient. Serialize writes or use version checks for concurrent tabs; detect active-session ownership and notify rather than clobber. Reload/retry recovers from committed records, not a temporary UI state.

## Updates and connection

Superseded on 2026-10-10 by the owner's decision (see the decision log): there is no offline shell. Nothing of the app is kept in the browser; every opening loads it from the server. Course data, answers and the library still live in IndexedDB. Detect quota/unavailable storage, stop fake saves and explain recovery. A browser cache is not a backup.

## Optional cloud

Supabase adapter later, enabled explicitly after owner login/setup. Local history remains usable if auth expires. Bind data to owner/account; no silent reassignment of local profile on login. Outbox with idempotent events, versioned projections, conflict handling and clear local/pending/cloud states. Recompute schedules deterministically from events using documented ordering; concurrent same-card events and divergent content versions need conflict handling rather than last-writer-wins loss.

## Tradeoffs

Local-only does not sync devices. Hosted app shell may be public while source content remains local; owner-only service/API access must be separately enforced when activated. Full private-content cloud backup is deferred. No server needed for local study scheduling; no daily cron. AI is not required.

## Health

Add a safe /health route/page exposing version and local-mode capability only; database health on a server cannot verify a browser's IndexedDB. Owner diagnostics performs a local storage probe and reports actual migration/status, backup age and error log without secrets/content dumps.

## As built — 0.1.0 (2026-10-10)

- **Static export.** `next.config.ts` sets `output: 'export'`. Every route is a client-rendered shell; there is no server code, no route that reads a request, and so nothing private that a deployment could expose. Routes that need an id use a query string (`/word/?id=…`) because ids come from private content and cannot be enumerated at build time.
- **Layers as planned.** `src/features` (screens) → `src/services` (commands) → `src/domain` (pure rules) → `src/storage` (Dexie). Components never call the scheduler or the database directly; they call a service or read through `features/data.ts`, which keeps a live view of the small tables.
- **Answer command.** `services/study.ts` `submitAnswer` runs one read-write transaction over events, schedules, sessions and days. The event's `commandId` is `sessionId:itemKey` with a unique index, so a retry returns the first result. The session row carries a `revision`; a stale revision or a different owner tab is refused.
- **Projections.** `schedules` and `days` are rebuilt from `events` by `rebuildProjections`. The same code runs after a merge restore. XP is never stored; since 0.13.0 it includes the games' points and gives the level (`src/domain/xp.ts`).
- **Exam mode.** Answers are checkpointed on the session row and become events only at "Save results", one transaction, idempotent per item.
- **No offline shell; updates by themselves.** `scripts/build-app.mjs` gives each build a name, passes it to `next build` (`NEXT_PUBLIC_BUILD`) and writes it to `out/version.json`. `AppShell` asks for that file when the app comes to the front (`src/lib/keep-current.ts`) and loads the page again, once, when the published build is not the one running, waiting while a session is on screen, a sync is under way, a dialog is open or something typed is unsaved. It asks only when brought to the front, never while loading, so it cannot loop. `out/sw.js` (`scripts/sw-retire.js`) has no fetch listener: it only removes the shell and worker that 0.4.0 to 0.5.0 installed, taking over as an update did then. The session screen is prefetched so an open copy can start studying through a dropped connection.
- **Local launcher.** `scripts/serve.mjs` serves `out/` on 127.0.0.1 with a content security policy, and offers the private pack and PDFs at `/__local/*` to loopback requests addressed to localhost only. Those routes are not in the build.
- **Deviation from the workspace default stack:** no Supabase and no shadcn/ui package. Storage is local by requirement; UI primitives are a small hand-written set in `src/components/ui.tsx` to keep dependencies few.

## As built — the Path in steps (0.7.0, 2026-10-10)

- **`domain/translate.ts`** is translating whole ayahs: which words of an ayah are forms of entries the learner has met, which ayahs are picked (the largest share of studied words first), the whole-ayah card in both directions, and how far a step's translating stage has got, read from its answers. The two screens are in `features/session/tasks4.tsx`.
- **`domain/path.ts`** reads the Path from the answer log: steps, the state of each of their seven stages, which lesson is open, and why a new step is held. It stores nothing. Because sync carries answers, the Path arrives on another device with them.
- **`domain/stages.ts`** builds the cards of a stage, a repair, a check, a lesson check, the part checkpoint and the weekly mix. Whether a stage is done is decided in `path.ts` from the answers, never from a session having ended.
- **`domain/cards.ts`** holds every rule about what a question may offer (one right answer, one prompt per spelling) and one factory, `cardMaker`, used by the stages and by daily reviews.
- **`domain/selection.ts`** sorts earlier words into four pools (weak, due, recent, older) that stages draw from.
- **`domain/formats.ts`** maps each exercise to one of the six stored task types, a skill, and whether it can move a schedule.
- **`services/study.ts`** applies the one-per-day rule when an answer is saved, records how long since the answer was on screen, saves one answer per word for cards that cover several, and plans a missed card's return.
- **`lib/arabic-forms.mjs`** is the one place Arabic is compared: the writing conventions of the Qur'an text and the course evened out, the strict comparison that makes an ayah link, and the lenient one a written answer is held to. It is plain JavaScript because `scripts/link-ayahs.mjs` loads it without a build; `lib/arabic.ts` and `lib/arabic-match.ts` re-export from it.
- **`scripts/align-translation.mjs`** writes the proposed translation links for the whole course by loading `domain/alignment.ts` as it is (Node reads TypeScript directly from 22.18). The review screen uses that file when a build carries it and otherwise runs the same code itself.
- **`domain/alignment.ts`, `domain/bilingual.ts`, `services/translation.ts`** handle the verse translation: loading it when a build carries it, proposing links, checking that a confirmed link still fits the text, and building two-language cards.
- **`domain/path-config.ts`** holds every number.
- **Building and testing a branch** is done in a scratch copy of the tree, so `./out`, which the owner's local copy serves, is not replaced by work in progress.

## As built — games and fresher numbers (0.13.0, branch `games-and-fixes`)

- **Games** (`src/features/play/`, `src/domain/games.ts`, `src/services/games.ts`). A round is not a session: it is held in the page, and each answer goes straight to `saveGameAnswers`, one transaction over answers and days, before its result is shown. It never writes schedules or sessions. A reload ends the round; what was answered stays.
- **What waits for what is on screen** (`src/lib/on-screen.ts`). The session screen and a game round mark themselves. Sync defers fetching while either is marked, or while an open session has a heartbeat under three minutes old (`SYNC_WAITS_FOR_SESSION_MS`, `src/services/sync.ts`); the app's own update waits for a game round as it does for a session. Sync also runs every two minutes while the page is visible (`useAutoSync`).
- **Exams ended early** go through `commitExamAnswers` (`src/services/study.ts`), the same commit the results page uses, from `endSession`, from a replaced session and from `finalizeExam`.
- **Answer order** for reports, points and games: `src/domain/order.ts`.

