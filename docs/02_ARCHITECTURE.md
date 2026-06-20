# Architecture

Last consolidated: 2026-06-18.

## System Topology

```mermaid
flowchart LR
  Visitor --> Frontend
  Operator --> Frontend
  Frontend -->|Public and Admin JSON API| Backend
  Backend --> PostgreSQL
  Backend -->|local provider| LocalStorage[backend/storage]
  Backend -->|R2 provider: HEAD, Range, presign, copy, delete| R2
  Frontend -->|local assets| Backend
  Frontend -->|R2 assets| Worker[Cloudflare asset proxy]
  Worker --> R2
  Frontend -. optional .-> Sentry
  Backend -. optional .-> Sentry
```

## Frontend

Entry: `frontend/src/main.jsx` -> `AppRoot`.

Routes:

- `/`: public website.
- `/showroom/:productId`: V1 product showroom.
- `/showrooms`: public V2 showroom listing.
- `/showrooms/:id`: public V2 viewer.
- `/admin/showrooms/:id/edit`: full-screen V2 editor shell.
- `/admin/*`: Admin dashboard.
- Legacy `/?product=<id>` rewrites client-side to `/showroom/<id>`.

Frontend rules:

- Validate backend response shapes before applying them to Three.js state.
- Use complete local fallback bundles on public API failure; do not merge
  partial API data with fallback data.
- Keep V2 persisted data in API-shaped snapshots. `THREE.Scene` is only a
  render representation.
- Preserve `instanceLabel` as the canonical V2 placement label property; never
  reintroduce `label`.

## Backend

Entry: `backend/src/server.js`.

Layering:

| Layer | Responsibility |
| --- | --- |
| Express routes | Public and Admin API endpoints |
| Zod schemas | Strict body/query validation and unknown-key rejection |
| Services/lifecycle | Publish/default rules, snapshots, uploads, audit metadata |
| Prisma | PostgreSQL access |
| Storage providers | Local or R2 storage selected at startup |
| Middleware | Request IDs, CORS, rate limits, auth, audit, errors, monitoring |

Cross-cutting backend behavior:

- `x-request-id` is returned on every response and included in JSON errors.
- General API rate limit: 100 requests/minute.
- Admin API rate limit: 20 requests/minute.
- Rate limits are skipped in `NODE_ENV=test`.
- Error responses are sanitized; stack traces are not sent to clients.
- Optional Sentry uses sensitive-field redaction.
- Graceful shutdown drains the server and disconnects Prisma.

## Authentication And Authorization

Current Admin auth:

1. Operator submits username/password to `POST /api/admin/auth`.
2. Backend checks `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, and `JWT_SECRET`.
3. Password is verified with bcrypt.
4. Backend returns a JWT Bearer token with a 24h lifetime.
5. Frontend sends `Authorization: Bearer <token>` on Admin requests.

Legacy `x-admin-api-key` is test-only. It is accepted only when
`NODE_ENV=test`, and only to keep tests and migration verification simple.

Limitations:

- No per-action roles.
- No server-side session revocation.
- No MFA.
- JWT actor attribution is username-based but still a single configured admin
  account unless production identity is added.

## Database

Prisma schema: `backend/prisma/schema.prisma`.

Primary models:

- `Product`, `ProductColor`, `ProductMaterial`, `Hotspot`, `TourStep`
- `Environment`
- `Asset`
- `Showroom`, `ShowroomProduct`, `ShowroomDraft`, `RoomTemplate`
- `AuditEvent`

Important enums:

- `ProductStatus`: `DRAFT`, `PUBLISHED`, `ARCHIVED`
- `AssetKind`: `MODEL`, `HDR`, `IMAGE`, `OTHER`
- `AssetStatus`: `PENDING`, `READY`, `INVALID`, `MISSING`
- `ShowroomStatus`: `DRAFT`, `PUBLISHED`, `UNLISTED`, `ARCHIVED`
- `ShowroomSpaceType`: `INFINITE_STUDIO`, `BOUNDED_ROOM`, `TEMPLATE`

Important constraints:

- Asset keys are unique safe relative paths.
- One default Environment is allowed.
- Product material roughness/metalness are `0..1` or null.
- Tour step order is unique per Product.
- `ShowroomDraft.previewToken` is unique and has optional expiry.

## Asset And Storage Flow

Asset keys are relative paths such as `products/chair/models/model-v1.glb` or
`hdr/studio-v1.hdr`. Database rows do not store public asset domains.

Storage providers resolve public URLs at serialization time:

- `STORAGE_PROVIDER=local`: files under `backend/storage`, served by backend
  `/storage/*`.
- `STORAGE_PROVIDER=r2`: files in Cloudflare R2, public reads through the Worker.

Allowed public/upload prefixes are:

- `public/`
- `products/`
- `hdr/`
- `environments/` — HDR files mirroring the current R2 bucket layout
- `models/` — GLB files mirroring the current R2 bucket layout

The Worker serves only safe keys under those prefixes. It accepts only
`GET`, `HEAD`, and `OPTIONS`, supports Range/ETag/CORS headers, never lists the
bucket, and returns 404 for unknown or disallowed prefixes.

Direct upload flow:

1. Admin reserves a PENDING `Asset` through `POST /api/admin/uploads`.
2. Browser uploads bytes directly to R2 staging with a presigned conditional PUT.
3. Admin completes upload through `POST /api/admin/uploads/:assetId/complete`.
4. Backend validates metadata/header via bounded reads.
5. Valid objects are promoted to final key and marked `READY`; invalid staged
   objects are deleted and the Asset records the failure.

## Showroom V2 Save And Publish

Showroom V2 configuration is database-authoritative.

- Live data: `Showroom` plus `ShowroomProduct`.
- Working-copy data: `ShowroomDraft.snapshot`.
- Thumbnail data: `thumbnailAssetId` references a READY IMAGE Asset.

Normal editor Save writes PostgreSQL only. Thumbnail capture/upload is the only
V2 editor path that writes R2 binary data.

Publish workflow:

1. Validate complete snapshot shape and all references.
2. Validate Product status and READY model assets.
3. Validate room/template/thumbnail/override references.
4. In one Prisma transaction, replace live fields/placements, set lifecycle
   state, assign thumbnail if present, and delete the working copy.

If validation or transaction fails, live data and working copy remain unchanged.
A READY image created before a later database failure may remain unreferenced;
cleanup is manual and conservative.

## Public API Summary

Public:

- `GET /api/health`
- `GET /api/products`
- `GET /api/products/:id`
- `GET /api/products/:id/config`
- `GET /api/products/:id/colors`
- `GET /api/products/:id/materials`
- `GET /api/products/:id/hotspots`
- `GET /api/products/:id/tour-steps`
- `GET /api/environments`
- `GET /api/showrooms`
- `GET /api/showrooms/:id`

Admin:

- `POST /api/admin/auth`
- `/api/admin/products/*`
- `/api/admin/environments/*`
- `/api/admin/assets/*`
- `/api/admin/uploads/*`
- `/api/admin/audit-events`
- `/api/admin/showrooms/*`
- `/api/admin/room-templates/*`

Public showroom behavior:

- Public list returns only `PUBLISHED`.
- Direct ID can return `PUBLISHED` and `UNLISTED`.
- Valid `?preview=<token>` returns working-copy snapshot before live-status
  access rules.
- Expired preview token returns `410 Gone`.
- Preview responses include `Referrer-Policy: no-referrer`.

