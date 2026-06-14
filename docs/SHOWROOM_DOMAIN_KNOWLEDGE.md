# Showroom Domain Knowledge

Reference for domain concepts, data models, relationships, and business rules.
Read this when working on feature code or when the domain model is not obvious
from the source alone.

---

## Product

**Purpose:** A 3D product that visitors browse and interact with in the showroom.
Products have a lifecycle and must be fully configured before they can be published.

**Data model:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Human-readable slug, e.g. `chair` |
| `name` | string | Display name |
| `description` | string? | Optional narrative text |
| `status` | `ProductStatus` | `DRAFT`, `PUBLISHED`, `ARCHIVED` |
| `modelUrl` | string? | Legacy relative key mirror (keep during rollout) |
| `modelAssetId` | string? | FK → Asset (canonical when present) |
| `defaultColorId` | string? | FK → ProductColor |
| `defaultMaterialId` | string? | FK → ProductMaterial |

**Relationships:**
- Has many `ProductColor`, `ProductMaterial`, `Hotspot`, `TourStep` (cascade delete)
- Belongs to one `Asset` (model) via `RESTRICT` — cannot delete a referenced Asset

**Business rules:**
- New Products are always created as `DRAFT`.
- Only `PUBLISHED` Products appear in public API responses.
- To publish: complete valid config AND a READY MODEL Asset must be linked.
- `ARCHIVED` Products are hidden publicly and cannot be published directly.
- Deleting a Product cascades to all child config records.
- `defaultColorId` and `defaultMaterialId` are validated to reference existing children.

---

## Product Variant — Color

**Purpose:** A color variation visitors can apply to the product in the showroom.
Stored as a named hex value.

**Data model:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique per product |
| `productId` | string | FK → Product |
| `name` | string | Display label, e.g. `Black`, `Rose` |
| `hex` | string | CSS hex color value, e.g. `#111111` |

**Relationships:** Belongs to Product; cascade delete.

**Business rules:**
- URL query param `?color=<id>` restores selection on load.
- Invalid color IDs in URL fall back to the product's `defaultColorId`.
- Color is applied to all materials of the model mesh (no per-mesh mapping yet).

---

## Product Variant — Material

**Purpose:** A PBR material preset visitors can apply to the product.

**Data model:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique per product |
| `productId` | string | FK → Product |
| `name` | string | Display label, e.g. `Matte`, `Metal` |
| `description` | string? | Optional description |
| `roughness` | float? | 0.0 (smooth) to 1.0 (rough); null = use original |
| `metalness` | float? | 0.0 (non-metal) to 1.0 (full metal); null = use original |

**Relationships:** Belongs to Product; cascade delete.

**Business rules:**
- Database CHECK enforces `roughness` and `metalness` in range `[0, 1]` or null.
- Null values preserve the original model material property.
- URL query param `?material=<id>` restores selection; invalid IDs fall back to default.
- Applied globally to all model materials (per-mesh mapping is a future feature).

---

## Environment HDR

**Purpose:** A lighting preset combining an HDR environment map with directional
and ambient light configuration.

**Data model:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Human-readable slug, e.g. `dawn` |
| `name` | string | Display label |
| `hdrKey` | string? | Legacy relative key mirror (keep during rollout) |
| `hdrAssetId` | string? | FK → Asset (canonical when present) |
| `isDefault` | bool | At most one Environment may be default |
| `ambientIntensity` | float | Non-negative |
| `directionalIntensity` | float | Non-negative |
| `directionalPosition` | float[3] | 3D position vector |

**Relationships:** Belongs to one `Asset` (HDR) via `RESTRICT`.

**Business rules:**
- At most one Environment has `isDefault=true` (partial DB unique index).
- The default Environment requires a READY HDR Asset before it can be set.
- Non-default Environments can be deleted; the default cannot.
- URL query param `?environment=<id>` restores selection; invalid IDs fall back to default.
- The frontend falls back to `dawn` when no valid environment ID is present.

---

## Hotspot

**Purpose:** A 3D marker placed in the showroom scene. Clicking a hotspot
focuses the camera and displays product information in an overlay panel.

**Data model:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique per product |
| `productId` | string | FK → Product |
| `title` | string | Overlay heading |
| `description` | string | Overlay body text |
| `position` | float[3] | 3D world position of the marker |
| `focusCameraPosition` | float[3] | Camera position when focused |
| `cameraTarget` | float[3] | Camera look-at target when focused |

**Relationships:** Belongs to Product (cascade delete); optionally referenced by TourStep (SET NULL on delete).

