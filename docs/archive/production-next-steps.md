# Production Next Steps

This document separates work that can be completed inside the repository from
work that requires production accounts, credentials, or product decisions.

## Recommended Order

1. Keep CI green on every pull request.
2. Optimize and move runtime assets to R2/CDN.
3. Replace the shared Admin API key before opening Admin access beyond a small
   trusted staging team.
4. Complete operator-owned production monitoring, backups, and release approval.
5. Add new product-facing features only after the first four items are stable.

## CI Release Gate

GitHub Actions runs:

- PostgreSQL 17 with migrations and seed data
- backend tests
- frontend lint
- frontend production build
- stable Playwright public/Admin smoke tests

The full WebGL showroom suite remains available through `npm run test:e2e`.
Repeated model-switching stress tests use software WebGL and are intentionally
kept outside the required shared-runner gate because they are GPU-resource
sensitive.

Before merging to `main`, configure branch protection to require the `verify`
job from `.github/workflows/ci.yml`.

## Asset Optimization And R2 Rollout

Repository work:

- produce web-optimized GLB and HDR files
- validate optimized files through the Admin asset workflow
- confirm product switching, screenshots, mobile behavior, and FPS
- remove duplicated fallback assets only after the CDN path is verified

Required from the project owner:

- Cloudflare account and R2 bucket
- public custom domain or Worker domain for validated assets
- scoped R2 API token with object read/write/delete access for that bucket
- exact staging and production Admin frontend origins
- decision on retention of original source assets and backup location

Required R2 safeguards:

- deny public access to the `uploads/` prefix
- allow Admin-origin CORS for signed `PUT` and `HEAD` requests
- allow request headers `Content-Type` and `If-None-Match`
- expire stale `uploads/` objects with a lifecycle rule

The repository includes a public read-only R2 Worker in
`workers/asset-proxy`. Connect that directory to Cloudflare Workers Builds
using the settings documented in `workers/asset-proxy/README.md`.

## Admin Authentication

The current shared API key stored in browser `localStorage` is suitable only for
a small trusted staging team. Before broader production use, choose an identity
provider and define:

- who can access Admin
- whether roles such as editor and publisher are required
- session lifetime and logout behavior
- whether individual actor identity is required beyond shared-key audit events

Recommended baseline:

- server-managed secure HTTP-only session cookies
- short-lived sessions with explicit logout
- role checks for publish/archive and asset deletion
- individual actor attribution beyond the current shared-key audit records
- rate limiting on authentication and Admin endpoints

## Production Operations

Required from the project owner:

- production frontend, backend, API, and asset domain names
- managed PostgreSQL provider and backup retention requirement
- Sentry project/DSN or another monitoring provider
- expected traffic and acceptable asset-loading targets
- recovery owner and contact path for failed releases

Recommended initial targets:

- optimized GLB below 10 MB per primary product where feasible
- optimized HDR below 8 MB per environment where feasible
- no critical/high dependency advisories
- all CI checks required before merge
- verified database restore procedure

## Decisions Needed Before The Next Infrastructure Step

Provide these values without committing secrets to Git:

1. Staging frontend origin.
2. Staging backend/API origin.
3. R2 public asset origin.
4. Whether Admin remains internal-only or needs real user accounts now.
5. Preferred authentication provider, if real user accounts are required.
6. Location for original high-resolution source assets.
