# Project

Last verified: 2026-10-15, using local checks, anonymous production requests,
an isolated browser, VPS/GitHub inspection and operational recovery. An
authenticated Admin GLB upload reached READY after clock recovery. Local and
downloaded off-site backup restore drills passed. The approved public homepage
was released and verified in a production browser. Authenticated Customer
transactions were not rerun; the application-wide release gate and remote CI
failed on existing backend dependency advisories (see `ROADMAP.md`).

## Product and components

Showroom provides public product experiences, multi-product 3D spaces, and a
desktop Admin workspace for content and operations.

| Unit | Technology | Responsibility |
| --- | --- | --- |
| `frontend/` | React, Vite, React Three Fiber | Public site, viewers, account UI, Admin and 3D editors |
| `backend/` | Express, Prisma, PostgreSQL | APIs, auth, validation, publishing, assets and audit |
| `workers/asset-proxy/` | Cloudflare Worker, R2 | Allowlisted public asset reads with Range support |

Production uses Docker Compose on the Ubuntu VPS at `vuherastudio.cloud`:
host Nginx is the only public application entry point, while the frontend and
API bind to `127.0.0.1:8080` and `127.0.0.1:4000`. PostgreSQL 17 has a named
persistent volume and no host port. The preview worker shares the private
Compose network. Cloudflare proxies the apex and `www`; Nginx redirects `www`
to the apex and terminates a Let's Encrypt origin certificate.

Public routes include `/`, `/products`, `/products/:id`, product 3D viewing,
`/showrooms`, showroom detail/entry, and capability-gated `/account` routes.
Admin routes live under `/admin`; Product and Showroom editors are desktop 3D
workspaces rather than mobile CRUD screens.

The active production source/frontend release is
`release-homepage-20261015-23eb2997` (source commit `23eb2997`), confirmed by
the `current` symlink, release marker, frontend image and public HTML. It adds
the approved editorial homepage, controllable showroom image carousel, discovery
sections, account entry and full footer. Missing product images stay contained
inside their card, and the journey link scrolls to its section.
API, PostgreSQL, preview worker and staging container IDs were preserved; API
and preview-worker images remain from
`release-notes-toolbar-fix-20260925T001700Z-871d4711`. No migrations or seed
commands ran. Inherited image IDs are recorded alongside the release marker.
Frontend health and API readiness return 200. The production homepage renders
the new design without JavaScript errors or an initial 3D canvas. The public
catalog returns 7 Products and 3 Showrooms; these are public totals, not a
complete DB inventory.

Frontend verification passed: lint, vi/en namespace parity, 1,028 unit tests,
107 component tests, build and bundle budgets (246.9 KB gzip public catalog,
214.8 KiB initial public JavaScript). The 22 public-route/title browser checks
passed, followed by a focused regression check for the native journey anchor
and a product with no thumbnail. The full release gate remains red on the
unchanged backend `proxy-addr` and `sharp` advisories; this frontend-only
deployment does not claim application-wide release acceptance.

All seven Customer capabilities are enabled in production, including Google,
Community and avatar. This is deployed configuration, not proof of successful
authenticated transactions. The isolated staging API is healthy on VPS loopback
port 4100 and returns all seven capabilities false. Production API/frontend and
preview-worker containers are healthy. The uptime runner is online and completed
two scheduled health jobs after recovery. VPS time is corrected and maintained
by certificate-verified HTTPS time synchronization because NTP requests receive
no response on the upstream network. The backup service now completes local
dump, encrypted off-site upload and retention; local and downloaded/decrypted
off-site restores each verified 64 public tables in disposable databases.
See `OPERATIONS.md` for the configuration and `ROADMAP.md` for remaining
acceptance evidence.

Admin direct uploads are working after the clock correction: isolated Chromium
received R2 PUT 200, upload completion 200/COMPLETED and a READY model Asset,
with no CSP violations. A signature issued 38 hours in the past reproduced R2
403 `ExpiredRequest` without CORS response headers; a fresh signed read and PUT
preflight succeeded. The three failed `GIAPHONG5.glb` sessions predate recovery;
the customer's original file has not been retried. A 472-byte unlinked diagnostic
model named `ops-upload-verification-20261015` remains in the Admin library under
the existing guarded cleanup policy.

## Current implementation

Implemented and covered in the current checkout:

