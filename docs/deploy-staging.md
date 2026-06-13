# Staging Deployment

This project is split into two deployable apps:

- `backend/`: Express + Prisma + PostgreSQL + selectable local/R2 storage
- `frontend/`: React + Vite + React Three Fiber

The frontend talks to the backend through `VITE_API_BASE_URL`. The backend serves product model and HDR files from local disk through `/storage`.
The database stores relative asset keys, and the API converts them to full public URLs with `PUBLIC_STORAGE_BASE_URL`.

## Recommended Environment Variables

### Backend

Required:

- `DATABASE_URL`
- `ADMIN_API_KEY`
- `CORS_ORIGIN`

Recommended for staging:

- `PORT=4000`
- `PUBLIC_STORAGE_BASE_URL=https://api-staging.example.com/storage`
- `TRUST_PROXY=1`
- `SENTRY_DSN=<backend Sentry DSN>` (optional)
- `SENTRY_ENVIRONMENT=staging`
- `SENTRY_RELEASE=<release identifier>`
- `STORAGE_PROVIDER=local` or `r2`
- the `R2_*` and `ASSET_MAX_*_BYTES` values documented in `.env.example`

Notes:

- `CORS_ORIGIN` should be a single exact staging frontend origin, for example `https://showroom-staging.example.com`.
- `PUBLIC_STORAGE_BASE_URL` should point to the backend public storage root when the backend is behind HTTPS or a reverse proxy. This avoids mixed-content storage URLs and keeps asset URLs decoupled from the local filesystem layout.
- `/api/health` returns `200` only when:
  - the API process is up
  - PostgreSQL responds
  - `backend/storage` exists and is readable
- Backend errors include an `x-request-id` response header and `requestId` in
  JSON error responses.
- Sentry is disabled safely when `SENTRY_DSN` is empty.
- Admin API keys, authorization headers, cookies, passwords, tokens, and
  similarly named sensitive fields are filtered before Sentry events are sent.
- `STORAGE_PROVIDER=r2` fails startup when required R2 configuration, TTL, or
  size limits are missing or invalid.

### Cloudflare R2 Setup

1. Create a private bucket and enable the custom/public domain used by
   `R2_PUBLIC_BASE_URL`.
2. Create a scoped API token limited to object read/write/delete for that bucket.
3. Configure bucket CORS for the exact Admin frontend origin, methods `PUT` and
   `HEAD`, request headers `Content-Type` and `If-None-Match`, and expose `ETag`
   only if the Admin client later needs it. Do not use wildcard Admin origins.
4. Configure the public custom domain or Worker to deny the `uploads/` prefix.
   Only validated objects promoted to final keys may be publicly readable.
5. Add a lifecycle rule that expires stale objects under `uploads/`.
6. Keep all `R2_*` variables backend-only. Never prefix them with `VITE_`.

### Frontend

Required:

- `VITE_API_BASE_URL=https://api-staging.example.com`

Optional monitoring:

- `VITE_SENTRY_DSN=<frontend Sentry DSN>`
- `VITE_SENTRY_ENVIRONMENT=staging`
- `VITE_SENTRY_RELEASE=<release identifier>`

Notes:

- `VITE_API_BASE_URL` must point to the backend public origin, not a browser-local host from another machine.
- Frontend Sentry records API, GLB, and HDR load failures while existing
  fallback UI remains active.
- Frontend monitoring is disabled safely when `VITE_SENTRY_DSN` is empty.

## Install

Backend:

```powershell
cd C:\Study\showroom\backend
npm install
```

Frontend:

```powershell
cd C:\Study\showroom\frontend
npm install
```

## Prepare Environment Files

Backend:

```powershell
cd C:\Study\showroom\backend
Copy-Item .env.example .env
```

Frontend:

```powershell
cd C:\Study\showroom\frontend
Copy-Item .env.example .env
```

Then update the values for your staging domains, database, and admin key.

## Prisma Generate

```powershell
cd C:\Study\showroom\backend
npm run prisma:generate
```

## Database Migration Deploy

```powershell
cd C:\Study\showroom\backend
npm run prisma:migrate:deploy
```

The `20260612090000_add_default_environment` migration is production-safe:

- adds `Environment.isDefault` with a non-null `false` default
- selects existing `dawn` as default when present, otherwise the oldest environment
- adds a partial unique index so at most one environment is default
- does not delete or rewrite existing environment asset keys

