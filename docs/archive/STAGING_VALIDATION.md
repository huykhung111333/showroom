# Staging Validation

Last audited: 2026-06-13

No staging URL or staging Admin credential is stored in the repository. Supply
them through environment variables outside Git. Backend and Worker values must
be origins without embedded credentials, paths, query strings, or fragments.

## Read-Only Validation

```powershell
$env:BACKEND_URL="<STAGING_BACKEND_ORIGIN>"
$env:WORKER_URL="<STAGING_WORKER_ORIGIN>"
$env:ADMIN_API_KEY="<REDACTED>"
node scripts/smoke-read.js
```

Checks health, public Products/Environments, authenticated READY Assets and
AuditEvents, canonical Asset Range reads, Worker health, and private-prefix
blocking. This command does not write data.

## Staging Write Lifecycle

Requires explicit staging confirmation and refuses known production targets:

```powershell
$env:TARGET_ENVIRONMENT="staging"
$env:BACKEND_URL="<STAGING_BACKEND_ORIGIN>"
$env:WORKER_URL="<STAGING_WORKER_ORIGIN>"
$env:ADMIN_API_KEY="<REDACTED>"
# Optional; must start with staging-smoke-
$env:STAGING_TEST_PRODUCT_ID="staging-smoke-product"
node scripts/smoke-write.js --allow-staging-write
```

The script writes only under `public/tests/staging-smoke/`, uploads and
completes a minimal GLB, verifies READY state and optional Worker read, optionally
replaces/rolls back a dedicated staging test Product, deletes the Asset, verifies
the record/object is gone, and verifies upload/create/complete/delete audit
events. Cleanup is best-effort and reports manual cleanup requirements.

Do not run this command against production.

## Blockers

- Staging backend/Worker URLs: not present in repository.
- Staging Admin API key: not present in repository.
- Dedicated `staging-smoke-*` Product for replacement/rollback: optional and
  not present in repository.
