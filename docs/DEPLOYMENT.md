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

## Current Hosting Evidence

- Frontend has a Vercel SPA rewrite in `frontend/vercel.json`.
- Worker has Cloudflare config in `workers/asset-proxy/wrangler.jsonc`.
- Repository docs describe backend/PostgreSQL on Render.
- No Render blueprint, Dockerfile, or Docker Compose config exists.
- Actual Vercel/Render/Cloudflare project settings:
  **Unknown - requires user input**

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

## External Setup Checklist

- [ ] Confirm Vercel project, production branch, and environment values.
- [ ] Confirm Render service/database plan, persistent disk, and health check.
- [ ] Confirm PostgreSQL backups and perform a restore drill.
- [ ] Confirm R2 CORS, lifecycle rule for `uploads/`, scoped token, and domain.
- [ ] Require the GitHub Actions `verify` job before merge.
- [ ] Configure Sentry/alerts and release ownership.
- [ ] Record exact staging and production URLs without committing secrets.
