# Showroom

[![CI](https://github.com/huykhung111333/showroom/actions/workflows/ci.yml/badge.svg)](https://github.com/huykhung111333/showroom/actions/workflows/ci.yml)

A full-stack web platform for building and publishing interactive 3D product
showrooms. Visitors explore products and multi-product spaces in the browser;
operators author scenes, manage assets and publish them from an Admin workspace.

## Highlights

- **3D experience:** React Three Fiber viewers and editors with product variants,
  HDR environments, hotspots, guided tours and intro animations.
- **Authoring workflow:** draft autosave, optimistic revision conflicts, undo/redo,
  publish review and restorable draft history.
- **Backend:** Express and Prisma on PostgreSQL, strict Zod validation,
  session-cookie auth with CSRF protection, roles and audit attribution.
- **Asset pipeline:** Cloudflare R2 storage behind an allowlisting Worker with HTTP
  Range support, plus a background preview-render worker.
- **Quality and operations:** unit, integration and end-to-end tests, a CI release
  gate with dependency audit and bundle checks, Docker Compose deployment.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, Three.js, React Three Fiber, Drei, Zustand |
| Backend | Node.js, Express 5, Prisma 7, PostgreSQL, Zod |
| Edge and storage | Cloudflare Workers, R2 |
| Testing and delivery | node:test, Vitest, Playwright, GitHub Actions, Docker |

## Architecture

```mermaid
flowchart LR
  UI["React + R3F<br/>public viewers and Admin"] -->|REST| API["Express API"]
  API --> DB[("PostgreSQL")]
  API -->|upload and manage| R2[("Cloudflare R2")]
  UI -->|public assets| CF["Asset proxy Worker"] --> R2
  W["Preview worker"] --> DB
  W --> R2
```

## Engineering challenges

- **A hung model or HDR request:** one scene lifecycle controller sits above
  Canvas/Suspense. A failed model can be retried in place, a failed HDR falls back
  to a studio environment, and stale callbacks are ignored.
- **Bundle weight:** catalog and detail routes keep Three.js out of their static
  import graph, and a manifest check in the release gate enforces it.
- **Concurrent editing:** saves carry a revision number, so a stale draft cannot
  silently overwrite a newer one.

## Repository layout

Showroom supports standalone product experiences and multi-product 3D spaces.

Deployable units:

- `frontend/`: React + Vite + React Three Fiber
- `backend/`: Express + Prisma + PostgreSQL
- `workers/asset-proxy/`: Cloudflare Worker for public R2 asset reads

Canonical documentation is intentionally limited to:

- `docs/PROJECT.md` — current product, architecture and verified capabilities
- `docs/OPERATIONS.md` — local setup, deployment, smoke and recovery
- `docs/ROADMAP.md` — only unfinished work and pending decisions
- `docs/DECISIONS.md` — active technical and product decisions

Repository-agent guidance is in `AGENTS.md`. Historical specs, audits and task
diaries remain available through Git history and must not be treated as current
state.

Active execution work is tracked separately in `tasks/plan.md` and
`tasks/todo.md`; they are intentionally short and contain no historical audit
log.

## Local Development

Prerequisites: Node.js, npm, and PostgreSQL.

```powershell
cd backend
npm install
Copy-Item .env.example .env
npm run prisma:generate
node scripts/generateAdminCredentials.js "<PASSWORD_AT_LEAST_12_CHARS>" admin
```

Copy the generated `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` values into
`backend/.env`. Install the frontend dependencies once, then start the frontend
and API together from the repository root:

```powershell
cd ../frontend
npm install
Copy-Item .env.example .env

cd ..
npm run dev
```

Press `Ctrl+C` once to stop both processes.

The example backend environment uses local asset storage. Set
`STORAGE_PROVIDER=r2` only after configuring the required R2 variables.

## Quick Verification

```powershell
npm run release:verify
```

Targeted:

```powershell
cd backend
npm test

cd ../frontend
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci

cd ../workers/asset-proxy
npm test
```

## Runtime Summary

- In the reference deployment, frontend and API share one origin on a VPS. There
  is currently no public live demo.
- PostgreSQL runs on that VPS; the deployment procedure and health checks are
  documented in `docs/OPERATIONS.md`.
- Assets are stored locally for development or in Cloudflare R2 for production.
- R2 public reads go through the Worker and are restricted to allowed public
  prefixes.
- Admin auth uses username/password login with httpOnly session cookies outside
  tests.

See `docs/OPERATIONS.md` before any staging or production operation.
