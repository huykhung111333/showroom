# AI Architecture

Last updated: 2026-06-14

This document owns: technical architecture, component responsibilities, data
flow, storage abstraction, authentication flow, and deployment topology.

For business context → see [AI_PROJECT_CONTEXT.md](./AI_PROJECT_CONTEXT.md).
For database schema details → see [DATABASE.md](./DATABASE.md).
For asset pipeline details → see [ASSETS.md](./ASSETS.md).
For deployment procedures → see [DEPLOYMENT.md](./DEPLOYMENT.md).

---

## System Context

```mermaid
flowchart LR
  Visitor --> Frontend
  Admin --> Frontend
  Frontend -->|Public and Admin JSON API| Backend
  Backend --> PostgreSQL
  Backend -->|local provider| LocalStorage[backend/storage]
  Backend -->|R2 provider: HEAD, Range, presign, copy, delete| R2
  Frontend -->|GLB/HDR GET| LocalStorage
  Frontend -->|GLB/HDR GET| Worker[Cloudflare asset-proxy]
  Worker --> R2
  Frontend -. optional .-> Sentry
  Backend -. optional .-> Sentry
```

## Frontend

Entry: `frontend/src/main.jsx` → `AppRoot`.

`AppRoot` is a lightweight path router:

- `/` and other non-matched paths: public website.
- `/showroom/:productId`: lazy-loaded 3D showroom.
- `/showrooms` and `/showrooms/:id`: public Showroom V2 listing/viewer.
- `/admin/showrooms/:id/edit`: dedicated Showroom V2 Editor shell.
- `/admin/*`: lazy-loaded Admin dashboard.
- Legacy `/?product=<id>` is rewritten client-side to `/showroom/<id>`.

The showroom fetches published products, product config, and environments. It
validates API response shapes before applying data. Failures fall back to a
complete local product/environment bundle rather than mixing partial API and
fallback records. This prevents broken cross-references among tour steps,
hotspots, and variants.

Zustand owns runtime showroom state. React Three Fiber renders the scene,
product, room, environment, hotspots, and camera behavior. DOM controls update
Zustand and URL query state.

## Backend

Entry: `backend/src/server.js`.

Layers (outermost → innermost):

| Layer | Responsibility |
| --- | --- |
| Express routes | Public Products/Environments + authenticated Admin routes |
| Zod validation | Strict request-body schemas; rejects unknown fields |
| Lifecycle/services | Publication rules, environment defaults, asset/upload state |
| Prisma | PostgreSQL access with typed queries |
| Storage provider | Local filesystem or R2 selected at process startup via `STORAGE_PROVIDER` |
| Middleware | Request IDs, Admin API key auth, audit allowlist, error mapping, optional Sentry |

The backend runs directly from JavaScript source — no compile step required.

## Database

PostgreSQL stores all product/configuration metadata and Asset records. See
[DATABASE.md](./DATABASE.md) for the full schema, migration history, constraints,
and data flow.

Models: `Product`, `Environment`, `Asset`, `Hotspot`, `TourStep`,
`ProductColor`, `ProductMaterial`, `Showroom`, `ShowroomProduct`,
`ShowroomDraft`, `RoomTemplate`, `AuditEvent`.

## Storage And Asset Flow

Database rows store relative keys such as `models/product.glb`. Public
responses resolve these through the active storage provider.

**Local mode:**

```mermaid
sequenceDiagram
  participant F as Frontend
  participant B as Backend
  participant D as PostgreSQL
  participant L as backend/storage
  F->>B: GET product config
  B->>D: Read Product and Asset
  B-->>F: Config with /storage/... URL
  F->>B: GET /storage/models/...
  B-->>F: Static file
```

**R2 direct upload:**

```mermaid
sequenceDiagram
  participant A as Admin Browser
  participant B as Backend
  participant D as PostgreSQL
  participant R as R2
  A->>B: POST /api/admin/uploads
  B->>D: Reserve PENDING Asset and upload marker
  B-->>A: Presigned conditional PUT
  A->>R: PUT uploads/<unguessable-key>
  A->>B: POST /complete
  B->>R: HEAD and bounded Range validation
  B->>R: Copy valid object to final key; delete staged object
  B->>D: Persist READY or INVALID result
  B-->>A: Asset result
```

