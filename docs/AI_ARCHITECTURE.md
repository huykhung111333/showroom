# AI Architecture

Last audited: 2026-06-13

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

Entry: `frontend/src/main.jsx` -> `AppRoot`.

`AppRoot` is a lightweight path router:

- `/` and other non-matched paths: public website.
- `/showroom/:productId`: lazy-loaded 3D showroom.
- `/admin/*`: lazy-loaded Admin dashboard.
- Legacy `/?product=<id>` is rewritten client-side to `/showroom/<id>`.

The showroom fetches published products, product config, and environments. It
validates API response shapes before applying data. Failures fall back to a
complete local product/environment bundle rather than mixing partial API and
fallback records.

Zustand owns runtime showroom state. React Three Fiber renders the scene,
product, room, environment, hotspots, and camera behavior. DOM controls update
Zustand and URL query state.

## Backend

Entry: `backend/src/server.js`.

Layers:

- Express routes: public Products/Environments and authenticated Admin routes.
- Zod validation: strict request-body schemas.
- Lifecycle/services: publication rules, environment defaults, assets/uploads.
- Prisma: PostgreSQL access.
- Storage provider: local filesystem or R2 selected at process startup.
- Middleware: request IDs, Admin API key, allowlisted Admin mutation audit,
  error mapping, optional Sentry.

The backend runs directly from JavaScript source; there is no compile step.

## Database

PostgreSQL is canonical for product/configuration metadata and Asset records.
The current schema has Product, Environment, Asset, Hotspot, TourStep,
ProductColor, and ProductMaterial models. See `DATABASE.md`.

## Storage And Asset Flow

Database rows store relative keys such as `models/product.glb`. Public responses
resolve these through the active storage provider.

Local mode:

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

R2 direct upload:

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

The Worker permits only public GET/HEAD/OPTIONS, blocks `uploads/`, rejects
unsafe paths, supports Range responses, and never lists the bucket.

## Authentication Flow

Admin authentication is a single shared secret:

1. Operator enters the key in the Admin UI.
2. Frontend stores it in browser localStorage.
3. Every `/api/admin/*` request sends `x-admin-api-key`.
4. Backend compares it with `ADMIN_API_KEY`.
5. Important mutation results are recorded with actor label `admin-api-key`.

All Admin reads and mutations require the key. This is suitable only for a small
trusted staging group. There are no users, roles, sessions, logout revocation,
or rate limits. Audit records cannot distinguish individual operators.

## Admin Flow

The Admin UI supports structured editors for products, variants, hotspots,
tours, environments, assets, and R2 uploads. Backend validation remains
authoritative. Publish/default actions additionally enforce READY assets.

## Deployment Architecture

- Frontend: Vercel-compatible static SPA (`frontend/vercel.json`).
- Backend/PostgreSQL: repository docs describe Render, but no Render blueprint
  exists. Actual service configuration is **Unknown - requires user input**.
- Assets: local backend storage or Cloudflare R2.
- R2 public reads: Cloudflare Worker in `workers/asset-proxy`.
- CI: GitHub Actions verifies migrations, seed, tests, lint, build, and smoke
  tests.

## Cross-Cutting Behavior

- API request cancellation/timeouts and runtime response validation.
- Request ID included in backend error headers and JSON.
- Prisma/storage errors mapped to safe API responses.
- Optional Sentry with sensitive-field redaction.
- Graceful backend shutdown.
- Public list pagination and bounded asset validation.

