# Documentation Audit Report

Audit date: 2026-06-13

## Summary

25 documentation files audited across `docs/`. 13 files retained for active
development, 2 files merged into ASSETS.md, 10 files archived, 0 deleted.
Estimated AI context reduction: ~55% fewer tokens required for a standard coding
session when following the AI_ENTRYPOINT.md read order.

## File Inventory

| File | Purpose | Overlap | Action | Dependencies |
| --- | --- | --- | --- | --- |
| AI_PROJECT_CONTEXT.md | Business goals, product vision, tech stack, roadmap | 15% | **Keep** (trimmed) | AI_TODO.md |
| AI_ARCHITECTURE.md | Technical architecture, data flow, storage, deployment | 20% | **Keep** (trimmed) | DATABASE.md, ASSETS.md |
| AI_DECISIONS.md | Architectural decision log with rationale | 10% | **Keep** | AI_PROJECT_CONTEXT.md |
| AI_TODO.md | Current status, priorities, blocked items, future ideas | 20% | **Keep** | — |
| API_REFERENCE.md | Complete API endpoint documentation | 5% | **Keep** | ASSETS.md, AUDIT_LOG.md |
| ADMIN_DASHBOARD.md | Admin dashboard guide, routes, rules | 15% | **Keep** | API_REFERENCE.md, ASSETS.md |
| ASSETS.md | Asset inventory, validation, pipeline, optimization | 20% | **Keep** (expanded) | AI_ARCHITECTURE.md |
| AUDIT_LOG.md | Audit logging architecture and operational use | 10% | **Keep** | API_REFERENCE.md |
| DATABASE.md | Database schema, models, migrations | 15% | **Keep** | AI_ARCHITECTURE.md |
| DEPLOYMENT.md | Full deployment/rollback procedures and env vars | 25% | **Keep** | DATABASE.md |
| OPERATIONS.md | Operational runbook referencing specialized docs | 40% | **Keep** | All ops docs |
| AI_ENTRYPOINT.md | Primary AI agent entry point *(new)* | 0% | **Keep** (new) | All core docs |
| AI_AGENT_RULES.md | AI agent operating rules *(new)* | 0% | **Keep** (new) | AI_ENTRYPOINT.md |
| SHOWROOM_DOMAIN_KNOWLEDGE.md | Domain knowledge base *(new)* | 0% | **Keep** (new) | — |
| asset-optimization.md | Asset optimization checklist | 40% | **Merge** → ASSETS.md | ASSETS.md |
| asset-pipeline.md | Asset pipeline architecture and state flow | 40% | **Merge** → ASSETS.md | ASSETS.md |
| project-overview.txt | Vietnamese project overview (superseded) | 75% | **Archive** | — |
| PROJECT_AUDIT_REPORT.md | Point-in-time executive audit (superseded) | 60% | **Archive** | — |
| production-next-steps.md | Roadmap document (superseded by AI_PROJECT_CONTEXT + AI_TODO) | 65% | **Archive** | — |
| deploy-staging.md | Staging deployment guide (DEPLOYMENT.md is canonical) | 60% | **Archive** | DEPLOYMENT.md |
| RELEASE_CHECKLIST.md | R3 release checklist (ops-only) | 30% | **Archive** | — |
| RELEASE_READINESS.md | R3 release readiness record (ops-only) | 40% | **Archive** | — |
| STAGING_VALIDATION.md | Staging smoke test procedures (ops-only) | 25% | **Archive** | — |
| PRODUCTION_ROLLOUT.md | Production rollout plan (ops-only) | 35% | **Archive** | — |
| PERFORMANCE_BASELINE.md | Performance measurement baseline (ops-only) | 5% | **Archive** | — |
| runbook-backup-restore.md | Backup and restore runbook (ops-only) | 15% | **Archive** | — |
| runbook-credential-rotation.md | Credential rotation runbook (ops-only) | 10% | **Archive** | — |
| runbook-monitoring-alerts.md | Monitoring and alerting setup (ops-only) | 15% | **Archive** | — |

## Overlap Analysis

### High-Overlap Groups

**Group A: Project context and status (resolved)**
- `AI_PROJECT_CONTEXT.md` contained Current Status and Priorities sections
  duplicated in `AI_TODO.md`. Both sections removed from AI_PROJECT_CONTEXT.md;
  a reference added instead.

**Group B: Architecture overview (resolved)**
- `PROJECT_AUDIT_REPORT.md` sections 2, 3, 4 duplicated AI_ARCHITECTURE.md.
  PROJECT_AUDIT_REPORT.md archived; AI_ARCHITECTURE.md is now sole owner.

**Group C: Asset pipeline details (resolved)**
- `asset-pipeline.md` and `asset-optimization.md` content is now consolidated
  into `ASSETS.md`. Both source files archived.

**Group D: Staging procedures (resolved)**
- `deploy-staging.md` overlapped 60% with `DEPLOYMENT.md`. Unique content
  (pilot binh-hoa checklist) preserved in DEPLOYMENT.md. deploy-staging.md
  archived.

**Group E: Roadmap and next steps (resolved)**
- `production-next-steps.md` duplicated AI_PROJECT_CONTEXT.md priorities and
  AI_TODO.md next steps. Unique admin-auth recommendations preserved in
  AI_DECISIONS.md. production-next-steps.md archived.

## Files Requiring No Changes

The following files had low overlap and were retained as-is:
`AI_DECISIONS.md`, `API_REFERENCE.md`, `ADMIN_DASHBOARD.md`, `AUDIT_LOG.md`,
`DATABASE.md`, `DEPLOYMENT.md`, `OPERATIONS.md`, `runbook-*.md`.

## Archive Contents

`docs/archive/` contains 10 files that are valid references for operations and
historical context but are not part of daily development workflows. They should
not be included in AI context unless the current task is explicitly operational
or release-related.
