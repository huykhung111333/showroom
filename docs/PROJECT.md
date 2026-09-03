# Project

Last verified against the local checkout: 2026-08-04.

## Product and components

Showroom provides public product experiences, multi-product 3D spaces, and a
desktop Admin workspace for content and operations.

| Unit | Technology | Responsibility |
| --- | --- | --- |
| `frontend/` | React, Vite, React Three Fiber | Public site, viewers, account UI, Admin and 3D editors |
| `backend/` | Express, Prisma, PostgreSQL | APIs, auth, validation, publishing, assets and audit |
| `workers/asset-proxy/` | Cloudflare Worker, R2 | Allowlisted public asset reads with Range support |

Public routes include `/`, `/products`, `/products/:id`, product 3D viewing,
`/showrooms`, showroom detail/entry, and capability-gated `/account` routes.
Admin routes live under `/admin`; Product and Showroom editors are desktop 3D
workspaces rather than mobile CRUD screens.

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
  description, space type, thumbnail, placement count and publish time);
  placements and published scene snapshots remain detail-only. The list uses
  one bounded projection query plus one count, and its 12-card contract is
  tested below 50 KB with representative 200/500-placement scenes.
- Product Visual Editor with draft autosave, optimistic revision conflicts,
  validation, publish/revert/duplicate, variants, gallery, hotspot schema v2,
  ordered hotspot navigation, intro animation, preview tokens, and click counts.
  Product editor and all Product viewer modes share one camera-motion owner and
  one Product scene lifecycle controller (`useProductSceneLifecycle`), mounted
  above Canvas/Suspense so a hung Model or HDR request cannot suspend it. Model
  is fatal (failed, in-place retry, no reload); HDR/renderer failures degrade
  to the internal studio environment and the scene stays interactive. Every
  resource event is generation- and attempt-scoped so late/stale callbacks and
  rapid model/HDR switching cannot resurrect a superseded attempt.
- Showroom V2 editor/viewer with placements, transforms, undo/redo, working-copy
  publishing, room types, environment/lighting, IMAGE placements, local GLB
  imports, lifecycle transitions, scale validation, and active-render telemetry.
  The public viewer exposes linked products through pointer/reticle targeting,
  `E`/`Enter`, and an accessible product-list dialog. Product detail uses a
  native modal dialog with loading/error/retry states, focus restoration, and
  URL state through `?product=<placement-id>` so browser Back closes the modal
  before leaving the showroom. Background scene rendering and interaction pause
  while a product surface is open.
- Admin Operations Console with light/dark theme, desktop gate, shared list/form
  primitives, URL-backed server queries, triage overview, audit, users,
  organizations, assets, environments, products, showrooms, and reviews.
- Release notes are manually authored by `SYSTEM_ADMIN` in a constrained rich
  document editor (headings, lists, checklists, safe links, and READY IMAGE
  assets). Drafts can be changed; published notes are immutable and archival
  removes a note from the public feed without rewriting history. The home-page
  dialog appears once per new note per browser, while Admin displays the
  published history on each application load.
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
  The R2 adapter remains delete-disabled because provider DeleteObject has no
  conditional generation contract; queued cleanup is evidence for the future
  controlled freeze executor, not permission for HEAD/GET-to-delete.
  Seven feature flags default to false, so code presence does not expose these
  surfaces without an explicit rollout.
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
  reports/moderation/audit remain under retention. Customer/Admin UI and
  application-level verification-email rollout evidence remain work, so
  `CUSTOMER_COMMUNITY_ENABLED` must remain false.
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
  No Google access or refresh token is stored. The migration, deployment
  secrets, distinct local credential and end-to-end callback evidence remain
  rollout work, so the capability stays disabled.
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
  the publish path.
- Product drafts use optimistic `revision`; stale saves return
  `409 DRAFT_REVISION_CONFLICT`.
- Publish validates complete configuration, tenant-scoped references, required
  READY assets, and domain-specific constraints before writing public state.
