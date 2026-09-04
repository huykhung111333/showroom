# Showroom

Production-oriented 3D showroom application.

Showroom supports standalone product experiences and multi-product 3D spaces.
Operators can manage products, variants, environments, assets, hotspots, tours,
intro animations, and published showroom layouts through the Admin UI.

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

- Frontend and API are served from the same production origin on the VPS:
  `https://vuherastudio.cloud`.
- PostgreSQL runs on that VPS; the deployment procedure and health checks are
  documented in `docs/OPERATIONS.md`.
- Assets are stored locally for development or in Cloudflare R2 for production.
- R2 public reads go through the Worker and are restricted to allowed public
  prefixes.
- Admin auth uses username/password login with httpOnly session cookies outside
  tests.

See `docs/OPERATIONS.md` before any staging or production operation.
