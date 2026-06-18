# Showroom

Production-oriented 3D showroom application.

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

AI/review guidance is in `CLAUDE.md` and `skills/`.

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
- Admin auth uses username/password login and JWT Bearer tokens outside tests.

See `docs/06_DEPLOYMENT.md` before any staging or production operation.
