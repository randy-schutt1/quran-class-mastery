# Documentation map

## Product

- [requirements.md](requirements.md): scope and acceptance.
- [user-flows.md](user-flows.md): journeys, errors and empty states.
- [design-brief.md](design-brief.md): visual and mobile design.
- [learning-methodology.md](learning-methodology.md): recall and scheduling.
- [study-plan-and-motivation.md](study-plan-and-motivation.md): time plans and gamification.
- [content-integrity.md](content-integrity.md): course ingestion and sacred-text rules.
- [product-intelligence.md](product-intelligence.md): adaptation and reports.

## Engineering

- [architecture.md](architecture.md), [data-model.md](data-model.md), [security.md](security.md).
- [cloud-and-deployment.md](cloud-and-deployment.md), [expansion-guide.md](expansion-guide.md).
- [portfolio-integration.md](portfolio-integration.md).

## Execution and release

- [build-plan.md](build-plan.md), [overnight-goal.md](overnight-goal.md), [overnight-runbook.md](overnight-runbook.md).
- [qa-checklist.md](qa-checklist.md), [uat-test-plan.md](uat-test-plan.md).
- [project-status.md](project-status.md), [decision-log.md](decision-log.md), [risk-register.md](risk-register.md).
- [backlog.md](backlog.md), [release-notes.md](release-notes.md), [known-issues.md](known-issues.md).
- [approval-queue.md](approval-queue.md), [morning-report.md](morning-report.md).

Root log.md is operational history; CHANGELOG.md is version history. Root change.md and agent.md are navigation aliases, not separate truths.

## Added with release 0.1.0

- [content-audit.md](content-audit.md): what was checked in the course content, how, and the counts.
- [requirements-trace.md](requirements-trace.md): each requirement, where it lives, which test covers it.
- [button-audit.md](button-audit.md): every control and its outcome.
- `forge/`: ready-to-paste Forge Portal entries (not applied).
- `../supabase/`: prepared, unapplied schema for a later sync feature.

## Added with release 0.7.0

- [path-audit-and-spec.md](path-audit-and-spec.md): the audit of the Path and the plan the steps, stages and translation work were built from.
- `../src/domain/path-config.ts`: every number the Path runs on, in one place.
- `../quran/README.md` (second half): the verse translation, its source, and what is not settled about permission.

## Added on the branch `learning-upgrades` (2026-10-11)

- [learning-upgrades-run/completion-report.md](learning-upgrades-run/completion-report.md): what was built from the audit of 2026-10-11, criterion by criterion, with its evidence and what is left for the owner.
- [learning-upgrades-run/validation.md](learning-upgrades-run/validation.md): every check, where it ran and what it found.
- Five packets for review, none of them active: [pilot-spec.md](learning-upgrades-run/pilot-spec.md), [unseen-assessment-spec.md](learning-upgrades-run/unseen-assessment-spec.md), [evaluation-protocol.md](learning-upgrades-run/evaluation-protocol.md), [content-review-packet.md](learning-upgrades-run/content-review-packet.md), [device-verification-packet.md](learning-upgrades-run/device-verification-packet.md).
- `../src/domain/evidence.ts`: the rules for what a card saves before it shows anything. `../src/domain/concepts.ts`: the gate for reviewed teaching content, with nothing behind it.
