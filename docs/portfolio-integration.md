# Portfolio integration

Primary Forge Ilm & Mastery; secondary Taqwa. Project ID quran-class-mastery; folder apps/quran-class-mastery; provisional port 3036 (recheck launcher and listeners before use). Status planning now, local MVP only after functional validation.

Parent workspace requires Git remote, start.sh and Forge launcher/card for a runnable artifact. No runnable artifact is present at preparation time. Before final local release, read Forge Portal instructions and inspect its dirty state. Prepare narrowly scoped launcher PROJECTS entry and matching card in the appropriate forge using actual existing shape. Never overwrite unrelated entries or restart/change live daemons blindly.

If Forge skill requires manual insertion into live files, provide ready snippets and list the pending action at the end; do not wait during core build. Test real launch through the card when integrated. A prepared portfolio-entry.json is not equivalent to a working card. Record integration as pending until actual insertion/launch succeeds.

## Status — 2026-10-10

Runnable artifact exists: `./start.sh` on port 3036, Git remote `github.com/randy-schutt1/quran-class-mastery`. **Forge Portal wiring is not applied.** `forge/portfolio/forge-portal` was on branch `codex/forge-resource-os` with five modified, uncommitted files, there was no `forge/CLAUDE.md` to follow, and the launcher is tied to live daemons. Editing it would have mixed this change into someone else's work in progress. Ready-to-paste entries are in `docs/forge/`; port 3036 does not appear in `launcher.js` or `forges.js`. The workspace completion gate (card launches the app) therefore remains open and is item 4 in the approval queue.
