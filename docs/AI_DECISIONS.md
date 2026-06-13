# AI Decision Log

This log records decisions evidenced by code or repository documentation. It
does not invent production account decisions.

## 2026-06-13 - Selectable Local Or R2 Storage

**Decision:** Business routes depend on one storage-provider contract selected
by `STORAGE_PROVIDER`.

**Reason:** Preserve local development/backward compatibility while enabling R2.

**Impact:** Local mode cannot directly upload and is not horizontally durable;
R2 mode requires complete backend-only credentials and configuration.

## 2026-06-13 - Relative Asset Keys Are Canonical

**Decision:** Persist relative asset keys and resolve public URLs in API
serialization.

**Reason:** Decouple product metadata from hosting domains/providers.

**Impact:** Public responses change with provider/base URL without rewriting all
product config. Unsafe/full URL keys are rejected.

## 2026-06-13 - Keep Legacy Asset Key Columns During Rollout

**Decision:** Keep `Product.modelUrl` and `Environment.hdrUrl` alongside nullable
Asset relations.

**Reason:** Backward-compatible deployment and application rollback.

**Impact:** Writes must mirror both representations until a later migration
removes the legacy columns.

## 2026-06-13 - Validate Before Publish Or Default

**Decision:** A Product may publish only with complete valid configuration and a
READY MODEL Asset; the default Environment requires a READY HDR Asset.

**Reason:** Prevent public content from referencing missing or invalid assets.

**Impact:** Admin lifecycle actions can return validation errors even when CRUD
writes succeeded.

## 2026-06-13 - R2 Uploads Bypass Backend File Transfer

**Decision:** Browser uploads use presigned conditional PUTs to an `uploads/`
staging prefix, followed by backend validation and promotion.

**Reason:** Avoid buffering large GLB/HDR files in the API process.

**Impact:** R2 CORS, private staging prefix, lifecycle cleanup, and scoped
credentials are operational requirements.

## 2026-06-13 - Shared Admin API Key For Current Scope

**Decision:** Protect all Admin endpoints with one `x-admin-api-key`; store the
key in browser localStorage.

**Reason:** Minimal authentication for a small trusted staging team.

**Impact:** Not acceptable for broad production access; no identity, roles,
revocation, or audit trail.

## 2026-06-13 - Complete Local Fallback Bundles

**Decision:** On public API failure, use complete local product/environment
fallback bundles and do not merge partial API data.

**Reason:** Prevent broken cross-references among tour steps, hotspots, and
variants.

**Impact:** The showroom remains usable during API failure but can show stale
fallback content.

## 2026-06-13 - Preserve Drawing Buffer

**Decision:** Keep the WebGL drawing buffer for screenshot export.

**Reason:** Support in-browser PNG screenshots.

**Impact:** Increased GPU/memory cost and possible rendering performance loss.

## Pending Decisions

- Production Admin identity provider and roles:
  **Unknown - requires user input**
- Production R2/custom-domain rollout date:
  **Unknown - requires user input**
- Source asset backup/version retention:
  **Unknown - requires user input**
- PostgreSQL backup/restore policy:
  **Unknown - requires user input**

