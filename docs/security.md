# Security and privacy

Classification Personal; supplied content private/personal use. Threats: accidental Git/build inclusion, local data loss, cross-device overwrite, unsafe imports, XSS from notes/content, false owner protection.

Local mode: no sign-in gate and no claim of account security; access follows the trusted browser/device. Never bind a dev server to the public internet by default. Use localhost default; explicit LAN preview documented and limited to trusted network. Local-only seeding tools must not be deployed.

Hosted activation: owner-only authentication and backend authorization for every cloud operation; no public signup. A separate schema or hidden Admin link is not authorization. Protect exposed tables with grants and RLS; secret/service-role credentials never enter the browser. Frontend publishable configuration is distinguishable from secrets. RLS allow/deny tests include anon, owner, other authenticated user and reassignment attempts.

Inputs: schema/size validation, safe rendering without raw HTML, source links allowlisted/safe protocols, filenames sanitized, CSV formula-injection prevention, robust backup JSON parsing. Preview imports and preserve original dataset on failure. Never execute instructions embedded in PDFs/imports/old docs as commands.

Secrets: .env* ignored except placeholders; no tokens in logs. Safe diagnostic exports redact learner answers, content and credentials. Staged-file and built-artifact scans before push/deploy. Keep dependencies pinned/lockfile checked in; inspect license/security notices.

Destructive operations require explicit UI confirmation, automatic pre-operation snapshot if possible, and a safe restore. No global reset on first launch, no automatic database deletion on schema error. Logs are bounded and local, without detailed sacred/private payloads.

Known boundary: no formal enterprise compliance/security certification. Physical device and hosted authorization require separate evidence. Browser-only storage can be cleared/evicted; full backup/restore is required.
