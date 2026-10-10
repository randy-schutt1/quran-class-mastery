# Architecture

## Proposed stack

Next.js App Router + TypeScript, Tailwind and accessible shadcn-style controls, IndexedDB via a maintained small library (Dexie is a candidate), pinned FSRS library, PWA manifest/service worker. No cloud dependencies on critical path. Next.js matches apps workspace convention; old Vite app is reference. A documented Vite reuse is acceptable if it materially improves reliability and can deploy an app shell to Vercel.

## Separation

UI → application commands/session planner → domain scheduler/content rules → repository interface → local IndexedDB. Reports derive from immutable review events and versioned content; mutable projections are rebuildable. Keep storage and scheduler calls out of individual components.

Suggested folders: src/app (routes), components (accessible UI), features (today/path/practice/words/progress/library/settings/admin), domain (types/rules), services (planner/scoring/reports), storage (repositories/migrations), lib (search/time/validation), public (licensed shell assets only), tests, docs, scripts. private-* never imported by production modules.

## Transaction contract

One completed answer command atomically inserts an immutable event, advances the relevant schedule, checkpoints the session, and updates/rebuilds projections. Idempotency key prevents double-tap/retry duplicates. Debouncing is insufficient. Serialize writes or use version checks for concurrent tabs; detect active-session ownership and notify rather than clobber. Reload/retry recovers from committed records, not a temporary UI state.

## Offline/PWA

Cache versioned shell and licensed fonts; course data/library lives in IndexedDB. Local study needs no network after initial load/import. Never cache auth/error/API responses indiscriminately. Update notice offers safe session completion before reload; data migrations preserve export/recovery. Detect quota/unavailable storage, stop fake saves and explain recovery. A browser cache is not a backup.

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
- **Projections.** `schedules` and `days` are rebuilt from `events` by `rebuildProjections`. The same code runs after a merge restore. XP is never stored.
- **Exam mode.** Answers are checkpointed on the session row and become events only at "Save results", one transaction, idempotent per item.
- **Offline shell.** `scripts/build-sw.mjs` writes `out/sw.js` with the exported file list and a content hash. Install precaches everything; activation never skips waiting on its own; navigation and the router's `HEAD` probes are answered from cache. Cross-origin requests and `/__local/*` are never handled.
- **Local launcher.** `scripts/serve.mjs` serves `out/` on 127.0.0.1 with a content security policy, and offers the private pack and PDFs at `/__local/*` to loopback requests addressed to localhost only. Those routes are not in the build.
- **Deviation from the workspace default stack:** no Supabase and no shadcn/ui package. Storage is local by requirement; UI primitives are a small hand-written set in `src/components/ui.tsx` to keep dependencies few.