**Business rules:**
- Hotspots are hidden in WASD walk mode and during the intro animation.
- A global toggle allows operators to show/hide all hotspots simultaneously.
- Clicking a hotspot during an active Guided Tour is disabled.
- Closing the product info panel clears the focused hotspot safely.

---

## Guided Tour

**Purpose:** A scripted sequence of camera positions that walks visitors through
product highlights. Each step can optionally focus a hotspot.

**Data model — TourStep:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | |
| `productId` | string | FK → Product |
| `order` | int | Unique per product; determines sequence |
| `title` | string | Step heading |
| `description` | string | Step body text |
| `hotspotId` | string? | Optional FK → Hotspot (SET NULL on delete) |
| `cameraPosition` | float[3] | Camera position for this step |
| `target` | float[3] | Camera look-at for this step |
| `duration` | float | Animation duration in seconds (must be > 0) |

**Relationships:** Belongs to Product (cascade delete); optionally references Hotspot.

**Business rules:**
- `order` is unique per Product (DB constraint). Reordering uses a replacement transaction.
- `duration` must be positive (DB CHECK).
- Starting a tour pauses auto-rotate; exiting restores the prior auto-rotate state.
- Tour navigation animates the camera with `useFrame`/delta time (no physics engine).
- Invalid or missing hotspot references in steps are handled gracefully (no crash).
- Exiting a tour returns the camera to orbit mode and the default orbit preset.

---

## Screenshot System

**Purpose:** Allows visitors to save a PNG of the current showroom state,
preserving camera angle, product config, and lighting.

**Implementation:**
- The WebGL `<canvas>` is created with `preserveDrawingBuffer: true`.
- `canvas.toBlob()` is called synchronously (no round-trip to the server).
- The result is auto-downloaded as `showroom-product.png`.

**Business rules:**
- The screenshot captures whatever is currently rendered: camera, color, material,
  environment, and hotspot state at the moment of capture.
- `preserveDrawingBuffer` increases GPU/memory cost; see AI_DECISIONS.md.
- No server-side processing or storage. The PNG stays on the visitor's device.

---

## Share URL System

**Purpose:** Allows visitors to copy a URL that restores the current product
configuration when opened.

**URL format:** `?color=<id>&material=<id>&environment=<id>`

**Implementation:**
- State is written to the URL via `history.replaceState` — no page reload.
- URL params are parsed before the first React render so the correct assets
  load immediately (no flash of default → selected state).

**Business rules:**
- Only `color`, `material`, and `environment` are serialized; camera position is not.
- Invalid param values fall back to product/environment defaults, not errors.
- The Clipboard API is used for copying; a manual-copy fallback is provided for
  browsers that deny clipboard access.

---

## Admin Dashboard

**Purpose:** Content management interface for operators to manage products,
environments, assets, and review audit history.

**Access model:**
- Single shared `ADMIN_API_KEY` stored in browser `localStorage`.
- All `/api/admin/*` requests send `x-admin-api-key` header.
- Backend validates the key against the `ADMIN_API_KEY` environment variable.
- Suitable for a small trusted staging team only — not for broad production use.

**Routes:** See [ADMIN_DASHBOARD.md](./ADMIN_DASHBOARD.md) for the full route table.

**Business rules:**
- New Products always start as DRAFT.
- Publishing validates complete config AND a READY MODEL Asset.
- The default Environment cannot be deleted; all others can.
- Referenced Assets (linked to a Product or Environment) cannot be deleted.
- R2 direct upload is only available with `STORAGE_PROVIDER=r2`; local provider
  shows an "unsupported" message.
- Invalid Advanced JSON in the config editor does not replace the current form state.

**Missing features (known gaps):**
- Real user authentication, roles, session expiry, revocation, rate limiting.
- Visual hotspot placement and camera capture tools.
- Asset thumbnail browser/history, versions, provenance, and optimization
  workflow. Showroom thumbnail IMAGE Assets are supported through direct upload.

## Showroom V2 Publishing

- Live Showroom rows and placements are separate from a published showroom's
  optional `ShowroomDraft` working-copy snapshot.
- Opening a PUBLISHED/UNLISTED showroom in the Editor creates or loads the
  working copy. Save updates the complete working-copy snapshot and does not
  change public live data.
- Per-placement `overrides` are PostgreSQL configuration. Missing override
  fields mean inherit the Product default.
- Backend publish validation is authoritative. The validation endpoint is for
  an actionable preview; publish endpoints validate again.
- Working-copy publish uses one PostgreSQL transaction to replace live fields
  and placements, assign `thumbnailAssetId`, mark PUBLISHED, and delete the
  draft. Invalid publish preserves both live data and the working copy.