- Public product/showroom catalogs with server-side search, filters, sorting,
  pagination, URL state, loading/error/empty states, and lazy-loaded viewers.
  Published product cards also expose bounded `catalogMetadata` (category,
  material, variant count, engagement figures and presentation update time)
  from the Product record; it is catalog content, not a viewer configuration.
  The production manifest gate verifies that catalog/list/detail routes exclude
  Three/R3F/Drei from their static graph and that Product and Showroom viewers
  remain separate dynamic chunks.
  Public showroom lists return only the dedicated card projection (identity,
  description, space type, thumbnail, placement count, publish time and at
  most two gallery images). Gallery entries are resolved only from the
  published snapshot and only when their Assets are READY IMAGE records; their
  public shape is `{ id, url, altText }`, never an asset key or other internal
  metadata. Placements and published scene snapshots remain detail-only. The
  list uses bounded card, published-gallery JSON projection, gallery-asset and count queries, and its 12-card
  contract is tested below 50 KB with representative 200/500-placement scenes.
- Product Visual Editor with draft autosave, optimistic revision conflicts,
  validation, publish/revert/duplicate, variants, gallery, hotspot schema v2,
  ordered hotspot navigation, required intro animation, preview tokens, and click counts.
  Product editor and all Product viewer modes share one camera-motion owner and
  one Product scene lifecycle controller (`useProductSceneLifecycle`), mounted
  above Canvas/Suspense so a hung Model or HDR request cannot suspend it. Model
  is fatal (failed, in-place retry, no reload); HDR/renderer failures degrade
  to the internal studio environment and the scene stays interactive. Every
  resource event is generation- and attempt-scoped so late/stale callbacks and
  rapid model/HDR switching cannot resurrect a superseded attempt.
- Showroom V2 editor/viewer with placements, transforms, undo/redo, working-copy
  publishing, revision-safe review/publish, bounded saved-draft history and
  restore, room types, environment/lighting, configurable guided-waypoint
  markers and camera direction, IMAGE placements, local GLB imports, lifecycle
  transitions, scale validation, and active-render telemetry. Editor asset search
  is server-paged; placement begins at the current view; keyboard commands,
  snapping, multi-select and batch layout are available in the desktop workspace.
  Its in-place visitor preview renders the unsaved local draft without writing it
  and restores the author camera/tool state on exit; the separate token preview
  remains the shareable server-backed path. Privacy-safe editor funnel events
  use only closed-vocabulary outcomes and never include showroom IDs, asset
  names/keys, URLs, free text, or user content.
  The public viewer exposes linked products through pointer/reticle targeting,
  `E`/`Enter`, and an accessible product-list dialog. Product detail uses a
  native modal dialog with loading/error/retry states, focus restoration, and
  URL state through `?product=<placement-id>` so browser Back closes the modal
  before leaving the showroom. Background scene rendering and interaction pause
  while a product surface is open.
  The Look workspace offers Studio, Gallery and Immersive presets that apply
  room finish, environment presentation and base lighting as one undoable
  draft change. The selected HDR catalog asset is deliberately preserved; the
  active preset is derived from draft values and reports `Customized` after a
  manual override, without adding UI state to the snapshot.
  The editor composition page stays below 900 lines; draft orchestration,
  bootstrap, scene state/resources/canvas, selection, navigation, lighting,
  placement, camera preview, workspace preferences and exit guards have
  dedicated capability boundaries. These modules keep ephemeral workspace state
  outside persisted snapshots and never write camera state per frame.
- Admin Operations Console with light/dark theme, desktop gate, shared list/form
  primitives, URL-backed server queries, triage overview, audit, users,
  organizations, assets, environments, products, showrooms, and reviews.
  Product, Showroom, Environment and Asset list endpoints share the bounded
  `{ data, total, limit, offset }` envelope even for picker callers; list URLs
  use common query state (`q`, `status`, `sort`, `order`, `limit`, `offset`,
  `view`) plus resource filters. Legacy Environment `defaultState`/`edit`
  links are normalized in the SPA to `isDefault` and `modal`/`item`.
- STAFF authentication through bcrypt, opaque server sessions, httpOnly cookies,
  CSRF, login limits, forced temporary-password change, system/org roles,
  tenant scoping, session revocation, and per-user audit attribution.
- Publish approval for organization-owned Product and Showroom content, including
  submit, stale detection, approve/reject/cancel, and controlled override.
