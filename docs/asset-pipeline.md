# Asset Pipeline Foundation

## Architecture

`Asset` is the database record for a storage object. Product and Environment
relations point to Asset records, while public URLs are resolved at response
time by the active storage provider.

Storage provider contract:

- `validateKey(key)`
- `resolvePublicUrl(key, request)`
- `exists(key)`
- `inspect(key)`
- `readHeader(key, length)` for bounded validation reads

`STORAGE_PROVIDER=local` remains the default and uses `backend/storage`.
`STORAGE_PROVIDER=r2` selects Cloudflare R2 in the single composition module.
Business routes depend on the provider contract and asset/upload services, not
provider implementations.

Upload capability extends the contract with `capabilities.directUpload`,
`createPresignedUpload(...)`, and `deleteObject(...)`. Local storage reports
`directUpload: false`; R2 uses bounded HEAD/Range operations and a presigned
conditional PUT.

## Validation

- `MODEL`: `.glb` or `.gltf`, non-empty; `.glb` requires the `glTF` magic header.
- `HDR`: `.hdr`, non-empty, requires a Radiance/RGBE header.
- `IMAGE`: `.png`, `.jpg`, `.jpeg`, or `.webp`, non-empty.
- `OTHER`: safe key, existing non-empty file.

Validation updates status, MIME type, size, metadata, structured validation
errors, and `lastValidatedAt`. Normal public requests never inspect storage.
Configured size limits are checked against the declaration before signing and
actual HEAD metadata during completion. Invalid or oversized uploaded objects
are never READY and are deleted after their INVALID result is persisted.

## Direct Upload State Flow

`POST /api/admin/uploads` reserves the final key by creating one unique Asset in
`PENDING`. The upload marker is stored in Asset metadata, so no new status or
migration is required. R2 PUT requests target an unguessable `uploads/...`
staging key and include signed `Content-Type` and `If-None-Match: *`.

`POST /api/admin/uploads/:assetId/complete` atomically claims the upload as
`VALIDATING`, inspects actual metadata and bounded headers from the staging key,
then promotes only a valid object to its final public key. Repeated
complete/cancel calls return stable terminal results. Cancel can claim only a
pending upload and deletes its staged object before marking the record
MISSING/CANCELLED; referenced and READY assets cannot be cancelled.
Retry requires the original upload-owned INVALID/MISSING Asset, preserves its
key/kind, and reuses the same record.

Database uniqueness prevents concurrent reservations for one final key.
Conditional PUT prevents overwriting a staged object. The R2 public
domain/Worker must deny the `uploads/` prefix so unvalidated staged bytes are
not publicly readable. Residual risk: the server-side copy to the final key is
not a conditional destination write, so bucket write access must remain scoped
to this backend and operational tooling must not create untracked final keys.
Configure an R2 lifecycle rule to expire stale objects under `uploads/` as a
fallback for interrupted uploads and failed staging cleanup.

## Showroom Thumbnail Use

Phase 5 reuses this pipeline for showroom thumbnails as `IMAGE` Assets with
versioned final keys:

```text
showrooms/<showroom-id>/thumbnails/<timestamp>-<uuid>.png
```

Capture/upload and Asset completion happen before the complete showroom
snapshot stores `thumbnailAssetId`. Normal showroom Save operations write
PostgreSQL only and never create R2 objects. Draft publish atomically assigns
the stored Asset reference with live showroom data, but does not include R2 in
the database transaction.

If Asset completion succeeds and a later snapshot save or publish fails, the
READY IMAGE may be unreferenced. It is retained for conservative manual cleanup;
staged objects continue to use cancel/delete and the `uploads/` lifecycle rule.

## Backward-Compatible Rollout

Migration `20260613090000_add_asset_pipeline_foundation`:

1. Creates Asset enums/table.
2. Adds nullable `Product.modelAssetId` and `Environment.hdrAssetId`.
3. Creates one Asset per distinct legacy key.
4. Backfills MODEL and HDR relations.
5. Keeps `Product.modelUrl` and `Environment.hdrUrl` unchanged.

Backfilled assets start as `PENDING`; existing published products and the current
default environment continue serving their legacy-compatible public URLs.
Admin validation or a bounded `validate-all` run promotes valid objects to
`READY`. New publish/default actions require READY assets.

The relation is canonical when present. Legacy key columns are maintained as
mirrors on Product/Environment writes and remain the read fallback during this
rollout. A future migration may remove them only after production confirms:

- every Product and Environment has a relation
- no fallback reads occur
- rollback to pre-Asset application code is no longer required

## Safe Deployment

1. Back up PostgreSQL.
2. Deploy backend code that understands both relations and legacy keys.
3. Run `prisma generate` and `prisma migrate deploy`.
4. Verify public Product/Environment URLs.
5. Run authenticated asset validation in bounded batches.
6. Verify required assets are READY.
7. Deploy frontend Admin UI.

Rollback before legacy-column removal:

1. Roll back frontend.
2. Roll back backend to the previous version.
3. Leave Asset table and nullable relation columns in place; old code ignores
   them and continues using unchanged legacy keys.

Do not drop the Asset table during an application rollback.

## Pilot Import

Dry-run is the default and performs no network call:

```powershell
npm run asset:pilot -- --file "C:\Users\Huy\Downloads\product\binhhoa.glb"
```

It validates GLB magic, glTF version, declared length, actual size, MODEL limit,
and final key `products/binh-hoa/models/model-v1.glb`. Execute mode requires both
`--execute` and `--confirm-r2-upload`, R2/admin configuration, and uses the same
Admin workflow. It never creates or publishes a Product.
