# Project Context

Last consolidated: 2026-07-09.

This folder is the canonical project knowledge base. A new AI agent should be
able to bootstrap from `CLAUDE.md`, these seven `docs/*.md` files, and the
project-specific `skills/*.md` review guides.

## Product

Showroom is a web-based 3D product showroom. Visitors browse public products,
enter interactive Three.js experiences, change product variants, view hotspots,
follow guided tours, and share configured URLs. Trusted operators manage
products, environments, assets, and multi-product Showroom V2 spaces through an
Admin UI.

## Goals

- Present products through a rich browser-based 3D experience.
- Let non-developer operators manage content without code changes.
- Keep publication state, product configuration, and binary assets validated.
- Support local development while moving production assets to Cloudflare R2.
- Keep the AI context compact, current, and owned by a small document set.

## Users

| Role | Access | Current auth model |
| --- | --- | --- |
| Visitor | Public site, `/products`, `/products/:id`, `/products/:id/view`, `/showrooms`, `/showrooms/:id`, `/showrooms/:id/enter` | None |
| Operator | `/admin/*`, scoped by role and organization | Email/username + password login backed by httpOnly session cookies |

Operators are real `User` accounts with either a system role (`SYSTEM_ADMIN`,
`SYSTEM_EDITOR`) or a single organization membership and role (`ORG_ADMIN`,
`ORG_EDITOR`, `ORG_VIEWER`). See `docs/08_ACCOUNT_SYSTEM_SPEC.md` for the full
role/permission model. The legacy `x-admin-api-key` path is available only in
`NODE_ENV=test` for test fixtures and migration verification. Do not document
or extend it as a real staging/production auth mechanism.

## System Components

| Unit | Purpose | Stack |
| --- | --- | --- |
| `frontend/` | Public site, V1 product showroom, Showroom V2 viewer, Admin UI | React 19, Vite 8, React Three Fiber, Drei, Three.js, Zustand |
| `backend/` | JSON API, validation, lifecycle rules, auth, audit, storage orchestration | Node.js ESM, Express 4, Zod 4, Prisma 7, PostgreSQL |
| `workers/asset-proxy/` | Read-only Cloudflare Worker for public R2 asset reads | Wrangler, Worker runtime, R2 binding |
| PostgreSQL | Product/config/showroom/asset/audit data | Prisma schema and migrations |
| Cloudflare R2 | Production binary asset storage | S3-compatible API plus Worker public reads |

## Core Feature Set

Visitor-facing:

- Product catalog listing (with search) opens a lightweight 3D quick-view
  modal via `/products?preview=:id`. The Product Detail page remains available
  at `/products/:id`, separate from the full V1 3D viewer at
  `/products/:id/view`. Legacy `/showroom/:productId` redirects to
  `/products/:productId`.
- Showroom V2 compact catalog listing for high-volume browsing (with
  search/spaceType filter, client-side sort, and load-more URL state), a
  lightweight Showroom Detail page at `/showrooms/:id`, and a separate
  FPS-style viewer entry at `/showrooms/:id/enter`. Published showrooms use a
  real IMAGE asset thumbnail when configured, falling back to space-type visual
  placeholders.
- Product colors/materials, HDR environments, hotspots, guided tour,
  screenshot, fullscreen, and share URL.
- V2 product hover/selection, V1 modal overlay, per-placement overrides,
  and empty-showroom state.

Operator-facing:

- Products, environments, assets, uploads, audit log, showrooms, and room
  templates in Admin.
- Assets, environments, and audit events use dense catalog-style Admin surfaces
  with shared filtering, compact tables, icon actions, modal editing, and
  internal scroll regions for high-volume operational work.
- Visual Product Editor with draft autosave, live R3F preview, model assets,
  colors/materials, hotspots, tours, and configurable intro animations.
- Product lifecycle: `DRAFT -> PUBLISHED -> ARCHIVED`, with unpublish support.
- Showroom lifecycle: `DRAFT -> PUBLISHED <-> UNLISTED -> ARCHIVED`, with
  restore to draft.
- Complete Showroom V2 editor: full-screen shell, placements, transform tools,
  undo/redo, room and spawn settings, working copies, publish validation,
  Media tab for thumbnail and showroom gallery IMAGE assets (choose READY
  IMAGE, upload IMAGE, clear, edit gallery metadata, reorder, or capture current
  canvas view), local GLB import and promotion workflow.

## Repository Map

```text
.github/workflows/        CI and smoke workflows
backend/
  prisma/                 schema, migrations, seed
  scripts/                R2 verification, migrations, asset utilities
  src/                    Express routes, middleware, services, validation
  test/                   backend node:test suites
frontend/
  src/admin/              Admin dashboard and APIs
  src/canvas/             Shared R3F controllers and intro presets
  src/public/             Public site: routing, catalog/detail pages, search
  src/showroom-v2/        V2 editor, viewer, geometry, local import helpers
  src/viewer/             Standalone product viewer runtime
  src/stores/             Zustand stores
  tests/                  node:test and Playwright suites
workers/asset-proxy/      Cloudflare Worker source and tests
scripts/                  root release/smoke/bundle tools
docs/                     canonical project knowledge base
skills/                   project-specific review checklists for AI agents
```

## Source Of Truth Ownership

| Document | Owns |
| --- | --- |
| `01_PROJECT_CONTEXT.md` | Product purpose, users, stack, repo map, doc ownership |
| `02_ARCHITECTURE.md` | Runtime architecture, data flows, API/auth/storage contracts |
| `03_CURRENT_STATE.md` | What is done, what works, verification status, live maturity |
| `04_ROADMAP.md` | Planned work and deferred work |
| `05_DECISIONS.md` | Architectural/product decisions and rationale |
| `06_DEPLOYMENT.md` | Environments, deployment, verification, rollback, ops commands |
| `07_KNOWN_ISSUES.md` | Risks, unresolved gaps, documentation inventory, migration report |
| `08_ACCOUNT_SYSTEM_SPEC.md` | Multi-tenant account, role, session, audit, and approval workflow spec |
| `09_I18N_SPEC.md` | Frontend localization scope, source structure, translation ownership, UI risk controls, verification gates |

## Non-Goals Already Decided

- No general-purpose 3D editor.
- No arbitrary mesh/material editor in the first Showroom V2 release.
- No PostgreSQL/R2 distributed transaction.
- No automatic temporary server upload when a local GLB is merely dropped into
  the editor.
- No mobile Showroom V2 viewer controls yet.
- No broad external operator onboarding without MFA/SSO, even though the
  org-scoped account/role model itself is now implemented (see
  `docs/08_ACCOUNT_SYSTEM_SPEC.md`).
- No mobile-specific Admin layouts yet; current Admin work is optimized for
  desktop/web operators.
