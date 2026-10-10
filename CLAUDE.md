# Claude project instructions

Owner-approved task: build Quran Class Mastery end to end locally, with professional quality and restrained design; no cloud credentials or SQL entry may block local work. Work autonomously through implementation, repair, and verification. Collect external deployment/activation decisions in the final morning report.

Read handoff.md, docs/requirements.md, docs/learning-methodology.md, docs/design-brief.md, docs/architecture.md, docs/content-integrity.md, docs/qa-checklist.md, and docs/overnight-goal.md before coding. These documents are the approved planning baseline. Also respect parent workspace/category instructions; user decisions here override conflicting skill defaults.

- Use agent-build-standard, forge-app-builder, advanced-product-intelligence, and relevant installed design/framework skills. If a named skill is unavailable, record it and use equivalent requirements already documented; do not stall local work.
- New project was explicitly authorized. Reuse useful logic from private-reference/original-app; never edit the original project or blindly copy its old instructions/default port.
- Default Next.js App Router/TypeScript; local IndexedDB, no required auth/backend. If a Vite PWA reuse substantially reduces risk, document the tradeoff before adopting it. Do not rewrite working code only for stack conformity.
- Scope is docs/requirements.md P0+P1; P2 remains deferred. All named user requests have functional acceptance criteria.
- No API/AI service, model key, SQL entry, live Supabase, paid tool, or content download is required for core study.
- Private PDFs, content packs, extracted text, reference code, screenshots of course pages, and audio stay out of GitHub. Check generated files and the staged diff before each push. Owner decision 2026-10-10: the course is built into the local app so nothing has to be imported. `scripts/bundle-course.mjs` copies the audited pack into `public/course/` (gitignored) at build time; it is never committed. A build that contains it must not be published to a public address without the owner saying so; `npm run build:public` builds without it.
- Confirm inherited content against sources; never invent or silently fix Quran text. Keep source assertions separate from verification evidence.
- Build one scheduler; distinguish hints/guesses/recognition/production/context. Never award mastery from card reveals or repeated immediate answers.
- Persist answers, scheduling, and session progress transactionally; handle resume, duplicate submissions, midnight, timezone, rollback and storage errors.
- Keep a durable checkpoint after each milestone in log.md and docs/project-status.md. Commit working checkpoints on a feature branch; push safe code to the authorized private repo when available.
- No cosmetic buttons, fabricated metrics, placeholder core pages, disabled core functionality, fake sync or mock content presented as real.
- Do not wait for teacher details: use reversible onboarding defaults (English meanings, optional production/audio, 10 minutes, America/New_York). Allow changing them later.
- Prepare deployment/schema files locally; no live cloud mutation or Vercel publication during the overnight goal. Do not bypass tool permission prompts or change global permission settings. Owner decision 2026-10-10, after the overnight goal: the app is published at https://quran-class-mastery.vercel.app without the course (`npm run deploy`, which also scans the live files), and the `quran_mastery` schema is applied to the Supabase project "Personal Projects" (see `supabase/README.md`). Later deploys of this project and later migrations to that schema still need the owner to ask; no other project or schema may be touched.
- Finish with docs/morning-report.md: launch URL, checks, content coverage, known gaps, final decisions, recovery steps. A real-device test and hosted activation are separate gates.
