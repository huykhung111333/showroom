# R3 Release Checklist

Last audited: 2026-06-14

Legend:

- **AUTO**: repository automation
- **OPERATOR**: manual verification
- **APPROVAL**: explicit production approval required
- **DESTRUCTIVE**: can remove or overwrite data

## Release Identification

- [ ] **OPERATOR** Worktree changes reviewed; release commit/tag recorded.
- [ ] **AUTO** `npm run release:verify` passes from repository root.
- [ ] **OPERATOR** No known failing tests, warnings requiring release block, or
  unreviewed migrations.

## Migration And Backup

- [ ] **AUTO** Clean-database migration verification passes.
- [ ] **AUTO** R3-baseline upgrade verification preserves marker data.
- [ ] **AUTO** Repeated `prisma migrate deploy` is idempotent.
- [ ] **OPERATOR** Latest staging backup checksum verified.
- [ ] **OPERATOR, DESTRUCTIVE** Restore drill completed against a disposable
  local/staging database using `--confirm-destroy-target <DB_NAME>`.
- [ ] **OPERATOR** Restored Products, Environments, Assets, references, and
  AuditEvent integrity verified when the backup contains that table.
- [ ] **OPERATOR** Restored Showrooms, placements, Room Templates, working-copy
  snapshots, and thumbnail Asset references verified.

## Staging

- [ ] **OPERATOR** Staging URLs and credentials supplied outside Git.
- [ ] **OPERATOR** `node scripts/smoke-read.js` passes against staging.
- [ ] **APPROVAL, OPERATOR** Staging write lifecycle passes with
  `TARGET_ENVIRONMENT=staging` and `--allow-staging-write`.
- [ ] **OPERATOR** Test Asset/object and optional test Product reference cleaned.
- [ ] **OPERATOR** Upload/create/complete/delete and replacement audit events
  verified.
- [ ] **OPERATOR** Showroom V2 override Save/reload, invalid publish preservation,
  working-copy publish, and public thumbnail delivery verified.
- [ ] **OPERATOR** Any Phase 5 thumbnail test object/Asset is cleaned after
  verification; referenced production thumbnails are untouched.

## Showroom V2 Phase 5 Closeout

- [ ] **AUTO** Phase 5 working-copy Playwright scenario passes.
- [ ] **AUTO** Backend publish validation tests pass.
- [ ] **OPERATOR** Runtime override behavior is verified, including
  `tourAvailable`.
- [ ] **OPERATOR** Thumbnail capture behavior is verified against the configured
  spawn.
- [ ] **OPERATOR** Release owner accepts the documented validation, audit, and
  READY thumbnail orphan-cleanup limits.

## Observability

- [ ] **OPERATOR** Backend `/api/health` reports database/storage state.
- [ ] **OPERATOR** Render logs show request IDs and no secrets.
- [ ] **OPERATOR** Sentry release/environment and alert routing verified.
- [ ] **OPERATOR** Cloudflare Worker logs/analytics and health verified.
- [ ] **OPERATOR** Alerts cover unavailable service, elevated 5xx, database,
  storage, Worker, migration, and scheduled-smoke failures.

## Production Approval

- [ ] **OPERATOR** Required production environment variables exist.
- [ ] **OPERATOR** Staging validation evidence attached to release.
- [ ] **OPERATOR** Rollback owner and rollback thresholds confirmed.
- [ ] **APPROVAL** Production rollout approved by named operator.

## Post-Deploy

- [ ] **OPERATOR** Read-only production smoke passes.
- [ ] **OPERATOR** Public APIs and canonical Asset Range reads pass.
- [ ] **OPERATOR** Worker private prefixes remain blocked.
- [ ] **OPERATOR** Audit API is readable and sanitized.
- [ ] **OPERATOR** Initial monitoring window completed without rollback trigger.
- [ ] **APPROVAL** Any separately designed production write is approved.
