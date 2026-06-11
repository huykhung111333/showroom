# Staging Deployment

This project is split into two deployable apps:

- `backend/`: Express + Prisma + PostgreSQL + local file storage in `backend/storage`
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
8. Build frontend with the staging API base URL.
9. Serve `frontend/dist`.
10. Open the staged frontend and verify API, storage, model loading, and environments.

## Manual Staging Checklist

- `GET /api/health` returns `200`
- `GET /api/products` returns seeded or expected staging products
- `GET /api/products/chair/config` returns model/config URLs using the public backend origin
- `GET /api/environments` returns HDR URLs using the public backend origin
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

## Known Limitations of Local Storage

- `backend/storage` is tied to the local filesystem of the backend host.
- It is not shared automatically across multiple backend instances.
- Replacing the server or clearing the disk can remove staging assets.
- There is no object storage durability, versioning, or CDN layer yet.
- Backups for staged assets must be handled outside the app.
- Moving to object storage later should mainly involve uploading the same asset keys and pointing `PUBLIC_STORAGE_BASE_URL` at the new public bucket/CDN origin.
