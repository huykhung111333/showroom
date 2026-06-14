# Project Current State Report — Showroom 3D Product Showroom

**Report date:** 2026-06-13  
**Auditor:** Senior Software Architect / Technical Auditor  
**Basis:** Direct source code inspection, documentation cross-reference, schema analysis,
CI configuration review. No speculation — every conclusion cites a file path.

> Historical audit snapshot: this report predates the Showroom V2 Phase 1-5
> implementation work completed on 2026-06-14. In particular, its Showroom V2
> and thumbnail-gap statements are no longer authoritative. Use
> `SHOWROOM_V2_IMPLEMENTATION_STATUS.md`, `AI_TODO.md`, `API_REFERENCE.md`, and
> `ASSETS.md` for current behavior and remaining gaps.

---

## Project Overview

**What it is:** A web-based 3D product showroom that lets visitors browse published
products, open interactive Three.js experiences, change color/material variants, switch
HDR environments, view hotspots, follow guided tours, capture screenshots, and share
configured URLs. Trusted operators manage all content through an admin dashboard.

**Main business goal:** Present products through an immersive, self-service web
experience and enable non-developer operators to manage showroom content without code
changes. Support a staged migration from local filesystem assets to Cloudflare R2.  
*Evidence: `docs/AI_PROJECT_CONTEXT.md:20-27`*

**Intended users:**

| Role | Access |
|------|--------|
| Visitor | Public website + 3D showroom (no auth) |
| Operator | Admin dashboard (shared API key; trusted staging team only) |

**Current maturity level:** Working MVP. All core visitor features are implemented and
CI-verified. Production readiness is blocked by unresolved operational decisions (domains,
auth, backups, asset optimization) and a known-inadequate admin auth model.

---

## Architecture

### Component Responsibilities

**Frontend** (`frontend/`) — React 19 + Vite 8 SPA, hosted on Vercel  
**Backend** (`backend/`) — Node.js ESM, Express 4, Prisma 7, hosted on Render  
**Asset Proxy** (`workers/asset-proxy/`) — Cloudflare Worker, R2 read-only proxy  
**Database** — PostgreSQL 17 (Render managed)  
**Storage** — Local filesystem (dev) or Cloudflare R2 (production intent)

### Mermaid Architecture Diagram

```mermaid
flowchart TB
  subgraph Clients
    Visitor(["Visitor\nBrowser"])
    Operator(["Operator\nBrowser"])
  end

  subgraph Vercel["Vercel (SPA)"]
    FE["Frontend\nReact 19 / Vite 8 / R3F / Zustand"]
  end

  subgraph Render["Render.com"]
    BE["Backend\nNode.js ESM / Express 4 / Prisma 7"]
    LocalStorage[("backend/storage/\nLocal files\n(dev/staging)")]
  end

  subgraph Cloudflare["Cloudflare"]
    Worker["Asset Proxy Worker\n(read-only R2 proxy)"]
    R2[("R2 Bucket\nshowroom-production-assets")]
  end

  subgraph RenderDB["Render Managed"]
    PG[("PostgreSQL 17")]
  end

  subgraph Monitoring["Optional"]
    Sentry["Sentry\n(frontend + backend)"]
  end

  Visitor --> FE
  Operator --> FE
  FE -->|"Public API: GET /api/products\nGET /api/environments"| BE
  FE -->|"Admin API: x-admin-api-key\nPOST/PATCH/DELETE /api/admin/*"| BE
  BE --> PG
  BE -->|local provider| LocalStorage
  BE -->|R2 provider: HEAD/Range/presign/copy/delete| R2
  FE -->|"GET /storage/* (local mode)"| BE
  FE -->|"GET GLB/HDR (R2 mode)"| Worker
  Worker --> R2
  FE -.->|optional| Sentry
  BE -.->|optional| Sentry

  subgraph CI["GitHub Actions"]
    CICD["ubuntu-latest\nNode 24 + PostgreSQL 17\nnpm test + Playwright smoke"]
  end
```

### Deployment URLs