- Normal Save writes PostgreSQL only. Thumbnail capture/upload is a separate
  IMAGE Asset direct upload and is the only Showroom V2 Editor flow that writes
  R2.
- PostgreSQL and R2 do not form a distributed transaction. A READY but
  unreferenced thumbnail is retained for conservative manual cleanup.

---

## Asset Pipeline

**Purpose:** Tracks every storage object (GLB model, HDR file, image) through
its lifecycle from creation to READY, ensuring only validated assets are used
for published content.

**Data model — Asset:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | |
| `key` | string | Unique relative path, e.g. `models/product.glb` |
| `kind` | `AssetKind` | `MODEL`, `HDR`, `IMAGE`, `OTHER` |
| `status` | `AssetStatus` | `PENDING`, `READY`, `INVALID`, `MISSING` |
| `mimeType` | string? | Detected on validation |
| `sizeBytes` | int? | Detected on validation |
| `checksum` | string? | SHA-256 hex on validation |
| `metadata` | json? | glTF version, texture counts, etc. |
| `validationErrors` | string[]? | Validation failure details |
| `lastValidatedAt` | datetime? | Timestamp of last validation run |

**Status transitions:**
- `PENDING` → `READY` (validation passes) or `INVALID` (validation fails)
- `PENDING` → `MISSING` (upload cancelled)
- `READY` → `INVALID` (re-validation after object change)

**Validation rules per kind:**
- `MODEL` (`.glb`/`.gltf`): non-empty; `.glb` requires the `glTF` magic header (4 bytes).
- `HDR` (`.hdr`): non-empty; requires a Radiance/RGBE header (`#?RADIANCE` or `#?RGBE`).
- `IMAGE` (`.png`, `.jpg`, `.jpeg`, `.webp`): non-empty.
- `OTHER`: safe key, existing non-empty file.

**Relationships:**
- Product → Asset (model): `RESTRICT` (cannot delete a referenced Asset)
- Environment → Asset (HDR): `RESTRICT`

**Business rules:**
- Asset keys must be safe relative paths — no full URLs, traversal, backslashes, or empty segments.
- Referenced Assets (model/HDR in use) cannot be deleted or have incompatible key/kind changes.
- Normal public API requests never trigger storage reads; validation is an explicit Admin action.
- Optimization targets: GLB below 10 MB, HDR below 8 MB (ideally 2 MB).

**R2 direct-upload flow:**
1. Admin POSTs to `/api/admin/uploads` → backend reserves a PENDING Asset and returns a presigned PUT URL.
2. Browser PUTs the file directly to R2 `uploads/<unguessable-key>` with `If-None-Match: *`.
3. Admin POSTs to `/api/admin/uploads/:assetId/complete` → backend validates headers/magic and promotes to final key.
4. Asset becomes READY or INVALID. INVALID staged objects are deleted immediately.
5. Cancel marks the record MISSING and deletes the staged object.

See [ASSETS.md](./ASSETS.md) for naming conventions, current inventory, and optimization guidelines.

---

## Cloudflare R2 Integration

**Purpose:** Cloud object storage for production assets, replacing the local
filesystem for durable, CDN-served delivery.

**Architecture:**

| Component | Role |
| --- | --- |
| R2 bucket (`showroom-production-assets`) | Stores final-key validated objects |
| R2 `uploads/` prefix | Private staging area for unvalidated direct-upload bytes |
| Backend (AWS S3 SDK) | Validates, promotes, reads, and deletes objects via scoped API token |
| Cloudflare Worker (`workers/asset-proxy/`) | Read-only public proxy; blocks `uploads/`, write methods, and unsafe paths |

**Security requirements:**
- The R2 API token must be scoped to object read/write/delete only for this bucket.
  No bucket-management, CORS, or lifecycle permissions.
- The `uploads/` prefix must be blocked from public access (Worker blocks it; R2 custom domain must also block it).
- CORS must allow the exact Admin frontend origin for signed `PUT` and `HEAD` requests only.
- An R2 lifecycle rule must expire stale objects under `uploads/` (handles interrupted uploads).
- R2 credentials (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`) are backend-only.
  Never prefix with `VITE_`.

**Worker behavior:**
- Allows `GET`, `HEAD`, `OPTIONS` for safe asset paths.
- Always returns `404` for any path under `uploads/`.
- Returns `405` for write methods.
- Supports `Range` requests for progressive loading of large GLB/HDR files.
- Never lists the bucket.

**Operational state:** R2 account, bucket, CORS, lifecycle, and custom domain
configuration is **Unknown — requires user input**. See [AI_PROJECT_CONTEXT.md](./AI_PROJECT_CONTEXT.md)
for the full list of required external inputs.