- CUSTOMER registration/login and shared profile, private avatar lifecycle,
  password/session security, favorites, recent history, and privacy controls.
  Avatar normalization writes to a server-only random final key using
  no-clobber and byte-for-byte readback; it never promotes from a key that a
  still-live client capability can overwrite. Staging cleanup waits for upload
  expiry plus five minutes of grace. Provider capability expiry is persisted at
  signing completion. Processing uses a fenced claim; abandoned final cleanup
  requires the stored SHA-256 and a fresh no-profile-reference check.
  Staging uses its own private R2 bucket and least-privilege credential; direct
  avatar upload and signed-read behavior have been verified there. The R2
  adapter remains delete-disabled because provider DeleteObject has no
  conditional generation contract; queued cleanup is evidence for the future
  controlled freeze executor, not permission for HEAD/GET-to-delete.
  Seven feature flags default to false in code; production currently enables
  all seven. Avatar cleanup/rollback evidence remains outstanding despite that
  exposure; a capability response does not establish cleanup safety.
- Community V1 has an additive data model and a default-false server API for
  public, cursor-paged Product reviews and Showroom comments. It accepts
  normalized bounded plain text only from email-verified Customers with CSRF,
  owner-only edit/delete, per-user/IP limits, and PUBLISHED-target checks;
  public responses contain only content IDs, display names, timestamps and
  review ratings/bodies. Verified Customers may submit one reason-coded
  report per published target under separate per-user/IP limits;
  `SYSTEM_ADMIN` has paginated review/comment/report operations and closed-
  vocabulary moderation with bounded audit events. Account export includes
  the Customer's own Community content/status; closure atomically erases
  authored bodies and ratings and marks the rows `DELETED_BY_AUTHOR`, while
  reports/moderation/audit remain under retention. Customer activity,
  contribution/report and System Admin moderation UI are implemented.
  Production enables Community, and sampled public review/comment reads return
  200; authenticated writes, moderation and real-email delivery still require
  current end-to-end evidence.
- Google Customer sign-in has an additive, default-false implementation behind
  `CUSTOMER_GOOGLE_AUTH_ENABLED`. It uses the backend authorization-code flow
  with state, nonce and S256 PKCE, a signed httpOnly transaction cookie and
  one-time database state consumption. Google ID tokens are verified through
  Google's official Node library before an opaque Showroom session is minted.
  `AccountIdentity` keys the provider's immutable subject, never email; a new
  Google subject cannot silently link to an existing email/password account.
  A Customer may explicitly link Google only from their authenticated Security
  page after reconfirming their local password; callback completion must still
  bind to that exact opaque server session. Google-only closure initiates a short-lived
  provider reauthentication request with essential `auth_time`, verifies it is
  fresh, then deletes raw `AccountIdentity` subjects explicitly, creates an
  versioned HMAC-only 90-day tombstone and revokes all sessions. Account closure
  atomically changes database-held personal data; an avatar object is queued
  for retryable storage cleanup only after that commit. The identity FK is
  restrictive so a future hard delete cannot choose this retention policy by
  cascade. Expired tombstones and used/expired OAuth transactions have explicit
  dry-run/execute cleanup commands. Tombstone secret rotation retains the
  immediately previous key version until its final tombstone has expired.
  No Google access or refresh token is stored. The production migration and
  separate server-only local/production web-client configurations are in place;
  production currently enables the capability. Fresh end-to-end callback,
  linking and closure evidence remains outstanding after the VPS clock repair.
- Email verification and password reset/recovery (ACC-002, ACC-003): single-use
  hashed tokens (`AccountToken`), a pluggable `EMAIL_PROVIDER` adapter
  (`log` for local-only development or Resend with a verified sender domain),
  and enumeration-safe registration/recovery
  responses that never reveal whether an email is already registered.
  Gated by the same `customerRegistrationEnabled` flag as registration.
- Data export and account closure (ACC-004): `GET /api/profile/export`
  returns the account's own identity/preferences/favorites/history and
  authored Community content/status as JSON;
  `POST /api/profile/close` requires re-entering the current password,
  purges favorites/view history/avatar, revokes every session, and
  anonymizes the User row (soft delete — status `DISABLED`, email freed for
  reuse) rather than removing it, so the audit trail's point-in-time actor
  snapshot survives closure unchanged. Closure clears authored Community
  bodies/ratings and retains their deletion state, reports and moderation
  metadata. Closing one account never deletes a Product/Showroom it referenced.
