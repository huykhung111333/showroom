# Decisions

Last consolidated: 2026-06-18.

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
database fields/placements and deletes the draft in one Prisma transaction.

Reason: PostgreSQL is authoritative for showroom configuration, while R2 stores
binary assets only.

Impact: normal Save never writes R2. Thumbnail upload completes before its Asset
ID is saved/published. A READY unreferenced thumbnail may be retained after
later database failure.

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