| Service | URL |
|---------|-----|
| Frontend | `https://showroom-rho-inky.vercel.app/` |
| Backend | `https://showroom-api-gzdy.onrender.com` |
| Asset Worker | `showroom-production-assets.huykhug98.workers.dev` |
| R2 Bucket | `showroom-production-assets` |

*Source: `docs/DEPLOYMENT.md:22-25`*

---

## Current Functional Status

| Feature | Status | Evidence |
|---------|--------|----------|
| Product catalog (public listing) | **Working** | `frontend/src/public/PublicWebsite.jsx`, `backend/src/routes/productRoutes.js` |
| Product details page | **Working** | `GET /api/products/:id` in `productRoutes.js` |
| 3D showroom rendering | **Working** | `frontend/src/app/Scene.jsx`, `frontend/src/app/Experience.jsx` |
| Orbit camera mode | **Working** | `cameraMode: "orbit"` default in `showroomStore.js:13` |
| Walk camera mode (WASD) | **Working** | `useKeyboardMovement.js` + `CameraController.jsx`; room bounds ±4.5 |
| Focus camera mode (hotspot/tour) | **Working** | `setFocusedHotspot()` → `cameraMode: "focus"` in store |
| Environment switching (HDR) | **Working** | `EnvironmentSelector.jsx`, `EnvironmentManager.jsx` |
| Color variant system | **Working** | `applyProductVariants()` in `Product.jsx:141` |
| Material variant system (roughness/metalness) | **Working** | Same function; PBR applied globally to all meshes |
| Per-mesh color/material mapping | **Missing** | Not in schema, store, or Product.jsx — global-only |
| 3D hotspots | **Working** | `HotspotManager.jsx`, `Hotspot.jsx` |
| Guided tour | **Working** | `startTour/nextTourStep/previousTourStep/exitTour` in `showroomStore.js:134-176` |
| Screenshot PNG | **Working** | `canvas.toBlob()` in `ShareControls.jsx:22-38` |
| Share URL | **Working** | `navigator.clipboard.writeText()` in `ShareControls.jsx:44` |
| Fullscreen | **Working** | `FullscreenButton.jsx` |
| Loading overlay | **Working** | `ShowroomLoadingOverlay.jsx` |
| Error fallback (API failure → local bundle) | **Working** | `useShowroomConfig.js`; `ProductErrorBoundary` in `Product.jsx:177` |
| Admin dashboard | **Working** | `AdminApp.jsx` — lazy-loaded, all admin pages routed |
| Admin authentication | **Working but inadequate** | Single shared `x-admin-api-key`; `localStorage`; `auth.js` |
| Product CRUD | **Working** | `adminProductRoutes.js` |
| Product publish lifecycle | **Working** | `assertProductCanBePublished()` in `productLifecycle.js:33` |
| Environment CRUD | **Working** | `adminEnvironmentRoutes.js` |
| Asset management (create/validate/delete) | **Working** | `assetService.js`, `adminAssetRoutes.js` |
| Asset upload (R2 presigned) | **Working** | `uploadService.js`, `adminUploadRoutes.js` — 5-step presigned PUT |
| Asset upload (local mode) | **Not available** | `capabilities.directUpload = false` for local provider; 501 in local mode |
| Audit log | **Working** | `AuditPage.jsx`, `adminAuditRoutes.js` |
| Health check endpoint | **Working** | `/api/health` in `server.js:68-96` |
| Request ID tracking | **Working** | `requestIdMiddleware` — `x-request-id` on every response |
| Responsive / mobile layout | **Partial** | CSS breakpoint at 640px exists; no dedicated mobile test spec |
| Localization / i18n | **Missing** | No i18n library, no translation files anywhere in repository |
| Favorites | **Missing** | No Favorite model in schema, no UI component, no API route |
| Visual hotspot placement tool | **Missing** | Manual JSON coordinate entry only; `docs/AI_TODO.md:54` |
| Asset thumbnails | **Historical gap; superseded 2026-06-14** | Showroom V2 now uses IMAGE Assets for capture/upload; see `ASSETS.md` |
| CDN / custom domain | **Not verified** | Worker on `*.workers.dev`; no custom domain in repo config |
| Rate limiting | **Missing** | No rate-limit middleware in `server.js` or any route file |
| Monitoring / alerting | **Partial** | Sentry wired (`monitoring.js`) but DSN optional; no alerting rules |