- Asset lifecycle with safe relative keys, local/R2 providers, idempotent
  `AssetUploadSession` staging, validation-before-Asset creation, asynchronous
  MODEL/HDR preview jobs, cleanup/audit scripts, and a public Worker allowlist.
  Asset records also track whether the visitor-facing public origin has been
  verified; this is independent from private storage validation.
  Preview Worker V2 is enabled only after its reviewed production canary. It adds
  content-addressed 1024px WebP outputs, SHA-256 fingerprints for MODEL and
  HDR, Postgres `pg-boss` execution queues, generation/attempt fencing and
  private-storage workspaces. V3 also persists a versioned, bounded render
  profile (camera direction and studio backdrop) and includes its fingerprint
  in the output key; the default auto profile frames bounds and selects a
  contrast-aware backdrop. The Admin regeneration API may select only those
  bounded presets, never a visitor camera or arbitrary rendering code. The
  reviewed production canary, migration and queue setup completed on
  2026-08-28; `OPERATIONS.md` records the remaining 30-day soak/P95 evidence
  before declaring an SLO.
  Product, Environment and Showroom responses expose an additive `visual`
  provenance object while retaining `thumbnailUrl` for compatibility. Manual
  thumbnails and gallery images always win. A fenced `ShowroomPreviewJob`
  captures a published scene only behind `SHOWROOM_PREVIEW_ENABLED=false` by
  default. Its worker intentionally renders at most two ordered model placements
  without shadow maps and auto-frames those models instead of reusing the
  visitor camera, so a dense or off-camera scene cannot monopolize or blank the
  single headless card renderer. Its optional Compose worker profile and backfill
  command require the explicit rollout sequence in OPERATIONS. The isolated VPS
  staging stack completed a one-item cover backfill on 2026-09-05 and generated
  a 1280×720 WebP with an audit event; production remains explicitly disabled.
- Vietnamese and English frontend UI. Operator-authored content is stored and
  displayed unchanged.

Git branch/worktree state is intentionally not recorded here because it changes
per checkout. Local completion must not be described as pushed, staged, or
deployed without separate evidence.

## Architecture contracts

### Authentication and authorization

- STAFF uses `/api/admin/auth/*`; CUSTOMER uses `/api/account/auth/*`.
- Both use the same opaque hashed `Session` and cookie/CSRF primitives but have
  strict account-type boundaries. `/api/profile/*` is owner-only shared logic.
- `GET /api/admin/auth/me` is the Admin source of truth for identity,
  organization, permissions, status, and CSRF.
- `x-admin-api-key` is accepted only in tests.
- Organization actors may use their own resources and permitted shared/system
  resources but cannot mutate another organization's resources.
- CUSTOMER registration (`POST /api/account/auth/register`) never mints a
  session and always responds with the same generic message, whether the
  email was new or already registered — it notifies the existing owner
  instead of creating a duplicate or leaking which case ran. Login is not
  gated on email verification. `verify-email`/`resend-verification`/
  `forgot-password`/`reset-password` use single-use, hashed, expiring
  `AccountToken` rows (mirroring `Session.tokenHash`); a successful password
  reset revokes every existing session for that user.

### Content and publishing

- Product and showroom scene collections require stable unique identities before
  publish. Product hotspots/tour steps retain their `localId` contract; showroom
  placements accept legacy `localId` but new editor records use `id`. Published
  placement row IDs are deterministic per showroom so republishing is stable
  without creating cross-showroom primary-key collisions.
- Draft snapshots are canonical working state. Published snapshots are canonical
  public state. Relational fields are query/index projections synchronized by
  the publish path. Product admin lists additionally use dedicated
  `ProductDraft` name/description projections, so draft search and sorting stay
  accurate without changing public Product metadata before publish.
- Product drafts use optimistic `revision`; stale saves return
  `409 DRAFT_REVISION_CONFLICT`.
