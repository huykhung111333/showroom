# Showroom 3D Production Summary

This repository contains a production-oriented 3D showroom split into two apps:

- `frontend/`: React + Vite + React Three Fiber
- `backend/`: Express + Prisma 7 + PostgreSQL
- `workers/asset-proxy/`: read-only Cloudflare Worker for validated R2 assets

Current deployment model:

- frontend hosted on Vercel
- backend and PostgreSQL hosted on Render
- product models and HDR assets served from selectable local or Cloudflare R2 storage
- backend records store relative asset keys, while API responses expose public asset URLs

## What the App Does

- Loads product list and runtime showroom config from the backend
- Supports multi-product switching without hardcoded product data as the primary source
- Restores showroom state from URL query params:
  - `product`
  - `color`
  - `material`
  - `environment`
- Renders interactive hotspots and guided tours
- Supports orbit, walk, and focus camera flows
- Falls back safely when API data is unavailable or malformed

## Runtime API

Public read endpoints:

- `GET /api/products`
- `GET /api/products/:id`
- `GET /api/products/:id/config`
- `GET /api/products/:id/hotspots`
- `GET /api/products/:id/tour-steps`
- `GET /api/products/:id/colors`
- `GET /api/products/:id/materials`
- `GET /api/environments`
- `GET /api/health`

Mutation endpoints are protected with:

- header: `x-admin-api-key`

Admin environment endpoints:

- `GET /api/admin/environments`
- `GET /api/admin/environments/:id`
- `POST /api/admin/environments`
- `PATCH /api/admin/environments/:id`
- `DELETE /api/admin/environments/:id`

Admin asset endpoints:

- `GET /api/admin/assets`
- `GET /api/admin/assets/:id`
- `POST /api/admin/assets`
- `PATCH /api/admin/assets/:id`
- `POST /api/admin/assets/:id/validate`
- `POST /api/admin/assets/validate-all`
- `DELETE /api/admin/assets/:id`

Admin upload endpoints:

- `GET /api/admin/uploads/capabilities`
- `POST /api/admin/uploads`
- `POST /api/admin/uploads/:assetId/complete`
- `POST /api/admin/uploads/:assetId/cancel`

Admin audit endpoint:

- `GET /api/admin/audit-events`

## Production Safeguards Already Implemented

- admin API key protection for `POST`, `PATCH`, and `DELETE`
- request timeout and cancellation on frontend API calls
- runtime validation of API response shapes before data reaches Three.js
- fallback config bundles for product and environment failures
- HDR environment error boundary fallback
- Prisma error mapping for common DB failures
- health check covering API process, PostgreSQL, and storage readiness
- graceful shutdown for backend process
- pagination and safe list limits on public list endpoints
- conservative cleanup of cloned model materials on product switch

## Key Environment Variables

### Backend

- `DATABASE_URL`
- `PORT`
- `CORS_ORIGIN`
- `ADMIN_API_KEY`
- `PUBLIC_STORAGE_BASE_URL`
- `STORAGE_PROVIDER` and backend-only `R2_*` variables when using R2
- `TRUST_PROXY`

### Frontend

- `VITE_API_BASE_URL`

Examples live in:

- [backend/.env.example](/C:/Study/showroom/backend/.env.example)
- [frontend/.env.example](/C:/Study/showroom/frontend/.env.example)

## Local Commands

Backend:

```powershell
cd C:\Study\showroom\backend
npm install
npm run prisma:generate
npm run prisma:migrate:deploy
npm run seed
npm start
```

Frontend:

```powershell
cd C:\Study\showroom\frontend
npm install
npm run build
npm run preview
```

Test commands:

```powershell
cd C:\Study\showroom
npm run release:verify
```

```powershell
cd C:\Study\showroom\backend
npm test
```

```powershell
cd C:\Study\showroom\frontend
npm run lint
npm run test:e2e
```

## Continuous Integration

GitHub Actions runs PostgreSQL migrations and seed data, backend tests, frontend
lint/build, and Playwright smoke tests on pull requests and pushes to `main`.

Workflow:

- [`.github/workflows/ci.yml`](./.github/workflows/ci.yml)

## Documentation

- Staging/deployment guide: [docs/deploy-staging.md](/C:/Study/showroom/docs/deploy-staging.md)
- Asset notes: [docs/asset-optimization.md](/C:/Study/showroom/docs/asset-optimization.md)
- Asset pipeline: [docs/asset-pipeline.md](/C:/Study/showroom/docs/asset-pipeline.md)
- Admin dashboard: [docs/ADMIN_DASHBOARD.md](./docs/ADMIN_DASHBOARD.md)
- Production next steps: [docs/production-next-steps.md](/C:/Study/showroom/docs/production-next-steps.md)

## Asset URL Strategy

- The database stores relative asset keys such as `models/product.glb` and `hdr/dawn.hdr`.
- The backend builds full public URLs from `PUBLIC_STORAGE_BASE_URL`.
- The frontend only consumes asset URLs returned by the API.
- Moving to R2/S3 later should only require:
  1. uploading the assets
  2. updating `PUBLIC_STORAGE_BASE_URL`
  3. updating stored asset keys if object paths change

## Known Limitations

- local storage remains available but is not shared across backend instances
- backend storage is not ideal for multi-instance horizontal scaling
- GLTF source assets remain cached conservatively for runtime safety
- direct upload is available only when the R2 provider is selected
- frontend production bundle is still relatively large
- the shared Admin API key stored in browser localStorage is intended only for a
  small trusted staging team