---

## Production Readiness Assessment

### Frontend — 6/10

All core features implemented and Playwright smoke-tested. React 19 + Vite 8 are
current. Three.js warns about `PCFSoftShadowMap` fallback and deprecated `THREE.Clock`
(evidence: `docs/PERFORMANCE_BASELINE.md:92-94`). `preserveDrawingBuffer: true` in
`Scene.jsx:17` incurs GPU memory overhead. Initial asset transfer is **132 MB**
(97 MB HDR + 35 MB GLB).

**Risks:** 132 MB cold load is the #1 user-facing risk. No visual regression tests
for 3D rendering. Fallback bundles in `frontend/public/` (~166 MB) inflate the deployed
bundle once R2 is verified.

### Backend — 7/10

Clean Express layering: Zod validation, request IDs, error mapping, Prisma lifecycle
rules, graceful shutdown. Integration tests cover all major routes. No compile step.
Asset pipeline architecturally sound.

**Risks:** No rate limiting on any endpoint. Prisma dev-dependency advisory unresolved
(`docs/AI_TODO.md:4`). Local storage non-durable on Render without persistent disk.
No Dockerfile or Render blueprint in repo.

**Security note:** `requireAdminApiKey` in `auth.js` only protects POST/PATCH/DELETE.
GET requests on `/api/admin/*` routes use `requireAdminApiKeyForAllMethods` — verify
all read routes apply the correct guard.

### Database — 7/10

Well-structured Prisma schema: 8 models, cascade/restrict delete, check constraints
for roughness/metalness (0–1), unique `TourStep(productId, order)`, 11 migrations.
Backward-compatible asset relation rollout is sound.

**Risks:** Legacy `modelUrl`/`hdrUrl` columns remain (`schema.prisma:54,72`) — dual-write
path. No backup/restore procedure verified. Retention and restore owner: explicitly
"Unknown" (`docs/AI_PROJECT_CONTEXT.md:131`).

### Security — 4/10

CORS configured per-origin. No secrets in Git. Zod strict schemas reject unknown fields.
Error handler suppresses stack traces (`middleware/errors.js`). Worker blocks `uploads/`
and validates path segments. R2 presigned upload uses `If-None-Match: *`.

**Critical risks:**
- Shared API key in `localStorage` — no sessions, no revocation, no rate limits,
  no individual attribution. Not production-ready. (`docs/AI_DECISIONS.md:96-109`)
- No rate limiting on admin endpoints — brute-force vector.
- When sessions replace the API key, CSRF protection will be required.

### Storage — 5/10

Storage abstraction is well-designed. R2 provider validates magic bytes (glTF header,
Radiance header). Worker correctly handles range requests, cache headers, private prefixes.

**Risks:** Local mode non-durable and non-scalable. R2 bucket CORS, lifecycle rules,
and bucket contents: "Unknown — requires user input" (`docs/DEPLOYMENT.md:131`).
Assets duplicated in `backend/storage/` and `frontend/public/` (~166 MB doubled).

### Monitoring — 3/10

Sentry exists in frontend and backend. Request IDs enable correlation. Health endpoint
reports DB latency. Audit log captures admin mutations.

**Risks:** Sentry DSN not confirmed configured in production. No alerting rules,
dashboards, or on-call rotation. No structured logging (only `console.log/error`).

### Scalability — 4/10

Frontend on Vercel scales inherently. R2 + Worker scales globally. Backend is stateless
Express in theory.

**Risks:** Local storage is single-instance only. No Render blueprint — scaling is
manual. No connection pool tuning. 132 MB initial load limits usability globally.

### Performance — 3/10

Hardware GPU achieves 60 FPS at 1280×720 (`docs/PERFORMANCE_BASELINE.md:41-47`).