- Product snapshot schema v7 adds `experience` beside `orbit` and
  `showcase`. An Experience snapshot persists only a tagged room
  `roomAssetId` and the product transform
  (`position`, radians `rotation`, `scale`, `groundingMode`) and `cameraSafety`; it never persists a room
  public URL or copied Asset data. The room must be a tenant-accessible,
  READY `MODEL` tagged `PRODUCT_EXPERIENCE_ROOM`. Admin and public reads
  resolve the current URL transiently. Publish validates readiness, tag,
  access and public availability. Public serialization falls back to Orbit if
  the room can no longer be resolved; the client also falls back on a room
  loading error or timeout while leaving the product usable. Legacy
  `roomSkinId` is discarded on read and resolves to Orbit. The historic
  room-skin aggregate table is retained until a separately approved retention
  migration. The Product Environment continues to persist catalog
  identity/options only, never HDR or public URLs. Older Product drafts and
  published configs are read-upgraded and can be converged with
  `npm run config-snapshot:backfill` using the normal dry-run then explicit
  apply procedure.
- Product snapshot schema v9 adds `backgroundConfig`. `solid` stores one
  validated HEX color, renders it for the visible backdrop, and hides both
  floor and grid as well as the HDR backdrop. The selected HDR remains an
  invisible lighting/reflection source; Experience rooms keep control of their
  own visible environment. `legacy` preserves the pre-v9 behavior for existing
  Products.
- `experienceConfig.cameraSafety` defaults to `auto`, which samples opaque room
  geometry at runtime to constrain the safe orbit arc. Authors may choose
  unrestricted rotation (`free`) or degree bounds around the home view
  (`custom`). The editor and public viewer share a two-sided opaque-mesh
  camera guard that clamps before a wall; transparent meshes stay non-blocking
  and room meshes remain pointer-transparent for product/hotspot selection.
- Publish validates complete configuration, tenant-scoped references, required
  READY assets, and domain-specific constraints before writing public state.
- Showroom lifecycle mutations use the status endpoint; publication always uses
  the validated publish/review path.
- Showroom snapshot schema v5 keeps `lightingConfig.renderProfile`, the v3
  daylight/post-processing defaults and `lightingConfig.localLights`, plus
  `exteriorConfig` for the built-in window exterior and optional
  `lightingConfig.sun.syncExterior`. Existing v3 snapshots receive a disabled
  city/day/still exterior default on read; existing v4 snapshots intentionally
  do not receive `sun.syncExterior`, so their visible exterior remains
  unchanged. New and explicitly modernized showrooms opt in to a single sun
  direction that drives both directional-light shadows and the exterior sky.
  The editor and public viewer render the same procedural city, garden, or
  coast horizon, configurable by time of day, rotation, horizon height, and
  motion, without fetching third-party scenery assets.
  Missing/v1 profiles resolve to `legacy-v1`; newly created showrooms use
  `studio-v2`. Editor and public viewer share one lighting runtime resolver, so
  opening an old draft does not change its exposure or published appearance.
  Operators may preview `studio-v2`, then apply it as one undoable draft
  change; the public profile changes only through the normal publish path.
- `studio-v2` can target directional daylight, let fully transparent materials
  opt out of shadow/AO occlusion, and enable quality-gated GTAO/bloom. High
  quality enables AO+bloom, balanced enables bloom only, and constrained
  devices disable post-processing and shadows in both editor and viewer.
- Ceiling-light draft normalization preserves every source for repair. The
  public renderer processes at most 12 lights and grants shadow maps to the
  first two requested spotlights. Helpers are editor-only and
  `visibleInViewer` is ignored.
- Local point-light draft normalization also preserves repairable sources. The
  public renderer caps the collection at eight; decay is fixed at 2 and point
  lights never allocate shadow maps.

### Assets and storage

- Database identity is a unique safe relative key such as `models/chair.glb`,
  `environments/studio.hdr`, or `images/hero.png`, never a provider URL.
- `AssetKind`: MODEL, HDR, IMAGE, OTHER. `AssetStatus`: PENDING, READY, INVALID,
  MISSING. OTHER is not a shortcut for unvalidated video content.
