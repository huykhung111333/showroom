# AI Project Context

Last updated: 2026-06-14

This document owns: business goals, product goals, user roles, features, tech
stack, repository map, constraints, and roadmap.

For current status and priorities → see [AI_TODO.md](./AI_TODO.md).
For architecture details → see [AI_ARCHITECTURE.md](./AI_ARCHITECTURE.md).

---

## Project Vision

Showroom is a web-based 3D product showroom. Visitors browse published products,
open an interactive Three.js experience, change variants and environments, view
hotspots, follow guided tours, capture screenshots, and share configured URLs.
Trusted operators manage products, environments, assets, and composed Showroom
V2 experiences through an Admin UI.

## Business Goals

- Present products through an interactive web experience.
- Let non-developer operators manage showroom content without code changes.
- Keep product content, publication state, and storage assets validated.
- Support a staged migration from local filesystem assets to Cloudflare R2.

## MVP Goals

- Public landing/product pages and `/showroom/:productId`.
- Multi-product 3D rendering with API-backed configuration.
- Product color/material variants, hotspots, tours, and HDR environments.
- Admin CRUD for products, environments, and assets.
- Showroom V2 authoring with placements, room/spawn settings, working copies,
  publish validation, overrides, and thumbnail Asset references.
- Product publish lifecycle and validated asset requirements.
- Deployable frontend, backend, PostgreSQL database, and R2 read proxy.

## User Roles

| Role | Access | Notes |
| --- | --- | --- |
| Visitor | Public website and showroom | No authentication |
| Operator | Admin dashboard | Shared API key; trusted staging team only |

## Features

**Visitor-facing:**
- Product listing and detail pages.
- 3D showroom with orbit (Product View) and WASD walk modes.
- Product color and material variants.
- HDR environment switching (Dawn/Dusk).
- Hotspots with product information overlay.
- Guided tour with scripted camera steps.
- Screenshot PNG download.
- Share URL (preserves color, material, environment).
- Fullscreen mode.
- Loading overlay, error fallback, and responsive UI.
- Public Showroom V2 listing/viewer with composed placements and resolved
  thumbnail URLs.

**Operator-facing (Admin):**
- Product CRUD: base metadata, colors, materials, hotspots, tour steps.
- Product lifecycle: draft → publish → unpublish → archive.
- Environment CRUD with default selection.
- Asset records: create, edit, validate, delete (unreferenced only).
- R2 direct uploads with progress, cancel, and retry.
- Audit log viewer (read-only Admin mutation history).
- Showroom V2 Editor: complete snapshots, undo/redo, per-placement overrides,
  working-copy Save/Discard/Publish, validation summary, and thumbnail
  capture/upload.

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
| Frontend hosting | Vercel SPA rewrite |

Package manager: npm with separate lockfiles per application.

## Repository Map

```text
.github/workflows/ci.yml       CI verification
backend/
  prisma/                      schema, migrations, seed
  scripts/                     pilot R2 asset import, smoke tests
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

No Dockerfile, Docker Compose, or Render blueprint exists in the repository.

## Constraints

- Do not store secrets in Git. Use `<REDACTED>` placeholders.
- Public Product and Environment responses must expose resolved asset URLs.
- Database records store relative asset keys; storage providers resolve URLs.
- Showroom configuration and working copies remain in PostgreSQL. R2 stores
  binary assets only; a normal showroom Save never writes R2.
- Published Products require a complete config and a READY MODEL Asset.
- The default Environment requires a READY HDR Asset.
- Local storage is single-instance and non-durable unless the host provides a
  persistent disk.
- Legacy `modelUrl` and `hdrUrl` columns remain during the Asset rollout for
  backward compatibility and rollback safety.
- Admin auth is a shared API key — not suitable for broad production use.

## Future Roadmap

- Add rate limiting (`express-rate-limit`) to all API endpoints before production —
  currently no rate limiting exists on any route.
- Replace shared Admin API key with sessions, roles, audit trail, and rate limits.
- Remove legacy asset-key columns only after production confirms full Asset
  relation coverage and rollback is no longer required.
- Add visual hotspot/camera placement and drag-and-drop ordering.
- Add per-mesh/material variant mapping and richer room collision.
- Add asset optimization/versioning workflow and production restore drills.
- Add visual regression and full WebGL showroom CI coverage.
- Verify the R2 asset path end to end in production and add conservative READY
  thumbnail orphan reporting/cleanup.
- Add localization / i18n support (no implementation exists).
- Add visitor favorites (no schema model or UI exists).

## Required User Input

The following decisions are **unknown** and block production readiness:

- Production/staging frontend, API, and asset domains.
- Render service/database configuration and persistent disk policy.
- Cloudflare account, R2 CORS/lifecycle/custom-domain state.
- Vercel project and environment configuration.
- PostgreSQL backup retention and restore owner.
- Expected traffic, performance SLOs, and supported browser/device matrix.
- Production identity provider and Admin roles.
- Source asset backup and version retention location.
