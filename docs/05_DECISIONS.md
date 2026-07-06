# Decisions

Last consolidated: 2026-06-29.

## 2026-06-13 - Selectable Local Or R2 Storage

Business routes use one storage-provider contract selected at startup by
`STORAGE_PROVIDER`.

Reason: preserve local development and rollback safety while enabling R2 for
durable production assets.

Impact: local storage is single-instance and not horizontally durable. R2 mode
requires backend-only credentials, CORS, lifecycle cleanup, and Worker setup.

## 2026-06-13 - Relative Asset Keys Are Canonical

Persist safe relative keys and resolve public URLs in API serialization.

Reason: avoid coupling database records to public domains or storage providers.

Impact: full URLs, traversal, backslashes, and unsafe path segments are invalid.

## 2026-06-13 - Keep Legacy Asset Key Columns During Rollout

Keep `Product.modelUrl` and `Environment.hdrUrl` during the current Asset
relation rollout.

Reason: allow backward-compatible deployment and rollback.

Impact: writes must preserve mirrors until a future migration removes legacy
columns. Do not remove them without confirming production Asset relation
coverage and rollback requirements.

## 2026-06-13 - Validate Before Publish Or Default

Products publish only with complete valid config and a READY MODEL Asset.
Default Environment selection requires a READY HDR Asset.

Reason: public scenes must not point at missing or invalid assets.

Impact: lifecycle actions can return validation errors even when basic CRUD
writes succeeded.

## 2026-06-13 - Direct Uploads Bypass Backend File Transfer

Browser uploads go to R2 staging through presigned conditional PUTs. Backend
validates and promotes final objects afterward.

Reason: large GLB/HDR files should not be buffered through the API process.

Impact: interrupted staged uploads require lifecycle cleanup. R2 credentials
must be tightly scoped and never exposed to the browser.

## 2026-06-13 - Complete Fallback Bundles

On public API failure, use complete local fallback product/environment bundles
instead of mixing partial API and fallback records.

Reason: variants, hotspots, tours, and environment references must remain
internally consistent.

Impact: fallback content may be stale, but it should not be structurally broken.

## 2026-06-14 - JWT Admin Auth Replaces Shared Key For Runtime Use

Current non-test Admin auth is username/password -> JWT Bearer token.

Reason: the shared API key in browser localStorage was inadequate outside test
fixtures.

Impact: production/staging automation should use `ADMIN_USERNAME` and
`ADMIN_PASSWORD` through the shared `adminClient`. The legacy API key path is
test-only and must not be extended.

Future: add real identity, roles, revocation, MFA, and individual audit
attribution before broad production operator access.

## 2026-06-14 - Showroom-Specific Editor, Not Three.js Editor Fork

Build a focused Showroom editor inspired by selected Three.js Editor UX
patterns. Do not fork, embed, or brand as Three.js Editor.

Reason: Showroom needs product/asset/lifecycle/working-copy contracts, not a
general-purpose scene editor.

Impact: `THREE.Scene` is a render representation. PostgreSQL snapshots remain
the source of truth.

## 2026-06-14 - Showroom V2 Space Types Are Explicit

`spaceType` is stored explicitly as `INFINITE_STUDIO`, `BOUNDED_ROOM`, or
`TEMPLATE`. It is not inferred from `roomTemplateId`.

Reason: room behavior, validation, and editor/viewer rendering need one clear
contract.

Impact: `TEMPLATE` requires a room template. `INFINITE_STUDIO` and
`BOUNDED_ROOM` reject `roomTemplateId`.

## 2026-06-14 - Showroom Publishing Is Database-Transactional

Publishing a working copy validates first, then atomically replaces live
database fields/placements and upserts `ShowroomPublishedConfig` in one Prisma
transaction.

Reason: PostgreSQL is authoritative for showroom configuration, while R2 stores
binary assets only.

Impact: normal Save never writes R2 (Showroom V2 has no thumbnail feature).

## 2026-07-02 - Publish Retains The Working Copy; Lifecycle Is A Status Endpoint

Publish does NOT delete `ShowroomDraft` (an earlier note said it did; that was
never implemented). The draft is retained so the draft snapshot equals the
published snapshot right after publish and the editor keeps working. All
post-publish lifecycle changes go through `POST /api/admin/showrooms/:id/status`,
which enforces an allow-list (`PUBLISHED↔UNLISTED`, `PUBLISHED/UNLISTED→DRAFT`,
`{DRAFT,PUBLISHED,UNLISTED}→ARCHIVED`, `ARCHIVED→DRAFT`) and re-creates an
editable draft on restore-to-draft if one is missing. Publishing DRAFT still goes
through `/publish` (which validates), never the status endpoint.

Reason: the audit found no way to take a published showroom offline; a single
guarded transition endpoint restores the documented
`DRAFT → PUBLISHED ↔ UNLISTED → ARCHIVED` lifecycle without a schema change.

Impact: publish validation now also blocks on a non-READY / non-PUBLIC selected
HDR environment. The public direct-ID route still returns 404 for `UNLISTED`
(pre-existing); broadening that is deferred pending a product decision.

## 2026-06-15 - Local Product Imports Use IndexedDB And Promotion Saga

Browser-local GLB files use IndexedDB for same-browser recovery and are promoted
through existing Asset upload and Product creation APIs before snapshot save.

