# Project Audit Report

Audit date: 2026-06-13

## 1. Executive Summary

Showroom is a well-structured, tested 3D product platform with public, Admin,
API, PostgreSQL, local/R2 storage, and Cloudflare Worker components. Its core
MVP workflows are implemented and verified. The largest production gaps are
asset size/delivery, production-grade Admin authentication, and external
operational configuration that is not represented in the repository.

## 2. Current Architecture

- React/Vite SPA with lazy public/showroom/Admin route bundles.
- React Three Fiber/Three.js scene with Zustand runtime state.
- Express API with strict Zod validation and Prisma/PostgreSQL.
- Storage-provider abstraction for local filesystem or R2.
- R2 direct-upload staging/validation/promotion and read-only Worker.
- GitHub Actions verification with PostgreSQL 17.

## 3. Working Features

- Public product pages and multi-product showroom.
- Camera modes, hotspots, tours, variants, HDR environments, screenshots,
  fullscreen, share URLs, loading, and fallback/error behavior.
- Product/Environment/Asset Admin CRUD and lifecycle rules.
- Asset validation, R2 direct uploads, and safe public Worker reads.
- Request IDs, safe error mapping, optional Sentry, migrations, seed, CI/tests.

## 4. Partially Working Features

- Asset pipeline is backward-compatible but still mirrors legacy key columns.
- Local storage works but is not suitable for multi-instance/durable production.
- R2 code is implemented; actual production account/domain/CORS/lifecycle state
  is **Unknown - requires user input**.
- Full WebGL/performance tests exist but are not part of the required CI gate.

## 5. Missing Features

- Production-grade Admin identity, roles, sessions, rate limiting, audit trail.
- Repository-owned Render/container deployment definition.
- Visual regression coverage.
- Asset thumbnails/versioning/optimization automation.
- Verified production backup/restore and release ownership.

## 6. Technical Debt

- Large duplicated runtime assets in frontend and backend.
- Unreferenced `App.css`, `react.svg`, `vite.svg`, and legacy
  `components/loading/LoadingScreen.jsx` are candidates for later cleanup after
  explicit confirmation.
- Legacy asset key columns remain intentionally.
- Backend tests/E2E emit a `pg` client-query deprecation warning.
- E2E emits a Three.js `THREE.Clock` deprecation warning.

## 7. Security Concerns

High:

- Shared Admin API key stored in localStorage; no users/roles/revocation/audit.

Medium:

- Backend `npm audit --omit=dev` reports 3 moderate advisories through the
  Prisma dev-tool dependency chain. The proposed automatic fix is breaking.
- No rate limiting is evidenced.
- External R2 CORS/token scope/lifecycle and production secret management are
  **Unknown - requires user input**.

Positive controls:

- Strict validation, safe storage keys, Admin auth on all Admin routes, request
  ID/error sanitization, sensitive Sentry redaction, private upload prefix, and
  Worker write/path blocking.

## 8. Deployment Risks

- No Render blueprint or backend container.
- Local assets may disappear or diverge between instances.
- Local `.env` files contain only minimal keys and rely on development defaults;
  they do not establish staging/production readiness.
- Actual Vercel/Render/PostgreSQL/R2/branch-protection configuration is unknown.
- No verified rollback owner or database restore drill is documented.
- R2 final-key copy is not conditional.

## 9. Performance Bottlenecks

- `frontend/public/hdr/dawn.hdr`: ~97.18 MB.
- `frontend/public/hdr/dusk.hdr`: ~25.78 MB.
- `frontend/public/models/product.glb`: ~34.74 MB.
- Showroom JS chunk: ~1,059.68 kB minified, ~288.99 kB gzip.
- `preserveDrawingBuffer` and 2048 shadow maps add GPU cost.
- Runtime assets are duplicated in frontend public and backend storage.

## 10. Recommended Next Steps

1. Optimize assets and verify R2/CDN delivery with one pilot Product.
2. Choose and implement production Admin authentication/authorization.
3. Confirm external deployment, backup, monitoring, domain, and rollback state.
4. Resolve compatible dependency/deprecation upgrades.
5. Add visual/full-showroom regression gates and production release checklist.
6. Remove duplicate/unused assets only after verified production paths.

## 11. MVP Readiness Score

**85/100**

Rationale: end-to-end MVP functionality, Admin workflows, tests, and CI are
strong. Remaining deductions are mainly production operations, asset
performance, and Admin security rather than missing core product behavior.

## 12. Production Readiness Score

**58/100**

Rationale: architecture and safeguards are promising, but broad production
release should wait for real Admin identity/roles, optimized assets, confirmed
R2/deployment configuration, dependency review, backups/restore drills,
monitoring alerts, and explicit operational ownership.

## Verification Evidence

| Check | Result |
| --- | --- |
| `backend: npm test` | 44 passed |
| `workers/asset-proxy: npm test` | 5 passed |
| `frontend: npm run lint` | passed |
| `frontend: npm run build` | passed; large chunk warning |
| `frontend: npm run test:e2e:ci` | 13 passed |
| `backend: npx prisma validate` | passed |
| Frontend production dependency audit | 0 vulnerabilities |
| Worker dependency audit | 0 vulnerabilities |
| Backend production dependency audit | 3 moderate advisories in Prisma tooling chain |
