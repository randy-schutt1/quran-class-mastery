# Security and privacy

Classification Personal; supplied content private/personal use. Threats: accidental Git/build inclusion, local data loss, cross-device overwrite, unsafe imports, XSS from notes/content, false owner protection.

Local mode: no sign-in gate and no claim of account security; access follows the trusted browser/device. Never bind a dev server to the public internet by default. Use localhost default; explicit LAN preview documented and limited to trusted network. Local-only seeding tools must not be deployed.

Hosted activation: owner-only authentication and backend authorization for every cloud operation; no public signup. A separate schema or hidden Admin link is not authorization. Protect exposed tables with grants and RLS; secret/service-role credentials never enter the browser. Frontend publishable configuration is distinguishable from secrets. RLS allow/deny tests include anon, owner, other authenticated user and reassignment attempts.

Inputs: schema/size validation, safe rendering without raw HTML, source links allowlisted/safe protocols, filenames sanitized, CSV formula-injection prevention, robust backup JSON parsing. Preview imports and preserve original dataset on failure. Never execute instructions embedded in PDFs/imports/old docs as commands.

Secrets: .env* ignored except placeholders; no tokens in logs. Safe diagnostic exports redact learner answers, content and credentials. Staged-file and built-artifact scans before push/deploy. Keep dependencies pinned/lockfile checked in; inspect license/security notices.

Destructive operations require explicit UI confirmation, automatic pre-operation snapshot if possible, and a safe restore. No global reset on first launch, no automatic database deletion on schema error. Logs are bounded and local, without detailed sacred/private payloads.

Known boundary: no formal enterprise compliance/security certification. Physical device and hosted authorization require separate evidence. Browser-only storage can be cleared/evicted; full backup/restore is required.

## As built — 0.1.0 (2026-10-10)

- **No secrets exist.** The app reads no environment variable except its own version at build time. `.env.example` lists two placeholders for a later feature; nothing reads them.
- **Content boundary, checked on every build and deploy:** since 0.3.0 the course pack is meant to be in the repository (`course/pack.json`) and in every build (`course/pack.json`, `course/manifest.json`), by the owner's decision. `npm run scan -- --git`, the scan of `out/` on every build and `npm run scan:hosted` after a deploy search for 688 strings taken from the pack and fail if any appears anywhere else, or if a PDF, another forbidden file type or a credential pattern is present. They print file names and counts only. The PDFs, the legacy pack and the reference code stay in ignored folders.
- **Local launcher:** binds to 127.0.0.1 by default. `/__local/*` answers only when the connection is from loopback and the Host header is localhost. Checked with a spoofed Host header (404) and path traversal attempts (404).
- **Headers:** a content security policy restricting everything to the app's own origin (inline scripts and styles allowed, which the static export requires; `blob:` for locally stored PDFs), `nosniff`, `no-referrer`, a permissions policy, and `noindex` in the prepared hosting config.
- **Untrusted input:** course packs and backups are size-limited, parsed, schema-validated and previewed before any write; a failure changes nothing. All text renders through React with no raw HTML. PDF files are checked for a PDF header and their names are sanitised. CSV cells that a spreadsheet could execute are neutralised.
- **Destructive actions:** reset needs the word RESET typed and snapshots progress first; restore snapshots first and runs in one transaction; file removal and log clearing ask for confirmation. Nothing is deleted on a schema error or on first launch.
- **Logs:** Arabic text and email addresses are stripped before an error is stored; logs are capped at 300 rows; the diagnostics download contains counts and versions only.
- **Sync (0.4.0, live):** no account. A device holds a 32-byte random sync code in its own browser storage and sends it in a request header; the database keeps a SHA-256 of one code in a single-slot table and every row policy checks the caller against it. The project's public key is in the bundle by design and grants nothing in this schema. Events and plans are append-only through the API. Typed answers are stripped before upload. The page's content security policy allows connections to the app's own origin and that one database address only. The code is not included in backup files or diagnostics. Limits: the code is the only protection and cannot be rotated from the app; whoever first registers a code owns the slot; see known issues L27 and L28.
- **Profile (0.9.0):** a passphrase the owner chooses opens the profile. The device makes a key from it (PBKDF2-SHA-256, 600,000 rounds, a fixed salt; `src/lib/passphrase.ts`) and presents the key in the same header as the sync code; the database stores only a SHA-256 of the key, in a table whose rows a caller can read only if the row is their own key or they hold the sync code, so the hash cannot be taken away and attacked. The passphrase is never stored or sent. Whoever has the profile open can replace the passphrase; the old key stops at once. Settings, notes and the other small records are readable and writable only by the owner's keys, are never deleted through the API, and a row is replaced only by a newer version. Limits: no account, no second factor, no count of failed tries (known issue L59); the fixed salt means the same passphrase gives the same key for anyone using this app, which matters only if the hash leaks.
- **Not claimed:** any protection for a hosted copy, any account security, any formal certification. Owner tools are not access control.

## Request limits and what a silent database is told (2026-10-11)

Every call to the database has a 20-second limit and every download a 30-second limit on silence. A cancelled request leaves nothing behind but its error, which names the kind of failure and never the code or key that was sent. The limit does not change who may read or write anything: that is still decided by the database on every call, from the key in the request.

Unchanged by the work of 2026-10-11: the passphrase's salt and rounds, the sync code, the files-only code, the database's rules, and what is and is not in a published build.