- New direct uploads first create a scoped, idempotent `AssetUploadSession`.
  The staging PUT does not create an Asset row; successful server-side inspect
  and promotion create exactly one READY Asset transactionally. Legacy
  provisional-Asset write endpoints are disabled outside tests; old
  INVALID/MISSING rows require controlled operator triage instead of unsafe
  retry/cancel. The Admin UI no longer offers that retry action.
  Every issued direct-upload capability has a persisted monotonic generation
  and conservative expiry. A bounded, dry-run-first sweeper expires abandoned
  sessions only after the maximum issued expiry plus grace, records exact
  staging absence, and performs a delayed late-PUT resurrection check. Storage
  deletion fails closed unless the active provider exposes a verified
  generation-conditional delete operation. R2 currently exposes none, and an
  age-only lifecycle cannot honor DB hold/recovery state. R2 cleanup therefore
  requires a real presign freeze held through capability drain and controlled
  maintenance deletion, or a future atomic provider primitive.
  Cancelled/invalid uploads retain staging until this gate is safe. Completed
  sessions are also checked for a staging key recreated by a late PUT, but the
  sweeper never mutates their promoted final Asset/object.
- Final upload keys use a full UUID suffix. Local promotion is atomic
  no-clobber. R2 promotion streams the staged object into an atomic conditional
  `PutObject` with `If-None-Match: *`; its source GET is fenced to the ETag
  inspected during validation and the final object is re-inspected before the
  DB transaction. An existing final object is never overwritten, and staging
  is not deleted while a signed PUT capability may still be valid.
- Full-library validation uses persistent snapshot runs with batches of at most
  50 Assets. A run survives request loss and records one terminal result for
  every Asset in its initial snapshot. Asset writes use a monotonic validation
  generation and result claims use unique fencing tokens, so a reclaimed stale
  worker cannot commit over its replacement.
- Legacy Admin hard-delete endpoints are fail-closed until the approved
  manifest/journal/quarantine executor and staging rollback rehearsal exist.
- New Admin uploads use `models/`, `environments/`, or `images/`; existing
  allowlisted `products/`, `hdr/`, and `public/` keys remain readable.
- Public Worker prefixes are `public/`, `images/`, `products/`, `hdr/`,
  `environments/`, and `models/`.
- `Asset.publicAvailability` starts as `UNKNOWN`. Production/staging validation
  checks the exact public URL; `ASSET_PUBLIC_ENFORCEMENT=true` blocks publish
  until the successful check is fresh. The default remains warning/audit mode.
- MODEL validation records schema-versioned geometry/material/texture complexity.
  Hard safety limits invalidate the asset; recommended-limit findings select a
  constrained renderer tier. Missing legacy metadata is reported as unknown and
  must be populated by revalidation, never inferred from file size.
- MODEL validation also records an authoritative content SHA-256. With
  `ASSET_DERIVATIVE_ENQUEUE_ENABLED=true`, a READY source can enqueue immutable
  BALANCED (2048 texture cap) and CONSTRAINED (1024 texture cap) jobs for recipe
  v1. Lease/fencing tokens protect each attempt; every output Asset retains
  `derivativeJobId` provenance and only a fenced transaction selects a READY
  output. Derived keys are content-addressed under `models/derived/`; originals
  are never overwritten or automatically deleted. Public showroom responses add
  optional `qualityVariants` and a distinct-asset `qualityManifest` while
  preserving original `modelUrl`/`publicUrl` fields.
  The isolated transform process registers Draco and Meshopt decoders/encoders;
  source extension declarations unsupported by the installed glTF extension
  registry fail closed instead of being silently dropped.
- Showroom adaptive selection is separately gated by
  `VITE_ADAPTIVE_SHOWROOM_QUALITY_ENABLED=true` and complete active-recipe
  coverage. A covered `qualityManifest.contentRecommendation` is a content
  ceiling: the selected tier is the more conservative of device capability and
  that recommendation, so a capable visitor is never forced to HIGH for a
  scene whose derivatives exceed its budget. Asset tier is resolved before
  Canvas mounts; renderer tier is an independent monotonic governor.
  `VITE_SHOWROOM_STREAMING_ENABLED=true` additionally enables public-viewer
  URL-deduplicated streaming: initial readiness requires only the spawn-region
  critical models, distant models remain lightweight proxies until scheduled,
  each failed model gets one local cache-cleared retry without reloading the
  room, and cache eviction is deliberately not enabled. Model/HDR timers live
  above Canvas/Suspense and reach recoverable failure with cache-busted retry.
  GPU warm-up has a compile timeout, bounded poses/passes and yields between
  render passes; enabled post-processing also creates and renders one composer
  pass before readiness, then degrades without blocking on timeout/error.
  These Viewer switches are build-time and global to a deployed artifact.
  An isolated VPS staging API exists, but it does not establish frontend
  artifact/device acceptance or a percentage canary. Verify the candidate
  frontend and dedicated asset origin separately, retain accepted-device
  evidence, and keep the prior immutable production artifact for rollback.