Reason: memory-only loses work, localStorage is unsuitable for blobs, and
automatic temporary server upload before user intent adds cleanup/privacy risk.

Impact: snapshots must never contain local-only product IDs. Partial promotion
success is retained and retryable.

## 2026-06-15 - Session-Only Editor Safety State

Placement lock, sort order, reset baselines, and skip-reset-confirmation are
editor/session state, not persisted business data.

Reason: cross-session semantics are not product-approved and persisted fields
would expand API/schema surface prematurely.

Impact: these states support authoring ergonomics but do not affect public
showroom data.

## 2026-06-28 - Admin Catalogs Optimize For Operational Density

Assets, environments, and audit events use dense desktop catalog screens with
shared search/filter/table idioms, icon-first row actions, and modal editing.

Reason: operators need to inspect many storage resources, environment configs,
and audit rows quickly without marketing-style layout overhead.

Impact: mobile-specific Admin layouts are deferred. High-volume screens should
prefer fixed shell regions and internal scroll containers so filters and action
bars remain visible.

## 2026-06-28 - New Admin Asset Uploads Use Flat R2 Prefixes

New Asset uploads from `/admin/assets` generate keys under `models/`,
`environments/`, or `images/` without product-slug subdirectories.

Reason: the current R2 bucket layout stores web resources as flat files under
top-level resource prefixes.

Impact: existing `products/` assets remain visible in the catalog for legacy or
real stored resources, but the Admin Asset upload flow does not create new
`products/{slug}/...` keys.

## 2026-06-29 - Guided Waypoints Stored As Untyped roomConfig JSON, Not New Tables

Waypoints and their connection graph live entirely inside
`roomConfig.navigation` (Json), with no Prisma migration.

Reason: `roomConfig` already flows through draft autosave, publish
snapshotting, and live-field copying with no schema involved, exactly like
`spawnPoint`. Waypoints only ever reference each other (not other entity
tables), and expected graph size is small, so the relational-table design
considered during ideation was unnecessary complexity once this draft→publish
flow was confirmed.

Impact: no migration to write or roll back. Publish-time validation
(`validateShowroomDraftForPublish`) is the only place waypoint shape is
checked; the draft-patch endpoint accepts it as opaque JSON like every other
`roomConfig` field.

## 2026-06-29 - Guided Waypoints Is A Second, Mutually Exclusive Navigation Mode

`roomConfig.navigation.mode` is `free_roam` or `guided_waypoints`, chosen once
per showroom; no hybrid mode exists.

Reason: avoid doubling the design/test surface for a feature that has not yet
shipped or been validated with real usage. Existing showrooms with no
`navigation` key are unaffected and default to `free_roam`.

Impact: a hybrid free-roam-with-suggested-waypoints mode is explicitly out of
scope; revisit only after Guided Waypoints has real usage data.

## 2026-06-29 - Waypoint Look-Around Is Automatic Interpolation, Not Per-Edge Authored Keyframes

While the camera glides between two waypoints, facing yaw eases from the
source waypoint's `facingYaw` to the destination's, with an optional sine sway
layered on top (tapered to zero at both ends). Admins do not author a
look-direction per connection.

Reason: per-edge keyframes would require authoring effort proportional to
graph size (every connection, not every waypoint) for a "head turning" effect
that automatic interpolation over data the admin already enters (`facingYaw`
per waypoint) achieves with zero additional authoring.

Impact: the look-around effect is generic per edge, not directorially
tunable per connection. The sway curve (`headSwayIntensityDeg`/
`headSwayFrequency`) is the least-proven part of the feature and was
confirmed acceptable by manual review; revisit if feedback suggests otherwise.

## 2026-07-01 - Ceiling Lights Stored In lightingConfig JSON

Invisible showroom ceiling lights live in `lightingConfig.ceilingLights`
instead of a new table. Editor markers/helpers are authoring affordances only;
public viewers render the light contribution without visible light objects.

Reason: the existing draft autosave and publish snapshot flow already treats
`lightingConfig` as JSON, and the expected light count is small. Keeping the
MVP in JSON avoids a migration for editor-only authoring metadata.

Impact: publish validation emits warnings for excessive or malformed lights
but does not block publish. Revisit a relational model only if lights later
need shared presets, analytics, or asset references.

## Pending Decisions

| Decision | Needed from |
| --- | --- |
| Production identity provider and role model | Product/operations |
| Production domains for frontend, API, and assets | Operations |
| R2 CORS, lifecycle, token scope, custom domain | Operations |
| PostgreSQL backup retention and restore owner | Operations |
| Source asset backup/version retention | Operations/product |
| Expected traffic, SLOs, and supported device matrix | Product/operations |
| Whether existing showrooms without explicit Infinite Studio radii should use new fallback values | Product |
| Whether imported-file recovery must work cross-device | Product |
| Whether public viewer needs configurable look sensitivity | Product |
| Whether Guided Waypoints' `introMode: "play_intro"` should actually be implemented (data model field exists, never wired in `WaypointNavigation`) | Product |
| `npm run release:verify`'s migration-readiness check (`verify-migrations.js`) fails because its R3 baseline predates the intentional `f3c78cb` legacy-layer wipe — needs either the baseline rolled forward past that reset, or the in-progress, still-uncommitted `Environment`-catalog-restore migrations finished and reconciled with it. Whoever owns that work should resolve before relying on the full release gate again. | Whoever owns the environment-catalog rebuild |
