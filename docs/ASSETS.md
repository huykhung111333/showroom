# Assets

Last updated: 2026-06-14

This document owns: asset inventory, storage structure, data model, naming
conventions, validation rules, pipeline architecture, optimization guidelines,
and risks.

For the direct-upload API → see [API_REFERENCE.md](./API_REFERENCE.md).
For domain knowledge about assets → see [SHOWROOM_DOMAIN_KNOWLEDGE.md](./SHOWROOM_DOMAIN_KNOWLEDGE.md).

---

## Current Runtime Assets

| Relative key | Kind | Approximate size | Duplicated |
| --- | --- | ---: | --- |
| `hdr/dawn.hdr` | HDR | 97.18 MB | backend storage + frontend public |
| `hdr/dusk.hdr` | HDR | 25.78 MB | backend storage + frontend public |
| `models/product.glb` | MODEL | 34.74 MB | backend storage + frontend public |
| `models/table.glb` | MODEL | 8.22 MB | backend storage + frontend public |

The frontend also contains starter/UI assets (`favicon.svg`, `icons.svg`,
`hero.png`, `react.svg`, `vite.svg`). `react.svg` and `vite.svg` have no
references in `frontend/src` and should be removed (confirmed unreferenced
by full source scan, 2026-06-13).

## Storage Structure

```text
backend/storage/
  hdr/        local-provider HDR files
  models/     local-provider model files

frontend/public/
  hdr/        local fallback/static copies
  models/     local fallback/static copies

R2:
  uploads/    private staged direct uploads (never public)
  showrooms/<showroom-id>/thumbnails/<timestamp>-<uuid>.png
  <final relative keys>   public after validation and promotion
```

## Database Asset Model

The `Asset` table tracks every storage object through its lifecycle.

| Field | Type | Notes |
| --- | --- | --- |
| `key` | string | Unique relative path, e.g. `models/product.glb` |
| `kind` | `AssetKind` | `MODEL`, `HDR`, `IMAGE`, `OTHER` |
| `status` | `AssetStatus` | `PENDING`, `READY`, `INVALID`, `MISSING` |
| `mimeType` | string? | Detected on validation |
| `sizeBytes` | int? | Detected on validation |
| `checksum` | string? | SHA-256 hex |
| `metadata` | json? | glTF version, texture counts, HDR resolution, etc. |
| `validationErrors` | string[]? | Failure details when INVALID |
| `lastValidatedAt` | datetime? | Timestamp of last validation run |

Product MODEL, Environment HDR, RoomTemplate MODEL/thumbnail, and Showroom
thumbnail relations point to Asset records. Public URLs are generated at API
response time by the active storage provider.

## Naming Conventions

- Use **safe relative paths only**: no full URLs, traversal (`..`), backslashes,
  or empty path segments.
- Existing simple keys: `models/product.glb`, `hdr/dawn.hdr`.
- Versioned convention: `products/<slug>/models/model-v<version>.glb`.
- Showroom thumbnail convention:
  `showrooms/<showroom-id>/thumbnails/<timestamp>-<uuid>.png`.
- Recommended extensions:
  - `MODEL`: `.glb`, `.gltf`
  - `HDR`: `.hdr`
  - `IMAGE`: `.png`, `.jpg`, `.jpeg`, `.webp`

## Validation Rules

Validation is an explicit Admin action. Public API requests never inspect
storage. Validation updates `status`, `mimeType`, `sizeBytes`, `checksum`,
`metadata`, `validationErrors`, and `lastValidatedAt`.

| Kind | Rules |
| --- | --- |
| `MODEL` | `.glb` or `.gltf`; non-empty; `.glb` requires `glTF` magic header (first 4 bytes) |
| `HDR` | `.hdr`; non-empty; requires Radiance/RGBE header (`#?RADIANCE` or `#?RGBE`) |
| `IMAGE` | `.png`, `.jpg`, `.jpeg`, or `.webp`; non-empty |
| `OTHER` | Safe key; existing non-empty file |

For R2 direct uploads, declared `kind`, extension, content type, and size are
checked before signing. Actual metadata and header are checked on completion.
Invalid or oversized staged objects are never promoted to READY and are deleted
immediately after the INVALID result is persisted.

## Asset Pipeline Architecture

`Asset` is the database record for a storage object. Product and Environment
relations point to Asset records; public URLs are resolved at response time by
the active storage provider.

**Storage provider contract:**

```js
validateKey(key)
resolvePublicUrl(key, request)
exists(key)
inspect(key)
readHeader(key, length)   // bounded validation reads
```

`STORAGE_PROVIDER=local` (default) uses `backend/storage`.
`STORAGE_PROVIDER=r2` selects Cloudflare R2.

**Upload capability extensions** (R2 only):

```js
capabilities.directUpload   // true for R2, false for local
createPresignedUpload(...)
deleteObject(...)
```

### Direct Upload State Flow

1. `POST /api/admin/uploads` — reserves the final key by creating a unique
   `PENDING` Asset. Upload marker stored in Asset metadata; no new status needed.