**Critical risks:**
- `dawn.hdr`: **97 MB** (8000×4000, ~256 MB decoded GPU texture) — target is < 8 MB.
- `product.glb`: **34.7 MB** (~1M triangles, 26 meshes) — target is < 10 MB.
- Combined initial transfer: **132 MB** (~12–16× over target).
- No compression, no progressive loading, no LOD system.
- Shadow map at 2048×2048 with PCFSoftShadowMap fallback warning (`PERFORMANCE_BASELINE.md:93`).

---

## Recently Completed Work

All items confirmed from `docs/AI_TODO.md:7-19` and source code, dated 2026-06-13.

| Work Completed | Problem It Solved |
|----------------|-------------------|
| Public website + product listing routes | Users had no browsable catalog; only direct showroom URLs worked |
| Multi-product showroom + legacy `/?product=` URL rewrite | Single-product hardcoded demo; `AppRoot.jsx:43-58` handles rewrite |
| API-backed product config with local fallback | Config was fully hardcoded; fallback prevents broken state on API failure |
| Orbit/walk/focus camera modes | Camera was single-mode; WASD enables spatial exploration |
| Hotspots + guided tour | No contextual product information or scripted experience |
| Color + material variants | No product customization; PBR roughness/metalness per variant |
| HDR environment switching | Single fixed lighting; dawn/dusk implemented |
| Screenshot PNG + share URL | No capture or link-sharing capability |
| Product draft/publish/unpublish/archive lifecycle | Products went straight to public; no editorial review |
| Local/R2 storage abstraction + asset validation pipeline | Hardcoded file paths; no lifecycle tracking |
| R2 presigned direct-upload state flow | Large files routed through backend risked memory exhaustion |
| Cloudflare Worker (read-only R2 proxy) | No public CDN delivery path; staging prefix `uploads/` protected |
| PostgreSQL schema (11 migrations + seed) | Migrations are tracked and reproducible |
| Integration tests + `release:verify` CI gate | No automated verification before merge |
| Optional Sentry + request IDs | No error traceability across frontend/backend |
| Asset pipeline foundation migration | Legacy string-key columns now have Asset relation for lifecycle tracking |

---

## Known Risks

### Critical

| Risk | Evidence |
|------|----------|
| 132 MB initial load makes showroom unusable on typical connections | `docs/PERFORMANCE_BASELINE.md:55-58`; target < 18 MB combined |
| Shared Admin API key in localStorage is not production-safe | `backend/src/middleware/auth.js`, `docs/AI_DECISIONS.md:96-109` |

### High

| Risk | Evidence |
|------|----------|
| No production backup/restore verified — restore owner unknown | `docs/AI_PROJECT_CONTEXT.md:131` |
| Local storage non-durable on Render without persistent disk | `docs/AI_PROJECT_CONTEXT.md:111-113`; no Render blueprint |
| R2 bucket CORS/lifecycle/content state unknown | `docs/DEPLOYMENT.md:131`, `docs/ASSETS.md:213` |
| No rate limiting on any endpoint | `backend/src/server.js` — no rate-limit middleware |

### Medium

| Risk | Evidence |
|------|----------|
| ~166 MB asset duplication (backend/storage + frontend/public) | `docs/ASSETS.md:17-21` |
| Legacy `modelUrl`/`hdrUrl` dual-write complexity | `backend/prisma/schema.prisma:54,72` |
| No Docker/Render blueprint — deployment requires manual dashboard config | `docs/AI_PROJECT_CONTEXT.md:101` |
| THREE.Clock deprecated + PCFSoftShadowMap fallback warnings | `docs/PERFORMANCE_BASELINE.md:92-94` |
| Prisma dev-dependency npm audit advisory unresolved | `docs/AI_TODO.md:4` |
| No visual regression tests for 3D rendering | `docs/AI_TODO.md:56` |
| Sentry not confirmed active in production | `backend/src/lib/monitoring.js` |

### Low

| Risk | Evidence |
|------|----------|
| `react.svg` and `vite.svg` in `frontend/public/` are unreferenced | `docs/ASSETS.md:24-25` |
| Worker on `*.workers.dev` — no CDN custom domain configured | `workers/asset-proxy/wrangler.jsonc:7` |

