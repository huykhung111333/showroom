# Deployment

Last audited: 2026-06-13

Never commit actual secrets. Values below use placeholders.

## Deployable Units

| Unit | Build | Run/Deploy | Health |
| --- | --- | --- | --- |
| Backend | No compile step; `npm ci`, `npm run prisma:generate` | `npm start` | `GET /api/health` |
| Frontend | `npm ci && npm run build` | Publish `frontend/dist` | Load `/` and smoke routes |
| Asset Worker | `npm ci` | `npm run deploy` | `GET /healthz` |
| PostgreSQL | `npm run prisma:migrate:deploy` | Managed externally | Included in backend health |

## Current Hosting

| Service | URL |
| --- | --- |
| Frontend (Vercel) | https://showroom-rho-inky.vercel.app/ |
| Backend (Render) | https://showroom-api-gzdy.onrender.com |
| Asset Worker (Cloudflare) | `showroom-production-assets.huykhug98.workers.dev` (deploy from `workers/asset-proxy/`) |
| Vercel project ID | `prj_jh97ouMhcrhLA5YxgfRMLYj5lggl` — branch: `main` |
| R2 bucket | `showroom-production-assets` |

Backend start command on Render: `npm run start:staging`
(`start:staging` = `prisma migrate deploy && prisma generate && node src/server.js`)

## Environment Variables

Backend:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection, `<REDACTED>` |
| `PORT` | API listen port |
| `ADMIN_API_KEY` | Shared Admin secret, `<REDACTED>` |
| `CORS_ORIGIN` | Exact frontend origin |
| `PUBLIC_STORAGE_BASE_URL` | Public local-storage base URL |
| `STORAGE_PROVIDER` | `local` or `r2` |
| `R2_ACCOUNT_ID`, `R2_BUCKET_NAME` | R2 location |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 credentials, `<REDACTED>` |
| `R2_PUBLIC_BASE_URL` | Public Worker/custom-domain origin |
| `R2_PRESIGNED_UPLOAD_TTL_SECONDS` | Presigned upload lifetime |
| `ASSET_MAX_*_BYTES` | Per-kind upload size limits |
| `TRUST_PROXY` | Reverse proxy handling |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` | Optional monitoring |
| `PILOT_ADMIN_API_BASE_URL` | Explicit pilot import target |
| `PREVIEW_TOKEN_TTL_DAYS` | Draft preview link TTL in days (default: 7) |

Frontend:

- `VITE_API_BASE_URL`
- `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_RELEASE`

Only `VITE_*` values are browser-visible. Never expose R2 credentials or the
Admin key through a `VITE_*` variable.

## Environment Audit

The untracked local `backend/.env` currently defines only `DATABASE_URL`,
`PORT`, and `ADMIN_API_KEY`. The untracked local `frontend/.env` defines only
`VITE_API_BASE_URL`. Therefore local execution relies on code defaults for
items such as local storage, localhost CORS, disabled monitoring, and provider
limits. This is acceptable for local development but is not evidence of a
complete staging or production environment.

The actual deployment environment values and secret-management mechanism are
**Unknown - requires user input**.

## Local Verification Commands

Preferred full release gate:

```powershell
cd C:\Study\showroom
npm run release:verify
```

The gate refuses non-local `DATABASE_URL` values, creates and removes temporary
local databases for clean/baseline migration verification, and does not deploy
or call external environments.

```powershell
cd backend
npm ci
npm run prisma:generate
npx prisma validate
npm test

cd ../frontend
npm ci
npm run lint
npm run build
npm run test:e2e:ci

cd ../workers/asset-proxy
npm ci
npm test
```

## Deployment Flow

1. Back up PostgreSQL and confirm restore ownership.
2. Deploy backend code compatible with current and new migrations.
3. Run `prisma generate` and `prisma migrate deploy`.
4. Start backend and verify `/api/health`.
5. Verify protected Admin reads and required READY assets.
6. Build frontend with the target API origin and publish `dist`.
7. Verify public pages, Admin smoke flows, GLB/HDR loading, and request IDs.
8. For R2, verify Worker health, blocked `uploads/`, Range requests, CORS, and
   one pilot asset before switching public URLs.

## Rollback Flow

1. Stop Admin uploads/content changes.
2. Roll back frontend and backend application releases.
3. Restore `STORAGE_PROVIDER=local` and prior public base URL if R2 caused the
   incident.
4. Leave Asset table/relations and R2 objects intact for investigation.
5. Roll back database only from a verified backup and only when application
   compatibility cannot be restored.

Do not drop the Asset table during the current backward-compatible rollout.

## Deployment Risks

- Local storage is not shared or durable across backend instances.
- No repository-owned Render blueprint or backend container.
- Actual production backups, alerts, domains, and branch protection are
  **Unknown - requires user input**.
- Large assets significantly affect cold load and bandwidth.
- R2 final-key promotion is not conditional; bucket write access must remain
  tightly scoped.

## Switching Backend to R2

After running migrations on Render (automatic via `start:staging`), set these env vars in the
Render service dashboard before redeploying:

| Variable | Value |
| --- | --- |
| `STORAGE_PROVIDER` | `r2` |
| `R2_ACCOUNT_ID` | `<your Cloudflare account ID>` |
| `R2_BUCKET_NAME` | `showroom-production-assets` |
| `R2_ACCESS_KEY_ID` | `<REDACTED>` |
| `R2_SECRET_ACCESS_KEY` | `<REDACTED>` |
| `R2_PUBLIC_BASE_URL` | `https://showroom-production-assets.huykhug98.workers.dev` |

Deploy the Worker first (see below), then update `R2_PUBLIC_BASE_URL` if you use a custom domain.

### Deploying the Asset Worker

```powershell
cd workers/asset-proxy
npm ci
npx wrangler login          # one-time auth
npm run deploy              # deploys to showroom-production-assets.huykhug98.workers.dev
```

Health check: `GET https://showroom-production-assets.huykhug98.workers.dev/healthz`

### Importing R2 Products

Once the backend is running in R2 mode, register all 7 GLB files already in the bucket:

```powershell
cd backend
ADMIN_API_KEY=<key> BACKEND_URL=https://showroom-api-gzdy.onrender.com node scripts/importR2Products.js
```

Dry run first: add `--dry-run` to preview without writing.

After import, verify public accessibility:

```powershell
ADMIN_API_KEY=<key> node scripts/verifyR2Assets.js
```

Both scripts require `ADMIN_API_KEY`. Set `BACKEND_URL` to override the Render default.

### Required HDR Files

The showroom needs at least one default Environment with a READY HDR asset. Upload HDR files
to the R2 bucket, then create Environment records via the Admin dashboard (`/admin/environments/new`).
Recommended keys: `environments/dawn.hdr`, `environments/dusk.hdr`.

## External Setup Checklist

- [ ] Confirm Vercel project, production branch, and environment values.
- [ ] Confirm Render service/database plan, persistent disk, and health check.
- [ ] Confirm PostgreSQL backups and perform a restore drill.
- [ ] Confirm R2 CORS, lifecycle rule for `uploads/`, scoped token, and domain.
- [ ] Require the GitHub Actions `verify` job before merge.
- [ ] Configure Sentry/alerts and release ownership.
- [ ] Record exact staging and production URLs without committing secrets.
