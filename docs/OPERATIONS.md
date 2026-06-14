# Operational Runbook

Last audited: 2026-06-13

This runbook describes repository-supported operations. It does not authorize a
production change. Any production deploy, credential rotation, restore, asset
replacement, or rollback requires explicit operator approval.

## Architecture Overview

- Vercel serves the React/Vite frontend.
- Render runs the Express backend and managed PostgreSQL.
- The backend selects local filesystem or Cloudflare R2 storage.
- The Cloudflare Worker provides read-only public R2 access.
- PostgreSQL stores product configuration, Asset relations, and audit events.

See `docs/AI_ARCHITECTURE.md` and `docs/AUDIT_LOG.md` for detailed flows.

## Environment Boundaries

| Environment | Intended use | Mutation policy |
| --- | --- | --- |
| Local | Development and automated tests | Use only local/test databases and storage |
| Staging | Release verification by trusted operators | Mutations require planned test data and cleanup |
| Production | Customer-facing system | Explicit operator approval required before every write/deploy |

Never point local tests, Prisma migration verification, or restore scripts at
production. Never place real secrets in command history, docs, logs, or Git.

## Deployment Procedure

Use the detailed checklist in `docs/DEPLOYMENT.md`.

1. Obtain operator approval and a verified PostgreSQL backup.
2. Verify the release in local CI-equivalent commands.
3. Deploy backend-compatible migrations before relying on new fields.
4. Verify `GET /api/health` and authenticated read-only Admin endpoints.
5. Deploy frontend, then verify public routes and Admin read-only routes.
6. Deploy the Worker only when Worker code changed; verify `/healthz`, Range,
   CORS, and private-prefix blocking.

The repository has no Render blueprint and does not contain a command that
automatically deploys frontend/backend production services.

## Rollback Procedure

Application rollback is preferred:

1. Obtain operator approval and stop Admin writes/uploads.
2. Roll back frontend/backend releases using the hosting provider controls.
3. Verify health and public reads.
4. Leave additive `Asset` and `AuditEvent` tables in place.

**DESTRUCTIVE:** Database restore can lose all changes after the selected
backup. Follow `docs/runbook-backup-restore.md`; production restore requires two
operators and a final pre-restore backup. Audit events are append-only by
application convention, but are not recoverable beyond the restored backup.

## Credential Rotation

Follow `docs/runbook-credential-rotation.md` for `ADMIN_API_KEY`, R2 credentials,
and `DATABASE_URL`. Production rotation requires approval and post-rotation
health/read checks. The Admin API key must never be placed in a `VITE_*`
variable. Audit records store only actor label `admin-api-key`.

## PostgreSQL Backup And Restore

Use existing scripts:

```bash
bash backend/scripts/backup-db.sh ./backups
bash backend/scripts/verify-restore.sh --dump <DUMP> --target-url <NON_PRODUCTION_URL> --confirm-destroy-target <DB_NAME> --checksum
```

`verify-restore.sh` is destructive to its target schema and refuses known
production patterns. Production restore remains a manual, approved emergency
operation. See `docs/runbook-backup-restore.md`.

## Asset Upload, Replacement, And Rollback

1. Upload through `/admin/assets/upload` when R2 direct upload is enabled.
2. Complete validation and confirm the Asset is `READY`.
3. Replace a Product model or Environment HDR from its editor.
4. Verify the public showroom before deleting any previous Asset.
5. Use the editor's rollback button to replace the reference with the previous
   Asset. This is logged as `asset.replace`; no dedicated rollback endpoint
   exists.

**DESTRUCTIVE:** Asset delete removes an unreferenced database row and, where
supported, its storage object. Obtain production approval and verify references
and backups before deletion.

## Smoke Tests

Read-only checks, safe for approved production observation:

```text
GET /api/health
GET /api/products
GET /api/environments
GET /healthz on the Asset Worker
GET /api/admin/audit-events?limit=1 with an approved Admin key
```

Repository verification for local/staging:

```powershell
cd backend
npm test

cd ../workers/asset-proxy
npm test

cd ../../frontend
npm run lint
npm run build
npm run test:e2e:ci
```

Write smoke tests mutate state. The repository write-smoke command is
staging-only and refuses production targets. Any separately designed production
write requires its own operator-approved procedure and rollback plan.

## Incident Response

1. Declare severity and stop risky Admin writes for P1/P2 incidents.
2. Record impact, start time, release, and request IDs.
3. Check backend health, Worker health, hosting status, Sentry, and audit log.
4. Prefer application rollback over database restore.
5. Preserve audit events/logs and create a post-incident record.

Severity and escalation guidance is in `docs/runbook-monitoring-alerts.md`.

## Monitoring And Alerting

Follow `docs/runbook-monitoring-alerts.md`. Monitor backend health, database and
storage checks, Worker health, frontend availability, elevated 5xx rates, and
failed audit events. The current code logs a generic
`Audit event could not be recorded` message when audit persistence fails.

## Known Risks And Limits

- **No rate limiting** on any API endpoint — admin endpoints are exposed to
  brute-force. Add `express-rate-limit` before production.
- **Admin auth GET gap:** `requireAdminApiKey` in `auth.js` only protects
  POST/PATCH/DELETE. All read routes under `/api/admin/*` must use
  `requireAdminApiKeyForAllMethods` — verify each route applies the correct guard.
- Shared Admin key does not identify individual operators.
- Audit writes are non-transactional and PostgreSQL-local, not tamper-evident.
- No audit retention or external archival policy exists.
- Local storage is not suitable for multi-instance production.
- Production ownership, backup retention, domains, and alert destinations
  remain operator-managed outside the repository.
- Large GLB/HDR assets affect load time and bandwidth — 132 MB initial load
  at current sizes (`dawn.hdr` 97 MB, `product.glb` 35 MB).
- A destination R2 promotion is not conditional.
