# Showroom

Production-oriented 3D showroom application.

Showroom supports standalone product experiences and multi-product 3D spaces.
Operators can manage products, variants, environments, assets, hotspots, tours,
intro animations, and published showroom layouts through the Admin UI.

Deployable units:

- `frontend/`: React + Vite + React Three Fiber
- `backend/`: Express + Prisma + PostgreSQL
- `workers/asset-proxy/`: Cloudflare Worker for public R2 asset reads

The canonical project knowledge base is in:

- `docs/01_PROJECT_CONTEXT.md`
- `docs/02_ARCHITECTURE.md`
- `docs/03_CURRENT_STATE.md`
- `docs/04_ROADMAP.md`
- `docs/05_DECISIONS.md`
- `docs/06_DEPLOYMENT.md`
- `docs/07_KNOWN_ISSUES.md`
- `docs/08_ACCOUNT_SYSTEM_SPEC.md`
- `docs/09_I18N_SPEC.md`
- `docs/10_PUBLISH_APPROVAL_SPEC.md`
- `docs/12_CODEX_CLAUDE_LOOP.md` - local Codex planning/review + Claude Code implementation workflow

AI/review guidance is in `CLAUDE.md` and `skills/`.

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
`backend/.env`, then start the API:

```powershell
npm run dev
```

In another terminal:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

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

- Frontend is a Vercel-hosted SPA.
- Backend runs on Render and connects to PostgreSQL.
- Assets are stored locally for development or in Cloudflare R2 for production.
- R2 public reads go through the Worker and are restricted to allowed public
  prefixes.
- Admin auth uses username/password login with httpOnly session cookies outside
  tests.

See `docs/06_DEPLOYMENT.md` before any staging or production operation.
