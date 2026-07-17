# Architecture

Last consolidated: 2026-07-18.

## System Topology

```mermaid
flowchart LR
  Visitor --> Frontend
  Customer --> Frontend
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

- `/`: public Home/Landing (product + showroom CTAs, hero search, featured
  rails for both).
- `/products`: paginated public product catalog with server-side search,
  sorting, and shareable grid/list state (`?q=&sort=&view=&page=`).
- `/products/:id`: public Product Detail page (description, gallery,
  status; CTA into the 3D viewer).
- `/products/:id/view`: public V1 product 3D viewer.
- `/showroom/:productId`: legacy alias, redirects to `/products/:productId`
  preserving the query string.
- `/showrooms`: paginated public showroom catalog with server-side search,
  `spaceType` filtering, sorting, shareable grid/list state, detail links, and
  separate enter-viewer CTAs.
- `/showrooms/:id`: public Showroom Detail page (description, spaceType,
  linked-product list; CTA into the FPS viewer).
- `/showrooms/:id/enter`: public V2 FPS/guided-waypoints viewer.
- `/admin/showrooms/:id/edit`: full-screen V2 editor shell.
- `/admin/*`: Admin dashboard.
- `/account/*`: capability-gated CUSTOMER registration/login, profile/avatar,
  security/session management, favorites, recently viewed, and privacy controls.
  STAFF profile/security remain under `/admin/profile` and
  `/admin/profile/security`; the two auth surfaces reject the other account type.
- Legacy `/?product=<id>` rewrites client-side to `/products/<id>`,
  preserving any other query params.

Public-site routing uses `react-router`, mounted only inside the public
branch (`frontend/src/public/PublicWebsite.jsx`). `AppRoot.jsx`'s
admin-vs-public split and `AdminApp.jsx`'s own internal routing remain
hand-rolled and unaffected.

Frontend rules:

- Validate backend response shapes before applying them to Three.js state.
- Use complete local fallback bundles on public API failure; do not merge
  partial API data with fallback data.
- Keep V2 persisted data in API-shaped snapshots. `THREE.Scene` is only a
  render representation.
- Preserve `instanceLabel` as the canonical V2 placement label property; never
  reintroduce `label`.

### Admin Catalog Surfaces

Admin list-heavy screens use dense catalog patterns rather than marketing
layouts:

- Assets list real catalog objects from storage-backed `Asset` rows, including
  legacy/real `products/` assets. `OTHER` remains hidden from the web catalog.
- New Asset uploads generate flat storage keys under `models/`,
  `environments/`, or `images/`; the database stores safe relative keys and
  API serialization resolves public URLs.
- Environment rows are runtime lighting configurations linked to READY HDR
  Assets. The main edit flow selects only READY HDR source assets and surfaces
  backend `warnings`, `hdrReady`, and `hdrPublicUrl`.
- Audit events are read-only and optimized for high-density browsing: API
  pagination requests up to 100 rows and the frontend keeps filter controls
  outside the scrolling table region.
- Modal pages lock background scroll without global scrollbar gutters. Scrollbar
  reservation is local to real scroll containers such as modal bodies and dense
  tables.

### Product Visual Editor

Product editing uses a draft-first workflow:

- `ProductDraft.config` stores the editable product snapshot.
- `ProductDraft.revision` is a monotonic optimistic-concurrency counter
  (mirrors `ShowroomDraft.version`). `PATCH /admin/products/:id/draft` may send
  `baseRevision`; the write only lands if it still matches, otherwise `409`
  `DRAFT_REVISION_CONFLICT` (with `details.currentRevision`). The editor store
  seeds the revision on load, sends it on every autosave, and surfaces a
  conflict instead of clobbering a newer draft.
- The Zustand editor store autosaves draft changes after a debounce.
- Publish validation checks model assets, variants, hotspots, tours, and visual
  configuration before live records are updated.
- Color/material variant IDs remain stable so product defaults can reference
  the published `ProductColor` and `ProductMaterial` rows.
- Intro configuration is stored under `introConfig` and resolved through four
  presets: `dolly_in`, `arc_reveal`, `rise`, and `zoom_burst`.
- Intro playback is shared by editor preview and the public product viewer;
  user camera interaction interrupts playback.

#### Hotspot Schema V2

`frontend/src/canvas/hotspotSchema.js`'s `normalizeHotspot(raw)` is the single
place legacy top-level fields (`markerPosition`, `actionType`, string
`visibilityRule`, ...) are upgraded to the nested v2 shape in memory. New
fields do not require a Prisma migration: `Hotspot` (the relational table) is
a lossy write-projection used only for cross-entity references (tour step
`hotspotId`); `ProductPublishedConfig.configSnapshot` is the full-fidelity
source of truth the viewer actually reads, and it round-trips the entire
nested hotspot object verbatim.

- `marker.style` — shape/color/size/idle-animation, rendered by
  `HotspotPin.jsx` (a drei `<Html center occlude>` overlay shared by editor
  and viewer, not a 3D mesh) as CSS custom properties/variant classes.
- `marker.anchor` — a `mesh_surface` (faceIndex + local position/normal,
  re-resolved against the live mesh every load) or `floor` anchor.
  `selectFrontFacingHit` rejects raycast hits whose normal faces away from
  the camera, so placement never lands inside hollow/enclosed geometry.
  Move-mode (`HotspotPanel`'s Move action) re-runs the same raycast to
  re-anchor an existing hotspot.
- `focus` — `transitionPreset` (`smooth_orbit`/`dolly_in`/`fly_in`/`cut`,
  each a visibly distinct camera path) and `easingId`
  (`linear`/`smooth`/`ease_out`/`back`), resolved by
  `frontend/src/canvas/hotspotTransitions.js`'s `resolveTransition` and
  shared by the editor's `HotspotPreviewCamera` and the public viewer's
  `CameraFocusController` (previously two independent, drifting copies).
- `action.media` — `{ type: "image", assetKey, alt }`. `assetKey` is a safe
  relative path, never a public URL (validated both client-side,
  `hotspotMedia.js`, and server-side, `isSafeAssetKey` in
  `productDraftService.js`). `backend/src/lib/hotspotMedia.js`'s
  `resolveHotspotMediaUrls` resolves it to a servable URL at serialize
  time, the same way model/HDR/gallery keys already are. Video is data-model
  complete (`type: "video"` round-trips) but has no upload path: the only
  spare `AssetKind` is `OTHER`, which skips extension/content-type/header
  validation entirely, so wiring video through it would be a real upload
  validation regression, not a shortcut.
- `action.richBody` — short formatted text (`**bold**`, `*italic*`,
  `[text](url)`, `"- "` lists). `frontend/src/canvas/richBody.js` is safe by
  construction, not by sanitization: it never parses the input as HTML at
  all, only recognizing a closed set of inline-marker regexes; anything else
  (including a literal `<script>`) falls through unchanged as an inert text
  token. `RichBodyText.jsx` renders the resulting AST as plain React
  elements — `dangerouslySetInnerHTML` is never called anywhere in this
  path.
- `layerId` — a freeform string; a layer exists exactly as long as some
  hotspot references its id (no separate layer registry). The editor's
  "Layer" field offers a `<datalist>` of already-used names for reuse; the
  viewer derives the distinct set (`hotspotLayers.js`'s `listHotspotLayers`)
  and renders a toggle per layer in the left controls panel.
- `visibilityRule` — `{ mode: "always"|"variant"|"tour_step"|"distance", ... }`.
  `frontend/src/canvas/hotspotVisibility.js`'s `isHotspotVisible` evaluates
  `variant`/`tour_step` live against the viewer's active color/material/tour
  step. `distance` fades the marker's opacity by live camera distance
  (`hotspotDistanceFade.js`'s `computeHotspotFadeOpacity`, fully opaque out
  to 70% of `maxDistance` then linear to 0); `HotspotPin` writes the opacity
  straight to the marker's DOM node inside a per-frame `useFrame` callback
  via a ref, never through React state, so orbiting the camera never
  re-renders React.
- Per-hotspot click analytics (`HotspotClickCount`, see § Database) is
  intentionally not part of the hotspot schema itself — it is keyed by
  `(productId, hotspotId)` in its own table, independent of publish/draft
  snapshotting.

**Known gotcha** (see `docs/03_CURRENT_STATE.md` § Current Risks): the
public/preview viewer's response validator
(`frontend/src/api/responseValidation.js`, `validateHotspot()`) has its own
hand-written field whitelist, separate from the backend response shape. Any
new top-level hotspot field must be added there too or it is silently
dropped before reaching the viewer, even though it round-trips correctly
everywhere else. `marker`/`focus`/`action` pass through as opaque objects and
are unaffected; `layerId` and `visibilityRule` were missed once already.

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
- `helmet` sets baseline security headers on every response.
  `contentSecurityPolicy` is disabled (this API serves JSON almost
  exclusively; the SPA is hosted separately on Vercel, so a document-oriented
  CSP has no real target here yet). `crossOriginResourcePolicy` is set to
  `cross-origin` so `/storage/*` (`STORAGE_PROVIDER=local`) stays fetchable by
  the separately-hosted frontend; helmet's `same-origin` default would
  otherwise silently block those cross-origin asset loads.
- Structured request/server logging via `pino`/`pino-http`
  (`backend/src/lib/logger.js`, `backend/src/middleware/requestLogger.js`),
  correlated to `x-request-id` via `genReqId`. Cookies, CSRF/admin-API-key
  headers, and `Set-Cookie` responses are redacted; the `preview` query param
  used by draft/showroom preview links is stripped from logged URLs so
  preview tokens never land in logs. Level is `LOG_LEVEL`, defaulting to
  `silent` under `NODE_ENV=test`.
- General API rate limit: 180 requests/minute by default (`API_RATE_LIMIT_PER_MINUTE`).
- Admin API rate limit: 60 requests/minute by default (`ADMIN_RATE_LIMIT_PER_MINUTE`).
- Rate limits are skipped in `NODE_ENV=test`.
- Error responses are sanitized; stack traces are not sent to clients.
- Optional Sentry uses sensitive-field redaction.
- Graceful shutdown drains the server and disconnects Prisma.

## Authentication And Authorization

Current STAFF and CUSTOMER auth:

1. Operator submits username/password to `POST /api/admin/auth/login`.
2. Backend verifies the account password with bcrypt and applies login
   throttling/lockout.
3. Backend creates a revocable server-side `Session`, sets an httpOnly session
   cookie, and returns the sanitized `/me` payload plus a CSRF token.
4. Frontend sends credentialed Admin requests; unsafe methods echo
   `X-CSRF-Token`.
5. `GET /api/admin/auth/me` is the source of truth for roles, organization,
   permissions, and refreshed CSRF token.

CUSTOMER uses the same opaque hashed `Session` and cookie/CSRF primitives through
`/api/account/auth/*`, but never receives Admin permissions. Strict middleware
boundaries return 403 for STAFF on CUSTOMER auth/library routes and for CUSTOMER
on every Admin router. `/api/profile/*` is the shared owner-only profile,
avatar, password, and session surface. Anonymous `/api/account/capabilities`
returns only five booleans and never grants authorization.

Legacy `x-admin-api-key` is test-only. It is accepted only when
`NODE_ENV=test`, and only to keep tests and migration verification simple.

Limitations:

- No MFA.
- Production identity provider, MFA, and broad operator onboarding are still
  pending operations/product decisions.

## Database

Prisma schema: `backend/prisma/schema.prisma`.

Primary models:

- `Product`, `ProductColor`, `ProductMaterial`, `Hotspot`, `HotspotClickCount`, `TourStep`, `ProductPreset`
- `Environment`
- `Asset`, `AssetPreviewJob`
- `ProductDraft`, `ProductPublishedConfig`
- `Showroom`, `ShowroomPlacement`, `ShowroomDraft`, `ShowroomPublishedConfig`, `ShowroomTemplate`
- `AuditEvent`
- `User`, `Organization`, `OrganizationMembership`, `SystemRoleAssignment`, `Session`,
  `LoginAttempt` — account/auth model, see `docs/08_ACCOUNT_SYSTEM_SPEC.md`
- `PublishReview` — org publish-approval workflow, see
  `docs/10_PUBLISH_APPROVAL_SPEC.md`

The additive customer models are `UserProfile`, `ProfileAvatarUpload`,
`ProductFavorite`, `ShowroomFavorite`, `ProductViewHistory`, and
`ShowroomViewHistory`; all are owner-scoped (see
`docs/16_USER_PROFILE_SYSTEM_SPEC.md`).

Important enums:

- `ProductStatus`: `DRAFT`, `PUBLISHED`, `ARCHIVED`
- `AssetKind`: `MODEL`, `HDR`, `IMAGE`, `OTHER`
- `AssetStatus`: `PENDING`, `READY`, `INVALID`, `MISSING`
- `AssetVisibility`: `SYSTEM`, `ORGANIZATION`
- `AssetPreviewJobStatus`: `PENDING`, `PROCESSING`, `READY`, `FAILED`
- `EnvironmentStatus`: `DRAFT`, `PUBLIC`, `ARCHIVED`
- `ShowroomStatus`: `DRAFT`, `PUBLISHED`, `UNLISTED`, `ARCHIVED`
- `ShowroomSpaceType`: `INFINITE_STUDIO`, `BOUNDED_ROOM`, `TEMPLATE`
- `UserStatus`: `ACTIVE`, `LOCKED`, `DISABLED`, `PENDING_PASSWORD_CHANGE` (last
  value defined but not yet enforced anywhere — see `docs/07_KNOWN_ISSUES.md`)
- `OrganizationStatus`: `ACTIVE`, `DISABLED`
- `PublishPolicy`: `DIRECT`, `REQUIRE_APPROVAL`
- `SystemRole`: `SYSTEM_ADMIN`, `SYSTEM_EDITOR`
- `OrgRole`: `ORG_ADMIN`, `ORG_EDITOR`, `ORG_VIEWER`
- `PublishReviewStatus`: `SUBMITTED`, `REJECTED`, `CANCELED`, `STALE`, `PUBLISHED`

Important constraints:

- Asset keys are unique safe relative paths.
- One default Environment is allowed; admin flows keep the default environment
  `PUBLIC` because it is the runtime fallback.
- Product material roughness/metalness are `0..1` or null.
- Tour step order is unique per Product.
- `ShowroomDraft.previewToken` is unique and has optional expiry.
- `OrganizationMembership` is `@@unique([userId, organizationId])`; a user
  belongs to at most one organization, enforced in application logic (not a
  hard DB unique on `userId`) so multi-org membership can be added later with
  zero migration.
- `PublishReview` allows at most one `SUBMITTED` row per `(targetType,
  targetId)`, enforced by a partial unique index (migration
  `20260709130000_add_publish_review_active_constraint`), backed up by an
  application-level pre-check.

## Asset And Storage Flow

Asset keys are safe relative paths such as `models/chair.glb`,
`environments/studio-v1.hdr`, or `images/hero.png`. Database rows do not store
public asset domains.

Storage providers resolve public URLs at serialization time:

- `STORAGE_PROVIDER=local`: files under `backend/storage`, served by backend
  `/storage/*`.
- `STORAGE_PROVIDER=r2`: files in Cloudflare R2, public reads through the Worker.

Allowed public/upload prefixes are:

- `public/`
- `images/` — uploaded IMAGE assets in the current R2 bucket layout
- `products/`
- `hdr/`
- `environments/` — HDR files mirroring the current R2 bucket layout
- `models/` — GLB files mirroring the current R2 bucket layout

The Worker serves only safe keys under those prefixes. It accepts only
`GET`, `HEAD`, and `OPTIONS`, supports Range/ETag/CORS headers, never lists the
bucket, and returns 404 for unknown or disallowed prefixes.

Profile avatars are a separate private user-content lifecycle. PostgreSQL stores
only `user-content/...` relative keys, never public or signed URLs. R2 mode uses
private presigned reads; local mode uses authenticated
`/api/profile/avatar-content`. Avatars are validated and re-encoded to WebP,
are not `Asset` rows, and are never exposed through the public Worker.

Direct upload flow:

1. Admin reserves a PENDING `Asset` through `POST /api/admin/uploads`.
2. Browser uploads bytes directly to R2 staging with a presigned conditional PUT.
3. Admin completes upload through `POST /api/admin/uploads/:assetId/complete`.
4. Backend validates metadata/header via bounded reads.
5. Valid objects are promoted to final key and marked `READY`; invalid staged
   objects are deleted and the Asset records the failure.

Admin-generated upload keys are flat by kind:

- MODEL: `models/<safe-stem>-<short-id>.glb|.gltf`
- HDR: `environments/<safe-stem>-<short-id>.hdr`
- IMAGE: `images/<safe-stem>-<short-id>.<ext>`

Manual preview image uploads also create IMAGE Assets under `images/`.

Advisory duplicate detection:

- On complete, the response carries an additive `duplicateCandidates` array
  (empty when none): other `READY` assets that share the same content
  fingerprint within the **same** ownership scope. The fingerprint is the R2
  `ETag` captured into `Asset.metadata.etag` at validation time (a reliable
  signal for the direct single-PUT uploads used here, guarded by `sizeBytes`
  equality) — it is advisory, not a cryptographic checksum, and never proof of
  exact equality. The `checksum` column stays unused (opt-in R2 checksum headers
  are not requested at upload).
- `GET /api/admin/assets/duplicates` scans the library for groups of assets
  sharing `(kind, sizeBytes, etag)`. It is read-only, capped/paginated
  (`take: limit + 1`, reporting `scannedCount`/`truncated`), and returns
  members as `{ id, key, createdAt }` only.
- Matching is **exact organization ownership** (null↔null for system-owned, or
  the exact `organizationId`), deliberately not reusing `resourceScopeWhere`,
  so a duplicate is never surfaced or reused across a tenant boundary.
- Behavior is advisory only: nothing is auto-deleted or auto-reused; the gallery
  upload UI shows a "may be a duplicate" notice and keeps the upload.

Preview generation flow:

1. When a `MODEL` or `HDR` Asset reaches `READY`, backend upserts a
   `PRIMARY_PREVIEW` `AssetPreviewJob` in `PENDING`.
2. A separate preview worker polls and atomically claims `PENDING` jobs.
3. The worker renders the source asset to a PNG, writes it under
   `public/previews/...`, and validates/creates an `IMAGE` Asset for the output.
4. The job is marked `READY` with `outputImageAssetId`, or `FAILED` with a
   sanitized error payload.
5. Source Asset admin responses expose `previewStatus`, `previewImage`, and
   related timestamps through the current preview job.

## Showroom V2 Save And Publish

Showroom V2 configuration is database-authoritative.

- Live data: `Showroom` plus `ShowroomProduct`.
- Working-copy data: `ShowroomDraft.configSnapshot`.

Showroom V2 has no thumbnail capture/upload feature and `Showroom` has no
`thumbnailAssetId` column (only `Product` and `ShowroomTemplate` carry one). All
editor Save/Publish work writes PostgreSQL only; the V2 editor never writes R2
binary data.

Publish workflow (`validateShowroomDraftForPublish` then `publishShowroomDraft`):

1. Validate complete snapshot shape and all references (name/slug, room,
   navigation/waypoints, ceiling lights, spawn point).
2. Validate Product status and READY model assets for each placement.
3. Validate room/template references and the selected HDR environment (must be
   PUBLIC with a READY HDR asset).
4. In one Prisma transaction, replace live fields/placements, set lifecycle
   state, and upsert `ShowroomPublishedConfig`.

The working copy (`ShowroomDraft`) is retained after publish, not deleted, so the
draft snapshot equals the published snapshot immediately after publish and the
editor can keep working. Lifecycle changes after publish (unpublish/unlist/
archive/restore) go through `POST /api/admin/showrooms/:id/status`, which enforces
an allow-list of transitions and guarantees an editable draft on restore-to-draft.

If validation or the transaction fails, live data and the working copy remain
unchanged.

## Public API Summary

Public:

- `GET /api/health`
- `GET /api/products` — `{ data, total, limit, offset }`; allowlisted `q`,
  `sort`, `limit`, and `offset` query parameters.
- `GET /api/products/:id`
- `GET /api/products/:id/config`
- `GET /api/products/:id/colors`
- `GET /api/products/:id/materials`
- `GET /api/products/:id/hotspots`
- `POST /api/products/:id/hotspots/:hotspotId/click` — count-only click
  analytics (no PII); registered ahead of this router's admin-auth gate
  rather than special-casing the shared auth middleware. Always 204, even
  for an unknown/unpublished product id, so it can never be used to probe
  which products exist or their publish state.
- `GET /api/products/:id/tour-steps`
- `GET /api/environments`
- `GET /api/showrooms` — `{ data, total, limit, offset }`; allowlisted `q`,
  `sort`, `type`, `limit`, and `offset` query parameters.
- `GET /api/showrooms/:id`

Admin:

- `POST /api/admin/auth/login`
- `POST /api/admin/auth/logout`
- `POST /api/admin/auth/logout-all`
- `GET /api/admin/auth/me`
- `/api/admin/organizations/*` (`system.organizations.manage` only)
- `/api/admin/users/*` (`system.users.manage` or `org.users.manage`)
- `/api/admin/products/*`
- `/api/admin/product-presets/*`
- `/api/admin/environments/*`
- `/api/admin/assets/*`
- `/api/admin/uploads/*`
- `/api/admin/showrooms/*`
- `/api/admin/showroom-templates/*`
- `/api/admin/audit-events`
- `/api/admin/publish-reviews/*` — plus `/api/admin/{products,showrooms}/:id/reviews*`,
  see `docs/10_PUBLISH_APPROVAL_SPEC.md`

Every route above (including reads) requires a valid session actor;
`requireAdminApiKeyForAllMethods` resolves the session cookie first, falling
back to the test-only `x-admin-api-key` only under `NODE_ENV=test`. List and
detail queries are scoped by `req.actor` via `resourceScopeWhere`/
`canAccessResource` (`docs/08_ACCOUNT_SYSTEM_SPEC.md`).

Public showroom behavior:

- Public list returns only `PUBLISHED`.
- Direct ID can return `PUBLISHED` and `UNLISTED`.
- Valid `?preview=<token>` returns working-copy snapshot before live-status
  access rules.
- Invalid or expired preview tokens both return `404` (Product and Showroom
  alike), so a response never distinguishes a missing resource from a
  wrong/expired token. Draft tokens are minted with a TTL
  (`PREVIEW_TOKEN_TTL_DAYS`, default 7) and a null expiry is treated as
  expired (fail-closed).
- `POST /admin/{products,showrooms}/:id/preview/rotate` mints a fresh token +
  expiry, invalidating any previously shared preview URL (audited, token never
  logged).
- Preview responses include `Referrer-Policy: no-referrer`.