The `20260613090000_add_asset_pipeline_foundation` migration:

- creates Asset records from existing Product and Environment keys
- backfills nullable asset relations
- leaves legacy key columns unchanged for rollback compatibility
- marks backfilled assets PENDING until explicit inspection

The `20260613160000_add_audit_events` migration creates an additive AuditEvent
table and indexes. Application rollback leaves this table in place.

See [asset-pipeline.md](./asset-pipeline.md) for rollout and rollback order.

## Seed Staging Data

Use this only when you intentionally want the staging seed dataset.

```powershell
cd C:\Study\showroom\backend
npm run seed
```

## Build

Frontend:

```powershell
cd C:\Study\showroom\frontend
npm run build:staging
```

Backend:

- No transpilation build step is required right now.
- The backend runs directly from `src/server.js`.

## Start

Backend:

```powershell
cd C:\Study\showroom\backend
npm run start:staging
```

Frontend preview for a simple staging-like local check:

```powershell
cd C:\Study\showroom\frontend
npm run preview:staging
```

If you deploy the frontend with another static server, publish the built `frontend/dist` directory and keep `VITE_API_BASE_URL` pointed at the backend staging origin during the build.

## Recommended Deployment Order

1. Provision PostgreSQL.
2. Copy backend and frontend env files from their examples.
3. Run backend install.
4. Run `npm run prisma:generate`.
5. Run `npm run prisma:migrate:deploy`.
6. Optionally run `npm run seed`.
7. Start backend and verify `GET /api/health`.
8. Verify authenticated `GET /api/admin/environments` returns one default.
9. Run bounded asset validation and verify required assets are READY.
10. Build frontend with the staging API base URL.
11. Serve `frontend/dist`.
12. Open the staged frontend and verify API, storage, model loading, and environments.

For R2 rollout, deploy backend provider support before enabling Admin uploads,
validate one pilot Asset to READY, then deploy the public frontend. Rollback by
disabling Admin uploads, restoring `STORAGE_PROVIDER=local` and the previous
public base URL, then rolling back application code. Leave Asset records and R2
objects intact for investigation.

## Manual Staging Checklist

Automated read/write commands and blockers are documented in
`docs/STAGING_VALIDATION.md`.

- `GET /api/health` returns `200`
- `GET /api/products` returns seeded or expected staging products
- `GET /api/products/chair/config` returns model/config URLs using the public backend origin
- `GET /api/environments` returns HDR URLs using the public backend origin
- exactly one environment is marked `isDefault`
- the default environment cannot be deleted through the admin API
- Browser can load:
  - product GLB from `/storage/models/...`
  - HDR files from `/storage/hdr/...`
- Frontend loads without CORS errors
- Product switching still works
- Share URL still preserves `product`, `color`, `material`, and `environment`
- Mutation routes reject missing or wrong `x-admin-api-key`
- Admin reads reject missing or wrong `x-admin-api-key`
- Existing products remain `PUBLISHED` after the lifecycle migration
- New products start as `DRAFT` and appear publicly only after publish validation succeeds
- Error responses include matching `x-request-id` and JSON `requestId` values
- Triggered API/GLB/HDR failures appear in Sentry when DSNs are configured
- Admin API keys and other sensitive fields are absent from logs and Sentry events
- Presigned URLs are absent from logs, Sentry, database records, and localStorage
- R2 CORS accepts signed `Content-Type` and `If-None-Match` headers
- authenticated `GET /api/admin/audit-events?limit=1` returns sanitized items

## Pilot `binh-hoa` Checklist

1. Review dry-run and upload the model manually through Admin.
2. Confirm Asset status is READY.
3. Create a DRAFT Product in Admin.
4. Select the MODEL Asset.
5. Add metadata/config.
6. Preview the showroom.
7. Check desktop and mobile.
8. Publish manually.

Missing pilot decisions: display name, description, thumbnail,
colors/material behavior, hotspots, tour steps, and whether the model is a
product or decoration asset.

## Known Limitations of Local Storage

- `backend/storage` is tied to the local filesystem of the backend host.
- It is not shared automatically across multiple backend instances.
- Replacing the server or clearing the disk can remove staging assets.
- There is no object storage durability, versioning, or CDN layer yet.
- Backups for staged assets must be handled outside the app.
- Moving to object storage later should mainly involve uploading the same asset keys and pointing `PUBLIC_STORAGE_BASE_URL` at the new public bucket/CDN origin.
