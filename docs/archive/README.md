# docs/archive

This directory contains documentation that is valid for reference but is not
part of daily development workflows. AI agents should not load these files
unless the task is explicitly operational, release-related, or forensic.

## Contents

| File | Category | Notes |
| --- | --- | --- |
| runbook-backup-restore.md | Operations | PostgreSQL backup and restore procedures |
| runbook-credential-rotation.md | Operations | ADMIN_API_KEY, R2, and database rotation |
| runbook-monitoring-alerts.md | Operations | Alert setup and incident severity levels |
| RELEASE_CHECKLIST.md | Release | R3 operator checklist |
| RELEASE_READINESS.md | Release | R3 readiness record; lists external blockers |
| STAGING_VALIDATION.md | Release | Staging smoke-test commands and blockers |
| PRODUCTION_ROLLOUT.md | Release | R3 rollout and rollback operator plan |
| PERFORMANCE_BASELINE.md | Historical | RTX 3060 baseline; budget policy |
| PROJECT_AUDIT_REPORT.md | Historical | Point-in-time executive audit (2026-06-13) |
| project-overview.txt | Superseded | Vietnamese-language overview (replaced by English docs) |
| production-next-steps.md | Superseded | Roadmap doc (content now in AI_PROJECT_CONTEXT + AI_TODO) |
| deploy-staging.md | Superseded | Staging deployment guide (DEPLOYMENT.md is canonical) |
| asset-optimization.md | Merged | Optimization checklist (merged into ASSETS.md) |
| asset-pipeline.md | Merged | Pipeline architecture (merged into ASSETS.md) |

## When To Use These Files

- **Operations tasks:** Use the runbook-*.md files for backup/restore,
  credential rotation, or monitoring alert setup.
- **Release tasks:** Use RELEASE_CHECKLIST.md, STAGING_VALIDATION.md, and
  PRODUCTION_ROLLOUT.md when executing a release.
- **Historical reference:** PROJECT_AUDIT_REPORT.md and PERFORMANCE_BASELINE.md
  provide point-in-time snapshots.
- **Superseded docs:** Load only if the active docs are missing context that
  cannot be found elsewhere.