---

## Missing Features

Ranked by business impact:

| Priority | Feature | Notes |
|----------|---------|-------|
| 1 | Secure admin auth (sessions, roles, revocation) | Blocks any external operator access |
| 2 | Asset optimization workflow (GLB < 10 MB, HDR < 8 MB) | `docs/ASSETS.md:166-197` has guidelines |
| 3 | Rate limiting on all endpoints | No middleware present anywhere |
| 4 | Production monitoring / alerting | Sentry optional; no dashboards, no paging |
| 5 | Mobile UX testing + validation | Breakpoint CSS exists; no test spec |
| 6 | Localization / i18n | Zero implementation; no library selected |
| 7 | Favorites | No schema model, no UI |
| 8 | Visual hotspot/camera placement tool | Manual JSON entry only |
| 9 | Per-mesh color/material mapping | Global-only variant application in `Product.jsx` |
| 10 | Asset thumbnails | Historical gap; Showroom V2 IMAGE thumbnail workflow added 2026-06-14 |
| 11 | Drag-and-drop tour step ordering | `docs/AI_TODO.md:55` |
| 12 | Asset versioning / provenance | No version or source tracking in Asset model |

---

## Infrastructure Review

### Vercel (Frontend)

Config: `frontend/vercel.json` — SPA rewrite `"/(.*)" → /index.html`.  
Build: `npm run build → frontend/dist`. Project ID `prj_jh97ouMhcrhLA5YxgfRMLYj5lggl`, branch `main`.  
**Gap:** Vercel environment variables not confirmed set. No branch protection or preview
deployment policy in repo.

### Render (Backend)

Start: `npm run start:staging` = `prisma migrate deploy && prisma generate && node src/server.js`.  
**No Render blueprint, Dockerfile, or Docker Compose exists** (`docs/AI_PROJECT_CONTEXT.md:101`).  
Health check path: `GET /api/health`.  
**Gap:** Render configuration (plan, disk, health check, env vars) lives in external
dashboard only.

### PostgreSQL (Render Managed)

Connection via `DATABASE_URL`. Migrations auto-run on startup. 11 migrations in
`backend/prisma/migrations/`.  
**Gap:** Backup retention, restore owner, and point-in-time recovery: "Unknown —
requires user input" (`docs/AI_PROJECT_CONTEXT.md:131`).

### R2 (Cloudflare)

Bucket: `showroom-production-assets`. Backend accesses via `@aws-sdk/client-s3`.
Public reads via Cloudflare Worker.  
**Gap:** R2 CORS policy, `uploads/` lifecycle rule, scoped token, and current bucket
contents: "Unknown — requires user input" (`docs/DEPLOYMENT.md:131`).

### Cloudflare Worker

URL: `showroom-production-assets.huykhug98.workers.dev`. Read-only GET/HEAD/OPTIONS.
Blocks `uploads/`, `private/`, `temp/`, `backups/` prefixes. Range requests supported.  
Cache: 24h + 7d SWR for normal keys; 1-year immutable for versioned keys (e.g. `model-v1.glb`).  
Health: `GET /healthz`.  
**Status:** Code complete and unit-tested. Live deployment state not verified from repo.

### CI/CD

`.github/workflows/ci.yml`: Node 24, PostgreSQL 17 service, concurrency cancel.  
Gate: `npm run release:verify` → backend tests + frontend lint/build/Playwright + worker tests.  
Optional production smoke read if `BACKEND_URL` secret present.  
**Gap:** No branch protection enforcement confirmed. No automated deploy step in CI.

---

## Asset Pipeline Review

### Asset Inventory

| Asset | Size | Location | vs Target |
|-------|------|----------|-----------|
| `hdr/dawn.hdr` | 97.18 MB | backend/storage + frontend/public | **12× over** (target < 8 MB) |
| `hdr/dusk.hdr` | 25.78 MB | backend/storage + frontend/public | **3× over** (target < 8 MB) |
| `models/product.glb` | 34.74 MB | backend/storage + frontend/public | **3.5× over** (target < 10 MB) |
| `models/table.glb` | 8.22 MB | backend/storage + frontend/public | Within range |

