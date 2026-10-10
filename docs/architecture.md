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
