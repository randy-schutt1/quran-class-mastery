# QA checklist and evidence

All boxes start unchecked. Record actual commands/results/version/device in evidence (ignored for private screenshots) and summarize safely here. Passing source tests does not prove deployed/device behavior.

## Build and launch

- [ ] Clean install from lockfile; no required environment file.
- [ ] ./start.sh launches from arbitrary caller directory; port availability checked.
- [ ] Production build, typecheck, lint and meaningful unit/integration tests pass.
- [ ] App opens, direct routes/reload/back/More/search work; console has no material errors.
- [ ] Safe /health and owner local-storage diagnostics report true state.

## Learning/data

- [ ] Real pack import used in local browser; counts and exclusions visible.
- [ ] Correct/incorrect/hinted/revealed/recognition/production/context outcomes remain distinct.
- [ ] FSRS/fallback transitions deterministic across time fixtures; actual library API tested.
- [ ] Duplicate tap/command/retry yields one event, one schedule advance and one reward.
- [ ] Reload/close/resume preserves completed attempts and position.
- [ ] Delayed mastery never awarded from immediate repeats; sibling leakage controlled.
- [ ] Midnight, timezone/DST changes, idle/background tabs, rest days, plan edits covered.
- [ ] Two tabs avoid clobber/duplicate credit; failure surfaces safe recovery.
- [ ] Backup export + import restores exact meaningful records; invalid/corrupt/version/quota failures leave original intact.
- [ ] Content edits/version changes preserve previous event references.

## Interface/content

- [ ] Search Arabic/English/notes, filters/sorts/clear-all and zero-results exercised.
- [ ] Every visible button/link audited with an actual meaningful outcome.
- [ ] Readable Arabic/diacritics, RTL/LTR and source-page references checked visually.
- [ ] Quran context records have textual/reference evidence; uncertain records quarantined.
- [ ] Keyboard/VoiceOver labels/focus/contrast/reduced motion and 44px targets reviewed.
- [ ] Onboarding and settings persist; no unknown empty states or sample stats in real mode.
- [ ] Owner admin import/edit/verify/diagnostics and destructive confirmations exercised.

## Production/offline/security

- [ ] Offline production shell/reload and cached course survive restart in secure desktop context.
- [ ] Service-worker update during an active session preserves data and avoids stale reload loop.
- [ ] Storage quota/private-mode behavior honest; no save-success toast on failure.
- [ ] Git tracked/staged files contain no PDFs/packs/private sources/secrets/private screenshots.
- [ ] Build outputs contain no private source content or developer seed endpoint.
- [ ] Mobile widths 360/390/430 and desktop 1440 inspected; WebKit browser checks recorded separately.
- [ ] Hosted owner/RLS tests: pending activation; never mark from local emulation.
- [ ] Physical iPhone install/offline/restore: pending owner/device access.

## Release gates

- [ ] Requirements P0/P1 traced to implementation and evidence.
- [ ] Git safe branch pushed; launch instructions exact; known issues/morning report updated.
- [ ] Forge registration/launch tested or explicitly pending according to its rules.
- [ ] Deployment/live SQL approval packet ready; no unapproved external mutation.