The Worker permits only public `GET`/`HEAD`/`OPTIONS`, blocks `uploads/`,
rejects unsafe paths, supports Range responses, and never lists the bucket.

## Showroom V2 Save And Publish Flow

PostgreSQL is authoritative for showroom configuration. Live showroom rows,
placements, per-placement overrides, complete working-copy snapshots, lifecycle
state, and `thumbnailAssetId` remain database data. R2 stores only binary
assets, including uploaded/captured thumbnails.

```mermaid
sequenceDiagram
  participant A as Admin Editor
  participant B as Backend
  participant D as PostgreSQL
  participant R as R2
  A->>B: PUT complete snapshot
  B->>D: Save live DRAFT or working-copy snapshot
  Note over A,R: Normal Save ends here; no R2 write
  A->>B: Reserve IMAGE upload
  B-->>A: Presigned staging PUT
  A->>R: PUT thumbnail bytes
  A->>B: Complete upload
  B->>R: Validate and promote IMAGE
  B->>D: Persist READY Asset
  A->>B: Save snapshot with thumbnailAssetId
  A->>B: Validate publish
  B->>D: Read snapshot and references
  A->>B: Publish working copy
  B->>D: Transaction: replace live fields/placements, set thumbnailAssetId, delete draft
```

The publish transaction is database-only. It begins after any thumbnail upload
has completed. A failed database publish leaves live data and the working copy
unchanged, but a newly READY unreferenced thumbnail may require conservative
manual cleanup.

See [ASSETS.md](./ASSETS.md) for validation rules, naming conventions, and
optimization guidelines.

## Authentication Flow

Admin authentication uses a single shared secret:

1. Operator enters the key in the Admin UI login screen.
2. Frontend stores it in browser `localStorage`.
3. Every `/api/admin/*` request sends `x-admin-api-key`.
4. Backend compares it with `ADMIN_API_KEY` env var.
5. Important mutation results are recorded with actor label `admin-api-key`.

**Limitations:** No individual users, roles, sessions, logout/revocation, or
rate limits. Audit records cannot distinguish individual operators. This is
suitable only for a small trusted staging group.

See [AI_DECISIONS.md](./AI_DECISIONS.md) for the decision rationale and the
pending production auth decision.

## Admin Flow

The Admin UI supports structured editors for products, variants, hotspots,
tours, environments, assets, R2 uploads, and Showroom V2 working copies.
Backend validation is authoritative. Product/default-environment actions enforce
READY assets; showroom publish also validates templates, thumbnails, products,
and supported override references.

See [ADMIN_DASHBOARD.md](./ADMIN_DASHBOARD.md) for routes, rules, and known gaps.

## Deployment Architecture

| Unit | Hosting | Notes |
| --- | --- | --- |
| Frontend | Vercel (SPA rewrite via `frontend/vercel.json`) | Static build of `frontend/dist` |
| Backend | Render (no blueprint in repo) | No compile step; `npm start` runs migrations then `node src/server.js` |
| PostgreSQL | Render managed | Connection via `DATABASE_URL` |
| Assets (local) | `backend/storage` on backend host | Not durable across instances |
| Assets (R2) | Cloudflare R2 bucket | Backend via S3 SDK; public reads via Worker |
| R2 public reads | Cloudflare Worker (`workers/asset-proxy`) | Read-only; blocks `uploads/` |
| CI | GitHub Actions | Verifies migrations, seed, tests, lint, build, smoke tests |

Actual Render/Vercel/R2 account configuration is **Unknown — requires user input**.
See [DEPLOYMENT.md](./DEPLOYMENT.md) for the full deployment and rollback procedure.

## Cross-Cutting Behavior

- Every request gets a unique request ID (`x-request-id` header and JSON error body).
- Prisma and storage errors are mapped to safe HTTP responses — stack traces never leak.
- Optional Sentry integration with sensitive-field redaction (`sendDefaultPii: false`).
- Graceful backend shutdown drains in-flight requests before exiting.
- Public list endpoints support bounded `limit`/`offset` pagination.
- API response shapes are validated at the frontend before use.
- Request cancellation/timeouts prevent stale responses from applying.
