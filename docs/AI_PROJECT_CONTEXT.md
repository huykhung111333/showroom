# AI Project Context

Last audited: 2026-06-13

## Project Vision

Showroom is a web-based 3D product showroom. Visitors browse published products,
open an interactive Three.js experience, change variants and environments, view
hotspots, follow guided tours, capture screenshots, and share configured URLs.
Trusted operators manage products, environments, and assets through an Admin UI.

## Business Goals

- Present products through an interactive web experience.
- Let non-developer operators manage showroom content.
- Keep product content, publication state, and storage assets validated.
- Support a staged move from local filesystem assets to Cloudflare R2.

## MVP Goals

- Public landing/product pages and `/showroom/:productId`.
- Multi-product 3D rendering with API-backed configuration.
- Product color/material variants, hotspots, tours, and HDR environments.
- Admin CRUD for products, environments, and assets.
- Product publish lifecycle and validated asset requirements.
- Deployable frontend, backend, PostgreSQL database, and R2 read proxy.

## Current Status

The repository contains three deployable applications:

- `frontend/`: React/Vite public website, 3D showroom, and Admin dashboard.
- `backend/`: Express API, Prisma/PostgreSQL persistence, storage abstraction.
- `workers/asset-proxy/`: read-only Cloudflare Worker for validated R2 objects.

Verified on 2026-06-13:

- Backend tests: 44 passed.
- Worker tests: 5 passed.
- Frontend lint: passed.
- Frontend production build: passed with a large-chunk warning.
- Playwright public/Admin smoke tests: 13 passed.
- Prisma schema validation: passed.

The code is MVP-capable for a trusted staging team. It is not ready for broad
production Admin access because authentication is a shared API key stored in
browser localStorage.

## Technology Stack

| Area | Technology |
| --- | --- |
| Frontend | React 19, Vite 8, React Three Fiber, Drei, Three.js, Zustand |
| Backend | Node.js ESM, Express 4, Zod 4 |
| Database | PostgreSQL, Prisma 7, `@prisma/adapter-pg` |
| Storage | Local filesystem or Cloudflare R2 via AWS S3 SDK |
| Edge delivery | Cloudflare Worker with R2 binding |
| Monitoring | Optional Sentry frontend/backend |
| Testing | Node test runner, Playwright, ESLint |
| CI | GitHub Actions with PostgreSQL 17 |
| Frontend hosting config | Vercel SPA rewrite |

Package manager: npm with separate lockfiles in each application.

## Repository Map

```text
.github/workflows/ci.yml       CI verification
backend/
  prisma/                      schema, migrations, seed
  scripts/                     pilot R2 asset import
  src/                         API, middleware, services, validation
  storage/                     local runtime assets
  test/                        backend integration/unit tests
frontend/
  public/                      fallback/static runtime assets
  src/admin/                   Admin dashboard
  src/api/                     public API client and response validation
  src/app/, components/, ui/   3D experience and controls
  tests/                       Playwright tests
workers/asset-proxy/           public R2 read proxy
docs/                          project and AI continuity documentation
```

No Dockerfile, Docker Compose file, or Render blueprint was found.

## Constraints

- Do not store secrets in Git. Use placeholders such as `<REDACTED>`.
- Public Product and Environment responses must expose resolved asset URLs.
- Database records store relative asset keys; storage providers resolve URLs.
- Published Products require complete config and a READY MODEL Asset.
- The default Environment requires a READY HDR Asset.
- Local storage is single-instance and non-durable unless the host provides a
  persistent disk.
- Existing legacy `modelUrl` and `hdrUrl` columns remain for rollback
  compatibility during the Asset relation rollout.

## Priorities

1. Optimize and deduplicate very large GLB/HDR runtime assets.
2. Choose production Admin authentication and authorization.
3. Confirm production providers, domains, backups, monitoring, and rollback.
4. Keep CI green and add visual/full-showroom regression coverage.
5. Complete the R2 operational setup and validate a production pilot asset.

## Future Roadmap

- Replace shared Admin API key with sessions, roles, and audit logs.
- Remove legacy asset-key columns only after production proves relations are
  complete and rollback is no longer required.
- Add visual hotspot/camera placement and drag-and-drop ordering.
- Add per-mesh/material variant mapping and richer room collision.
- Add asset optimization/versioning workflow and production restore drills.

## Required User Input

- Production/staging frontend, API, and asset domains:
  **Unknown - requires user input**
- Render service/database configuration and persistent disk policy:
  **Unknown - requires user input**
- Cloudflare account, R2 CORS/lifecycle/custom-domain state:
  **Unknown - requires user input**
- Vercel project/environment configuration:
  **Unknown - requires user input**
- PostgreSQL backup retention and restore owner:
  **Unknown - requires user input**
- Expected traffic, performance SLOs, and supported browser/device matrix:
  **Unknown - requires user input**
- Production identity provider and Admin roles:
  **Unknown - requires user input**

