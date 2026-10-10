# Cloud and deployment preparation

## Overnight scope

Build/test locally without credentials. Prepare production build, .env.example, migration design, integration guide and final activation checklist. GitHub private code storage is authorized. Vercel publication and live Supabase application wait until the local result and approval packet are ready. Never pause local work to request keys or manual SQL.

## Vercel

Deploy only code/app shell/allowed assets. private-* folders are excluded from framework imports and build tracing/output; verify output contents, not only .gitignore. Configure routes, manifest icons, service worker, headers/CSP and cache update behavior. Production preview must not expose developer seeding endpoints. Show exact required configuration in final packet, owner access choice and rollback target.

## Supabase

When implementing the optional adapter, recheck changelog/current official docs. Prepare versioned migration(s) through the installed CLI's supported commands and local validation. Add tables to a dedicated quran_mastery schema if the target project allows; schema exposure/grants and RLS are separate. Owner authorization must be enforced, not just TO authenticated. No production SQL run during overnight build. If local Supabase/Docker unavailable, record SQL unexecuted and finish the core app.

Cloud stores progress initially, not supplied content. Multi-device progress requires account-bound events, idempotent outbox, conflict-safe schedule reconstruction and reload verification on two signed-in devices. Show local saved, pending, cloud confirmed, conflict/error, and recovery backup separately. No 'synced' label based on a health ping.

## iPhone route

1. Local desktop launch and narrow-screen/WebKit checks.
2. Optional same-Wi-Fi browser preview; Mac localhost is not iPhone localhost.
3. Owner-approved trusted HTTPS URL for install/service worker; signed-in owner setup if enabled.
4. Import the private pack and PDFs on the iPhone (or explicit approved secure transfer). A Git clone does not contain them.
5. Add to Home Screen; test fresh launch, offline session/reload, persistence, audio if present, backup/restore and service-worker update.

Do not equate desktop WebKit emulation with iOS Safari. Existing hosting/keys can be connected afterward, but deployment/access and device gates remain explicit.

References: https://supabase.com/docs/guides/database/postgres/row-level-security ; https://developer.apple.com/videos/play/wwdc2023/10120/ ; https://code.claude.com/docs/en/goal
