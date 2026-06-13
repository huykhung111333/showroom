# R3 Production Rollout And Rollback

Last audited: 2026-06-13

This is an operator plan only. Repository automation must not deploy or mutate
production. Every production deploy, write smoke, credential change, restore,
or destructive operation requires explicit approval.

## Pre-Deploy

1. Record release commit/tag, operator, rollback owner, and change window.
2. Confirm `npm run release:verify` passed on the release commit.
3. Review all migrations. R3 migrations are additive/backward-compatible:
   Asset relations retain legacy key columns and AuditEvent is a new table.
4. Confirm a recent backup and successful disposable-database restore drill.
5. Confirm staging read smoke and approved staging write lifecycle passed.
6. Confirm production env vars exist in provider dashboards without displaying
   their values.
7. Confirm Render, Sentry, Cloudflare, and frontend alert recipients.

Rollback triggers before deploy: failed backup/restore evidence, migration
review concern, failing release gate, unavailable rollback owner, or staging
failure.

## Deploy Order

1. **APPROVAL:** start the production change window and pause Admin writes.
2. Deploy backend code. Backend startup runs `prisma migrate deploy`, then
   Prisma generate, then starts the API.
3. Observe migration/startup logs. Stop if any migration fails.
4. Verify `/api/health`, public Products/Environments, and authenticated
   read-only Audit/Asset endpoints.
5. Deploy Worker only when Worker code changed. Verify health, Range reads,
   private-prefix blocking, and write-method blocking.
6. Build/deploy frontend with the approved production API origin.
7. Run read-only production smoke and observe for at least 30 minutes.

Continue only while health stays green, error rate is normal, public Assets are
readable, and no migration/startup errors appear.

## Post-Deploy

- Run `scripts/smoke-read.js` only. The repository write-smoke command refuses
  production; any separately designed production write requires separate approval.
- Verify canonical GLB/HDR Range reads and Worker security.
- Verify Admin audit API authentication and sanitized output.
- Review Render request IDs/errors, Sentry issues, Worker analytics, and
  scheduled health checks.
- Re-enable Admin writes only after the initial observation window.

## Rollback Triggers

- backend health remains non-200 for two consecutive checks
- migration or backend startup failure
- elevated 5xx or new critical Sentry issue
- public Products/Environments unavailable
- canonical Assets unreadable or Worker private-prefix exposure
- audit output contains sensitive data

## Rollback By Component

Frontend rollback: restore the previous Vercel release. No database rollback.

Worker rollback: restore the previous Worker version, then verify Range and
private-prefix behavior. No database rollback.

Backend rollback: pause Admin writes and restore the previous backend release.
The additive Asset/AuditEvent schema remains in place and older code ignores it.

Database rollback: **DESTRUCTIVE, EMERGENCY ONLY.** R3 migrations have no
automated down migration. Do not drop Asset/AuditEvent or restore production
without a verified backup, explicit approval, stopped writes, and two
operators. Prefer application rollback because database restore loses changes
after the backup.