*Source: `docs/ASSETS.md:17-21`, `docs/PERFORMANCE_BASELINE.md:55-58`*

### GLB Handling

`useGLTF` (drei) in `Product.jsx`. Scene cloned on load; only materials cloned (geometry/
textures shared with cache). Auto-scaled to 2 units via bounding box. Shadow casting on
all meshes. Disposal on unmount via `setTimeout(..., 0)` guard. **No Draco compression,
no progressive loading, no LOD.**

### HDR Handling

Loaded via drei's `<Environment>` in `EnvironmentManager.jsx`. Dawn HDR at 8000×4000
decodes to ~256 MB GPU texture. **No progressive HDR loading, no downsized fallback.**

### Storage Strategy

Database stores relative keys (e.g. `models/product.glb`). URLs resolved at API response
time by the active provider. Provider selected by `STORAGE_PROVIDER` at startup. Cannot
mix providers in one deployment.

### Caching Strategy

- **Local mode:** `express.static()` — default Express cache headers (no explicit max-age).
- **R2/Worker mode:** `max-age=86400, stale-while-revalidate=604800`; versioned keys
  get `max-age=31536000, immutable`.
- **Frontend fallback assets:** Vite hashes JS/CSS. HDR/GLB in `frontend/public/` are
  not fingerprinted — browser cache depends on server ETag only.

### Upload Flow (R2)

1. Admin POST `/api/admin/uploads` → PENDING Asset + presigned PUT URL to `uploads/<key>`.
2. Browser PUT directly to R2 with `If-None-Match: *`.
3. Admin POST `/api/admin/uploads/:assetId/complete` → backend validates via HEAD + Range.
4. Backend copies to final key, deletes staged object, sets Asset READY or INVALID.
5. R2 lifecycle rule (external config) cleans abandoned `uploads/` objects.

### Bottlenecks

1. `dawn.hdr` at 97 MB — single largest transfer; 256 MB GPU allocation.
2. `product.glb` at 34.7 MB / ~1M triangles — far above web delivery best practice.
3. No CDN custom domain — Worker on `*.workers.dev`.
4. No asset versioning — cannot use immutable cache headers for current keys.
5. ~166 MB asset duplication inflates cold-start and deployment size.

---

## Code Quality Assessment

| Area | Score | Notes |
|------|-------|-------|
| Architecture quality | 8/10 | Clean route→service→Prisma→storage layers; good Zustand/R3F hierarchy |
| Maintainability | 7/10 | No TypeScript; static fallback configs in `src/config/` will diverge from production data |
| Modularity | 7/10 | UI/admin/app well-separated; `showroomStore.js` at ~220 lines / ~30 state props is approaching split threshold |
| Testability | 6/10 | 12 backend integration test files; Playwright smoke; no component unit tests; no 3D visual regression |
| Documentation quality | 9/10 | 15+ purpose-specific docs, Mermaid diagrams, decision rationale, explicit "Unknown" flags — exceptional for this scale |

---

## Next Recommended Milestones

### Next 7 Days

**1. Optimize primary assets**  
- Why: 132 MB cold load is #1 barrier to adoption. Dawn HDR alone is 12× over target.  
- How: `gltf-transform optimize` for GLB; downscale HDR to 2K. Compare visual quality before replacing.  
- Complexity: Medium (tooling documented in `docs/ASSETS.md:190-197`; risk is visual regression)  
- Impact: Critical

**2. Verify R2 end-to-end with one pilot asset**  
- Why: R2 is the production storage path; local mode non-durable on Render.  
- How: Confirm bucket CORS/lifecycle → upload one optimized GLB → verify Worker delivery → flip `STORAGE_PROVIDER=r2`.  
- Complexity: Low-Medium (code complete; operational config is the blocker)  
- Impact: High

