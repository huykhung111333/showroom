# AI Decision Log

Last updated: 2026-06-14

This document owns: architectural decisions with rationale, tradeoffs, impact,
and future considerations.

For business context behind these decisions → see [AI_PROJECT_CONTEXT.md](./AI_PROJECT_CONTEXT.md).
For how decisions manifest in the architecture → see [AI_ARCHITECTURE.md](./AI_ARCHITECTURE.md).

---

## 2026-06-13 — Selectable Local Or R2 Storage

**Decision:** Business routes depend on a single storage-provider contract
selected by `STORAGE_PROVIDER` at process startup.

**Reason:** Preserve local development/backward compatibility while enabling R2.

**Impact:** Local mode cannot process direct uploads and is not horizontally
durable. R2 mode requires complete backend-only credentials and configuration.

**Future:** Switch `STORAGE_PROVIDER=r2` in production once the account,
CORS, lifecycle rule, and scoped token are confirmed.

---

## 2026-06-13 — Relative Asset Keys Are Canonical

**Decision:** Persist relative asset keys (e.g. `models/product.glb`) and
resolve public URLs in API serialization.

**Reason:** Decouple product metadata from hosting domains and storage providers.

**Impact:** Public responses change automatically when the provider or base URL
changes without rewriting any product config. Full URL keys and unsafe paths are
rejected by validation.

---

## 2026-06-13 — Keep Legacy Asset Key Columns During Rollout

**Decision:** Keep `Product.modelUrl` and `Environment.hdrUrl` alongside
nullable Asset relations throughout the current rollout phase.

**Reason:** Allows backward-compatible deployment and application rollback
without a destructive schema change.

**Impact:** Writes must mirror both representations. Legacy columns act as the
read fallback when the Asset relation is absent.

**Future:** Remove legacy columns only after production confirms every Product
and Environment has a non-null Asset relation and rollback to pre-Asset code is
no longer required.

---

## 2026-06-13 — Validate Before Publish Or Default

**Decision:** A Product may publish only with complete valid config and a READY
MODEL Asset. The default Environment requires a READY HDR Asset.

**Reason:** Prevent public content from referencing missing or invalid assets,
which would break the 3D scene.

**Impact:** Admin lifecycle actions can return validation errors even when the
underlying CRUD writes succeeded. PENDING assets must be explicitly validated
before publish.

---

## 2026-06-13 — R2 Uploads Bypass Backend File Transfer

**Decision:** Browser uploads use presigned conditional PUTs to an `uploads/`
staging prefix, followed by backend validation and promotion to the final key.

**Reason:** Avoid buffering large GLB/HDR files (some > 90 MB) in the API
process, which would exhaust memory and connection timeouts.

**Impact:** R2 CORS, private staging prefix, lifecycle cleanup, and scoped
credentials are operational requirements that cannot be verified from the
repository alone.

**Tradeoff:** The server-side copy to the final key is not a conditional
destination write. Bucket write access must remain tightly scoped; operational
tooling must not create untracked final keys.

---

## 2026-06-13 — Shared Admin API Key For Current Scope

**Decision:** Protect all Admin endpoints with a single `x-admin-api-key`.
Store the key in browser `localStorage`.

**Reason:** Minimal viable authentication for a small trusted staging team.
Avoids the cost of implementing a full identity provider for MVP.

**Impact:** Not acceptable for broad production access. No individual identity,
roles, sessions, revocation, or rate limits. All audit events record actor
`admin-api-key` — individuals cannot be attributed.

**Future:** Before opening Admin beyond a trusted staging group, implement:
- Server-managed secure HTTP-only session cookies.
- Short-lived sessions with explicit logout.
- Role checks for publish/archive/asset-delete.
- Individual operator attribution in audit records.
- Rate limiting on authentication and Admin endpoints.

---

## 2026-06-13 — Complete Local Fallback Bundles