2. Browser PUTs to `uploads/<unguessable-key>` with signed `Content-Type` and
   `If-None-Match: *` (prevents overwriting).
3. `POST /api/admin/uploads/:assetId/complete` — atomically claims the upload
   as VALIDATING, inspects actual metadata and bounded headers from the staging
   key, then promotes only a valid object to its final public key.
4. Repeated complete/cancel calls return stable terminal results.
5. Cancel claims only a PENDING upload, deletes its staged object, and marks
   the record MISSING/CANCELLED. Referenced and READY assets cannot be cancelled.
6. Retry requires the original upload-owned INVALID/MISSING Asset; reuses the
   same record and key.

Database uniqueness prevents concurrent reservations for one final key.

### Showroom Thumbnail Flow

Showroom configuration and binary thumbnail storage have separate boundaries:

1. Capture a stable WebGL frame at the exact configured spawn position and
   direction, or choose a local image file.
2. Reserve an `IMAGE` Asset with a versioned showroom thumbnail final key.
3. Browser PUTs the image to the R2 staging key.
4. Complete validates/promotes the object; only a `READY` Asset may be used.
5. Save the complete showroom/working-copy snapshot with `thumbnailAssetId`.
6. Publish later assigns that Asset reference with the rest of the live
   showroom state.

A normal showroom Save changes PostgreSQL only and does not write R2. R2 changes
only during the binary upload steps above. PostgreSQL and R2 are deliberately
not coordinated as a distributed transaction.

The previous thumbnail remains valid until the new Asset is READY and its ID is
saved/published. Staged upload failures use the standard cancel/delete and
`uploads/` lifecycle policy. If a final READY thumbnail is created but the later
database save/publish fails, it may remain unreferenced; current policy is to
retain it for conservative manual cleanup rather than risk deleting a referenced
Asset.

### Backward-Compatible Rollout

Migration `20260613090000_add_asset_pipeline_foundation`:

1. Creates Asset table and enums.
2. Adds nullable `Product.modelAssetId` and `Environment.hdrAssetId`.
3. Creates one Asset per distinct legacy key.
4. Backfills MODEL and HDR relations.
5. Leaves `Product.modelUrl` and `Environment.hdrUrl` unchanged.

Backfilled assets start as `PENDING`. New publish/default actions require READY
assets. A future migration may remove legacy columns only after production confirms:
- Every Product and Environment has a non-null Asset relation.
- No fallback reads occur via legacy keys.
- Rollback to pre-Asset application code is no longer required.

### Safe Deployment Order

1. Back up PostgreSQL.
2. Deploy backend code that understands both relations and legacy keys.
3. Run `prisma generate` and `prisma migrate deploy`.
4. Verify public Product/Environment URLs.
5. Run authenticated asset validation in bounded batches.
6. Verify required assets are READY.
7. Deploy frontend Admin UI.

**Rollback** (before legacy-column removal): roll back frontend and backend to
previous releases. Leave the Asset table and nullable relation columns in place.
Old code ignores them and continues using unchanged legacy keys.

## Optimization Guidelines

**GLB and glTF:**
- Target each primary GLB below **10 MB** where visual quality permits.
- Remove unused meshes, materials, animations, cameras, and lights before export.
- Reduce polygon count for details not visible at the intended camera distance.
- Prefer a small number of reusable materials and textures.
- Always compare the optimized asset visually in the showroom before replacing.

**Textures:**
- Prefer 1K or 2K textures for web delivery.
- Avoid 4K textures unless close-up inspection clearly requires them.
- Remove unused texture channels and alpha data.
- Use compressed texture formats where browser and delivery pipeline support them.

**HDR Environments:**
- Target each HDR file below **8 MB**; ideally **2 MB** where acceptable quality remains.
- Use the lowest resolution that still produces acceptable reflections and lighting.
- Avoid shipping multiple large HDR files unless users actively switch environments.

**glTF Transform CLI:**

```bash
# Install globally
npm install --global @gltf-transform/cli

# Inspect
gltf-transform inspect input.glb

# Optimize
gltf-transform optimize input.glb output.glb
```

Always compare the optimized model against the original for material appearance,
animation behavior, scale, and mesh quality before publishing.

## Risks

- `dawn.hdr` (~97 MB) and `product.glb` (~35 MB) are major bandwidth and
  decode bottlenecks. They are the top optimization priority.
- Static copies in both `frontend/public` and `backend/storage` roughly double
  repository and runtime asset storage. Remove only after the canonical
  production delivery path (R2/CDN) is verified.
- Showroom thumbnails use IMAGE Asset records and versioned keys, but there is
  no image optimization job, thumbnail history UI, provenance model, or
  automatic READY-orphan cleanup.
- Local storage has no built-in durability, versioning, or CDN layer.
- R2 lifecycle, custom domain, and current production bucket contents:
  **Unknown — requires user input**.
- Original high-resolution source asset backup location:
  **Unknown — requires user input**.
