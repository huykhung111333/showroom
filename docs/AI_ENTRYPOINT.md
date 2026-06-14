# AI Entrypoint

This is the primary entry point for all AI agents working in this repository.
Read this file first. Then read only the documents relevant to your task.

## Read Order

These documents are required for any substantive task:

1. [AI_PROJECT_CONTEXT.md](./AI_PROJECT_CONTEXT.md) — Business goals, product vision, tech stack, constraints, roadmap
2. [AI_ARCHITECTURE.md](./AI_ARCHITECTURE.md) — System architecture, data flow, storage, deployment topology
3. [AI_DECISIONS.md](./AI_DECISIONS.md) — Architectural decisions, tradeoffs, and pending decisions
4. [AI_AGENT_RULES.md](./AI_AGENT_RULES.md) — Operating rules for AI agents in this repository

## Read When Relevant

Load these only when your task touches the relevant area:

| Document | When to read |
| --- | --- |
| [AI_TODO.md](./AI_TODO.md) | Checking current status, next priorities, or blocked items |
| [SHOWROOM_DOMAIN_KNOWLEDGE.md](./SHOWROOM_DOMAIN_KNOWLEDGE.md) | Understanding domain concepts, data models, or business rules |
| [API_REFERENCE.md](./API_REFERENCE.md) | Working on API endpoints, request/response shapes, or auth |
| [DATABASE.md](./DATABASE.md) | Working on data models, migrations, or Prisma schema |
| [ASSETS.md](./ASSETS.md) | Working on asset pipeline, storage, validation, or optimization |
| [ADMIN_DASHBOARD.md](./ADMIN_DASHBOARD.md) | Working on Admin UI, Admin routes, or operator workflows |
| [AUDIT_LOG.md](./AUDIT_LOG.md) | Working on audit events, AuditEvent model, or mutation logging |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Deploying the application or updating environment variables |
| [OPERATIONS.md](./OPERATIONS.md) | Performing operational tasks: backup, rollback, monitoring |
| [SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md](./SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md) | Implementing, reviewing, or testing Showroom V2 Editor and Viewer |

## Ignore Unless Needed

These documents are valid but not part of daily development workflows:

- [CURRENT_STATE_REPORT.md](./CURRENT_STATE_REPORT.md) — Full production readiness
  audit with scored assessments, risk register, and milestone plan (2026-06-13).
  Read for executive overview or before planning a production launch.
- `docs/archive/` — Historical audits, release checklists, staging runbooks,
  performance baselines, and superseded overviews. Load only for explicit
  release, operational, or forensic tasks.

## Project Summary

**Showroom** is a web-based 3D product showroom with three deployable units:

| Unit | Stack | Purpose |
| --- | --- | --- |
| `frontend/` | React 19, Vite 8, React Three Fiber, Zustand | Public website, 3D showroom, Admin dashboard |
| `backend/` | Node.js ESM, Express 4, Prisma 7, PostgreSQL | JSON API, lifecycle rules, storage abstraction |
| `workers/asset-proxy/` | Cloudflare Worker, R2 binding | Read-only public R2 asset proxy |

Visitors browse published 3D products, change variants and environments, view
hotspots, follow guided tours, capture screenshots, and share configured URLs.
Operators manage content through an Admin dashboard protected by a shared API key.
Assets are stored on local filesystem (development/staging) or Cloudflare R2 (production).

**MVP Status:** 85/100. Core workflows, tests, and CI are strong. Production gaps are
asset sizes (132 MB initial load), Admin authentication (shared key), and unverified
external operational configuration (R2, backups, monitoring, domains).
See [CURRENT_STATE_REPORT.md](./CURRENT_STATE_REPORT.md) for scored assessments.

## Current Priorities

1. Optimize `dawn.hdr` (97 MB → < 8 MB) and `product.glb` (35 MB → < 10 MB).
2. Verify R2 end-to-end with one pilot asset; flip `STORAGE_PROVIDER=r2` on Render.
3. Add rate limiting (`express-rate-limit`) — no protection exists on any endpoint.
4. Replace shared Admin API key with sessions/roles before broad production use.
5. Confirm production backups, monitoring (Sentry DSN), domains, and rollback.

See [AI_TODO.md](./AI_TODO.md) for full status and blocked items.

## Important Constraints

- Admin auth is a **shared API key** stored in localStorage — trusted staging only,
  not suitable for broad production access.
- **Asset keys are relative paths** (e.g. `models/product.glb`). Never store full
  URLs in the database.
- **Published Products** require a READY MODEL Asset.
- **Default Environments** require a READY HDR Asset.
- **Legacy columns** `modelUrl`/`hdrUrl` must remain until production confirms
  full Asset-relation coverage and rollback is no longer needed.
- Never commit secrets. Use `<REDACTED>` placeholders.
- Do not store R2 credentials in any `VITE_*` variable.