- Showroom lifecycle mutations use the status endpoint; publication always uses
  the validated publish/review path.
- Showroom snapshot schema v3 keeps `lightingConfig.renderProfile` and adds
  behavior-preserving daylight/post-processing defaults plus a separate
  `lightingConfig.localLights` collection for non-shadowing point lights.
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
  Every route that can issue a direct PUT first creates a durable
  `AssetPresignLease` under the same PostgreSQL advisory lock used to activate
  cleanup. An in-flight `ACTIVE` lease blocks without a time escape; after the
  callback settles, its conservative deadline is recomputed from settlement
  time. Cleanup cannot enter `RUNNING` until persisted/unknown leases and live
  upload-session/avatar capabilities have passed expiry plus grace. A deployment
  barrier binds environment, database fingerprint, backend revision, and a
  unique backend-instance/deployment epoch only after every signer runs the lease-aware backend,
  then drains capabilities issued before that deployment for 24h05.
  Rolling back to a pre-lease signer invalidates the operational premise and
  requires roll-forward, re-attestation, and a new full drain.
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
- Cleanup approval derives canonical journal candidates from the verified
  manifest and returns an in-process verified artifact; registration accepts no
  caller-supplied candidate array and binds that artifact's `candidateSetDigest`
  and freshness deadline to one durable operation. New registration and the
  atomic `PLANNED` to `RUNNING` activation use the trusted DB clock; an exact
  retry may return an already committed operation after expiry, and expiry is
  not re-applied between candidates of a running operation. Activation also requires the
  operation, deployment barrier, and current process to agree on environment,
  database fingerprint, backend revision, and deployment epoch. The DB
  fingerprint includes the credential-free endpoint/schema, persistent
  installation UUID, current database OID, and an external provider-held
  database-generation nonce. Every non-idempotent active-operation mutation
  rechecks this binding; restore procedures rotate both UUID and external nonce
  and reconcile copied active operations before resuming. A later
  cross-process executor still requires the
  external signed/WORM approval authority listed below.
  `maxCleanupUnits` counts one logical Asset operation across its row, final,
  and staging records rather than counting raw candidate rows. The DB enforces
  one active operation, exact caller event-id replay, ordered per-candidate
  transitions, and completion only after every approved candidate is
  `COMPLETED`. Local quarantine uses a private root outside `/storage`, strong
  file generations, exclusive creation, and SHA-256 reconciliation after an
  ambiguous prior copy, including a fresh pathname-generation check after
  hashing. R2 uses conditional PUT and exact-digest reconciliation after a lost
  response. Neither path deletes its source. `cleanup-quarantine/` is reserved
  case-insensitively from ordinary Asset/provider puts, signed writes, signed
  reads, promotions, public URLs, and deletes; quarantine copies require the exact lowercase
  operation/source mapping. The local schema-v2 create-only evidence adapter
  binds the environment into its digest, exact-replays
  identical records, rejects drift and unsafe path/environment boundaries, and
  remains unavailable for production. Legacy
  Admin hard-delete endpoints remain fail-closed until
  the apply/resume/rollback executor, all content-writer locks, an external
  production evidence authority, and staging rollback rehearsal exist.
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

### Product 3D runtime

- `CameraMotionController` is the only Product runtime allowed to write camera
  position and controls target. Intro, focus, reset, wheel and pointer input use
  the same precedence/state machine and commit pose only at transition or input end.
- Product configuration stores an Environment catalog ID. API responses resolve
  its READY HDR asset to a public URL; snapshots never persist that URL. Empty or
  unresolved environments use Default Studio, and Product runtime does not load
  Drei third-party presets.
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

The 2026-07-19 Showroom editor remediation recorded frontend unit 779/779,
backend 524/524, and Playwright 66/66 passing, plus lint and build. Re-run gates
for the current diff rather than treating these historical counts as permanent.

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