**3. Remove duplicate assets from `frontend/public/` after R2 verified**  
- Why: ~166 MB shipped unnecessarily once R2 delivery confirmed.  
- Complexity: Low  
- Impact: Medium

### Next 30 Days

**4. Replace shared API key with secure session auth**  
- Why: Key in localStorage has no revocation, no roles, no attribution. Blocks external operators.  
- How: HTTP-only session cookies, short-lived tokens, explicit logout, role checks on publish/archive/asset-delete.  
- Complexity: High  
- Impact: Critical before any external operator access

**5. Add rate limiting to API endpoints**  
- Why: No protection against brute-force or DoS on any endpoint.  
- How: `express-rate-limit` middleware; tighter limits on `/api/admin/*`.  
- Complexity: Low  
- Impact: High

**6. Establish production monitoring and alerting**  
- Why: No visibility into production errors or degradation.  
- How: Confirm Sentry DSN configured; add error-rate and latency alerts; basic uptime check.  
- Complexity: Low  
- Impact: High

**7. Resolve Prisma dev-dependency advisory**  
- Why: Outstanding `npm audit` advisory; blocks clean CI audit output.  
- Complexity: Low (wait for compatible upstream release per `docs/AI_TODO.md:4`)  
- Impact: Low-Medium

### Before Public Launch

**8. Verify PostgreSQL backup and run restore drill**  
- Why: No verified backup = irreversible data loss risk. Restore owner explicitly "Unknown."  
- How: Enable Render managed backups; run point-in-time restore to test instance; confirm ownership.  
- Complexity: Low  
- Impact: Critical

**9. Remove legacy `modelUrl`/`hdrUrl` columns**  
- Why: Dual-write complexity. Safe only after full Asset coverage confirmed in production.  
- How: Confirm all Products/Environments have non-null Asset relations → migration to drop columns.  
- Complexity: Low (after confirmation)  
- Impact: Medium

**10. Branch protection + deployment automation**  
- Why: No branch protection confirmed; deployments are manual dashboard operations.  
- How: Require CI pass before merge; add Render/Vercel deploy hooks.  
- Complexity: Low  
- Impact: High

**11. Mobile device testing**  
- Why: Responsive CSS exists but WASD is unsuitable for touch. No test coverage.  
- How: Test on iOS Safari + Android Chrome; add touch controls for walk mode if needed.  
- Complexity: Medium  
- Impact: High for consumer audience

---

## Executive Summary

### What Already Works

The full core 3D showroom experience: public product listing and detail pages, 3D
rendering with orbit/walk/focus camera modes, color and material variants, HDR environment
switching, hotspots, guided tours, screenshot capture, share URLs, fullscreen, loading
overlay, error fallback. Admin dashboard: complete CRUD for products/environments/assets,
validated publish lifecycle, R2 upload pipeline, audit log. Backend: clean layering,
integration tests, Zod validation, request IDs, graceful shutdown, optional Sentry.
CI gate runs on every push.

### What Is Production Ready

- Frontend feature set (all visitor-facing features)
- Backend API architecture (routes, validation, lifecycle, Prisma)
- Database schema and migration strategy
- Cloudflare Worker (code complete, deployment pending verification)
- CI gate
- Documentation (exceptional quality)

### What Is Not Production Ready

- **Asset sizes** — 132 MB initial load; unusable on real connections
- **Admin authentication** — shared API key in localStorage; not acceptable beyond trusted staging
- **Operational configuration** — R2 CORS/lifecycle, Render persistent disk, PostgreSQL
  backup, production domains, Sentry DSN: all unverified or unknown
- **No rate limiting, no monitoring alerts, no restore drill**
- **Local storage** — non-durable on Render without persistent disk

### Top 5 Priorities

1. Optimize `dawn.hdr` (97 MB → < 8 MB) and `product.glb` (35 MB → < 10 MB).
2. Verify R2 end-to-end delivery and flip `STORAGE_PROVIDER=r2` on Render.
3. Replace shared Admin API key with secure session-based authentication.
4. Confirm PostgreSQL backups and run a restore drill.
5. Configure production monitoring (Sentry DSN + basic alerting).
