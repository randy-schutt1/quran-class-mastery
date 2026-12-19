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

## Prepared, not applied — 2026-10-10

- `vercel.json`: static output from `out/`, security headers, `noindex`, no-cache for `sw.js`. Not deployed; no Vercel project was created or linked.
- `.vercelignore`: private folders, tests and evidence excluded even from a CLI upload.
- `out/` after `npm run build`: 2.6 MB, 128 files, scanned clean of private content.
- `supabase/migrations/20261010000000_quran_mastery_progress.sql` with `supabase/README.md`: a progress-only schema with an owner allowlist and row level security. **Never executed**: the Docker daemon was not running and no Postgres was available, so it is unvalidated SQL. The README lists the checks to run first.
- The app contains no Supabase client and makes no network request beyond loading its own files.

To deploy after approval: create the Vercel project from the repository, keep the defaults in `vercel.json`, deploy `main` after the merge, open the address once online on the phone, then follow the iPhone checklist in [approval-queue.md](approval-queue.md).

## Applied — 2026-10-10 (owner request: "deploy to vercel and add the supabase schema")

The section above describes the state before this. What is live now:

**Vercel**

- Project `quran-class-mastery` in the team `brightwaveai-7821's projects`. Production address: https://quran-class-mastery.vercel.app
- Deployed from this Mac with the CLI (`npm run deploy`), not from Git. The host runs `npm run build:public`, a static build that never includes the course; `vercel.json` sets `"framework": null` so the exported `out/` folder, including the service worker written after `next build`, is what is served.
- No environment variables, no functions, no database connection. The CLI wrote a `.env.local` holding a short-lived token when linking; it was deleted, since the app needs no env file.
- Verified after deploying: every route returns 200 and unknown paths 404; security headers and `noindex` are present; `/course/*` is absent; all 135 served files were downloaded and scanned clean against the 688 private-pack fingerprints (`npm run scan:hosted`); the core, offline and layout browser tests pass against the address in desktop Chromium, phone-sized Chromium and phone-sized WebKit (`npm run e2e:hosted`: 35 passed, 4 skipped).
- Not verified: anything on a physical iPhone. The address is public and unlisted; anyone who has it gets an empty app with no course and no data.
- Roll back: `vercel rollback` to an earlier deployment, or `vercel project rm quran-class-mastery` to remove the site.
- Correction, later the same day: the project **is** connected to GitHub (linking it with the CLI did that). Merging into `main` deploys to production; pushing another branch makes a preview, which needs a Vercel sign-in to open. Previews are built without the sync settings, so their Sync panel says the app is not connected.

**Supabase**

- Schema `quran_mastery` applied to "Personal Projects". Details, checks and the removal command are in `supabase/README.md`.
- The app does not use it yet. `health.json` still reports `"cloud": "not-configured"`, which is true.

## Changed later on 2026-10-10 (0.3.0): the hosted copy includes the course

Owner decision: fix the workbook's course into the app rather than import it. The host now runs `npm run build`, which builds `course/pack.json` in. `npm run deploy` then checks that the course on the host is byte-for-byte the tracked file and that no course text, PDF or credential appears anywhere else. The statements above that the hosted build "never includes the course" describe 0.2.1.

## What is saved where, and what a failure costs (2026-10-11)

| | Where it is | Lost if this device is lost |
|---|---|---|
| An answer, the moment it is given | This device | Only if it had not yet been confirmed in the profile |
| An answer the database has answered for | This device and the profile | No |
| A setting, a note, a milestone, a plan, a decision about a translation link | This device, and the profile once confirmed | Only what was still waiting |
| The words typed in an answer | This device only | Yes |
| A session that is still open, with what its current card has shown | This device only | Yes |
| Corrections made in Owner tools | This device only | Yes |
| PDFs added to the library by hand | This device only | Yes |
| The verse translation and the course PDFs | Private storage, fetched to each device that has the profile open | No: fetched again |

Settings, Your profile shows the first three as separate lines: saved on this device, confirmed in your profile, waiting to be sent. An answer counts as confirmed only after the database has answered for it.

**A request that is not answered.** A call to the database is given up after 20 seconds (`CLOUD_TIMEOUT_MS`); a download after 30 seconds with nothing arriving (`DOWNLOAD_IDLE_MS`). It is reported as "did not answer in time", which is a different state from "could not be reached": the request may have arrived. Nothing from it is counted as confirmed. The next sync sends it again, and the database stores nothing twice. Study is never held up by any of this: an answer is saved on the device first, always.

**Recovery.** A new device: open the site and type the passphrase. A forgotten passphrase with a device still open: change it there. A forgotten passphrase with no device open: the profile cannot be opened, and there is no reset. A lost database: every device that had the profile open still holds the whole history, and a backup file carries it. A device with the profile open is not reminded to make a backup, by the owner's choice, so that file is the owner's own to remember.

## Changed 2026-12-19: the course is not in GitHub, so the site is published from the Mac

The repository is public. The owner chose to take the course out of it rather than make it private (`docs/decision-log.md`). The course's three files live in `private-content/course/` on the Mac (`course/README.md`).

- **`npm run deploy`** (`vercel deploy --prod --yes`, then `npm run scan:hosted`): the Vercel CLI uploads the folder less its built-in ignore list (`.git`, `node_modules`, `.vercel`, `.env.local` and the like) and less `.vercelignore`; it does not read `.gitignore` (Vercel CLI 55.0.0, `getVercelIgnore` in its client). `.vercelignore` lets in exactly `private-content/course/pack.json`, `ayah-links.json` and `repeated-ayahs.json`, and nothing else from `private-content/`. Vercel then runs `npm run build` (`vercel.json`) with them, as before. `scan:hosted` compares the host's course with these files.
- **A merge into `main`:** the project is still connected to GitHub and Vercel still starts a production build, but GitHub has no course, and `scripts/bundle-course.mjs` stops a production build on Vercel that has none. The build fails and the live site stays as it was. Run `npm run deploy` from the Mac after merging. Previews (other branches) build with no course, as `npm run build:public` does.
- **On purpose without the course:** `QCM_BUNDLE_COURSE=0` (`npm run build:public`) still builds a copy with no course anywhere, Vercel included.

**Stale lines above.** The sections dated before 0.3.0 describe a site deployed from the Mac, with no course in it and no database connection. Since 2026-10-10 Vercel builds from GitHub on a merge to `main`, the course is built in, and the profile's database is connected. Those sections are kept as history.