### Product 3D runtime

- `CameraMotionController` is the only Product runtime allowed to write camera
  position and controls target. Intro, focus, reset, wheel and pointer input use
  the same precedence/state machine and commit pose only at transition or input end.
  An automatic intro claims its scene generation once, after the model frame and
  any Experience-room grounding/collision constraints have stabilized; the room
  guard only publishes constraints and never rewrites the camera mid-track.
- Product configuration stores an Environment catalog ID. API responses resolve
  its READY HDR asset to a public URL; snapshots never persist that URL. Empty or
  unresolved environments use Default Studio, and Product runtime does not load
  Drei third-party presets.
- Product Daylight has a fixed room with a rear wall aperture, sill and muntins
  that cast/receive VSM shadows. It is shown only in Orbit, where it replaces
  the generic floor/grid and suppresses an HDR backdrop; it cannot be authored
  or published with Showcase. Its four code-owned finishes are
  `daylight-classic`, `warm-home`, `neutral-gallery`, and `dark-luxe`; a skin
  controls only room finishes and static window scenery, never HDR/IBL or
  renderer lights. Product Editor selects the published default; the public
  Viewer offers a memory-only override that never resets camera, variants or
  hotspots. Legacy Showcase/Daylight snapshots fall back to Studio for
  visitors. The static sky/garden has no saved exterior controls, room assets,
  URLs, architecture editing or skin CRUD. Aggregate skin selections are
  count-only per `(product, skin)` and contain no visitor identity or event
  history.
- Scene readiness is owned by one lifecycle controller
  (`frontend/src/scene-preparation/`) shared by Product Editor and every
  Product Viewer mode: `loading -> assembled -> preparing -> ready | degraded |
  failed`, driven by a pure reducer (`scenePreparationState.js`) plus a
  React-free controller (`sceneLifecycleController.js`) that owns per-resource
  timeout budgets so a hung request still reaches a bounded terminal state
  without waiting on React Suspense. `generationId` covers asset identity only
  (model/HDR URL); color/material selection reuses the same generation. Each
  resource retry increments its own `attemptId`; events whose attempt no
  longer matches are ignored, so late callbacks and rapid switching cannot
  resurrect a superseded attempt. Model failure is fatal (in-place retry, no
  page reload); HDR and renderer-compile failure degrade to Default Studio
  without blocking interaction. Model/HDR each mount in their own local
  Suspense boundary so one resource's fault can never suspend the other or the
  controller. Terminal outcomes are reported to `product3d.scene_prepare`
  (generation opaqued, never a raw asset URL) with reason, result, retry
  count, and duration.
- Quality profiles are deterministic (`high`, `balanced`, `constrained`) and set
  DPR, shadows, environment resolution and hotspot work frequency. A session may
  lower quality after sustained p95 frame time over 33 ms, but never auto-raise it.

### Main data model

The Prisma schema is `backend/prisma/schema.prisma`. Major model groups are:

- Product, draft/published config, variants, hotspots, click count, legacy tour,
  presets, gallery and assets.
- Showroom, draft/published config, placements, templates and environments.
- User, organization/membership, system role, session, login attempt and audit.
- PublishReview.
- UserProfile, ProfileAvatarUpload, Product/Showroom Favorite and ViewHistory.
- Asset, AssetUploadSession, AssetPreviewJob and AssetValidationRun/Result.

## Verification baseline

The 2026-10-15 local checks passed frontend unit 1,129/1,129 (101 pretest and
1,028 main tests), Worker 12/12, and 47 focused Product background/snapshot and
Release Notes tests. Frontend lint, vi/en key parity, build and bundle checks
passed. The initial catalog graph is 242.7 KB gzip against its 250 KB budget;
the build still warns about large minified chunks. Backend integration,
Playwright CI and `release:verify` were not rerun. Seven signed-out Customer
pages rendered without JavaScript exceptions in isolated Chromium; sampled
private APIs rejected anonymous requests with 401. These checks do not replace
authenticated Customer, device or full-release evidence.

Canonical commands:

```powershell
npm run release:verify

cd backend
npm test

cd ../frontend
npm run test:unit
npm run check:i18n
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci

cd ../workers/asset-proxy
npm test
```