**Decision:** On public API failure, use complete local product/environment
fallback bundles and do not merge partial API data.

**Reason:** Prevent broken cross-references among tour steps, hotspots, and
variants when only part of the API response is available.

**Impact:** The showroom remains usable during API failure but may show stale
fallback content instead of the latest published data.

---

## 2026-06-13 — Preserve Drawing Buffer

**Decision:** Enable `preserveDrawingBuffer: true` on the WebGL canvas.

**Reason:** Required to support in-browser PNG screenshots via `canvas.toBlob()`.

**Impact:** Increased GPU memory cost and possible rendering performance
reduction compared to a canvas that does not preserve its buffer.

**Tradeoff:** Accepted for MVP. Can be revisited if a server-side screenshot
approach replaces the in-browser capture.

---

## 2026-06-14 - Showroom-Specific Editor Inspired By Three.js Editor

**Decision:** Build a showroom-specific React/R3F Editor that adapts selected
Three.js Editor UX and interaction patterns. Do not fork, embed, or use the
complete Three.js Editor application as the product foundation.

**Reason:** Three.js Editor provides a strong reference for workspace layout,
hierarchy, viewport controls, transforms, undo/redo, and camera framing, but its
general-purpose scene model does not match Showroom products, working copies,
validation, lifecycle, and publishing.

**Impact:**

- New showrooms default to `INFINITE_STUDIO`.
- Existing non-template showrooms migrate to `BOUNDED_ROOM`; existing template
  showrooms migrate to `TEMPLATE`.
- `BOUNDED_ROOM` remains supported, with lower experience-polish priority than
  `INFINITE_STUDIO`.
- The Editor remains single-selection for the initial release.
- Multi-select and grouping are deferred.
- Undo/redo is required for initial release.
- Save persists a complete validated working snapshot.
- The public Viewer defaults to FPS navigation.
- The Editor follows proven Three.js Editor layout and interactions but uses
  Showroom-specific features and branding.

**Source of truth:** Showroom working-copy snapshots and business records remain
canonical. `THREE.Scene` is a render representation only.

**License:** When source is adapted from Three.js Editor, preserve the required
MIT copyright and license notices. Do not use Three.js branding as Showroom
branding.

---

## 2026-06-14 - Showroom Publishing Uses PostgreSQL Transactions, Not Distributed Transactions

**Decision:** PostgreSQL remains authoritative for Showroom V2 configuration,
working-copy snapshots, placements, overrides, lifecycle state, and
`thumbnailAssetId`. R2 stores thumbnail bytes only through the existing Asset
pipeline.

**Reason:** A normal showroom Save must be fast, retryable, and independent of
object storage. PostgreSQL and R2 cannot provide one practical atomic
transaction, so binary upload must complete before its READY Asset reference is
saved or published.

**Impact:**

- Normal Save writes PostgreSQL only and never creates an R2 object.
- Working-copy publish validates first, then atomically replaces live database
  state and deletes the draft in one Prisma transaction.
- Invalid publish preserves both live state and the working copy.
- A READY thumbnail created before a later database failure may remain
  unreferenced and is retained for conservative manual cleanup.
- Existing thumbnails are not deleted automatically during replacement.

**Future:** Add conservative orphan reporting/cleanup only after reference
checks and retention requirements are defined. Do not introduce a
PostgreSQL/R2 distributed transaction.

---

## Pending Decisions

The following decisions block production readiness and require user input:

| Decision | Status |
| --- | --- |
| Production Admin identity provider and roles | **Unknown — requires user input** |
| Production R2 bucket, CORS, lifecycle, and custom-domain configuration | **Unknown — requires user input** |
| Source asset backup and version retention location | **Unknown — requires user input** |
| PostgreSQL backup retention policy and restore owner | **Unknown — requires user input** |
| Production domains (frontend, API, asset) | **Unknown — requires user input** |
| Expected traffic, performance SLOs, and supported device matrix | **Unknown — requires user input** |
