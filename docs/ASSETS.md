# Assets

Last audited: 2026-06-13

## Current Runtime Assets

| Relative key | Kind | Approximate size | Duplicated |
| --- | --- | ---: | --- |
| `hdr/dawn.hdr` | HDR | 97.18 MB | backend storage + frontend public |
| `hdr/dusk.hdr` | HDR | 25.78 MB | backend storage + frontend public |
| `models/product.glb` | MODEL | 34.74 MB | backend storage + frontend public |
| `models/table.glb` | MODEL | 8.22 MB | backend storage + frontend public |

The frontend also contains starter/UI assets such as `favicon.svg`,
`icons.svg`, `hero.png`, `react.svg`, and `vite.svg`. `react.svg` and
`vite.svg` have no references in `frontend/src`; removal was not performed.

## Storage Structure

```text
backend/storage/
  hdr/
  models/

frontend/public/
  hdr/       local fallback/static copies
  models/    local fallback/static copies

R2:
  uploads/   private staged direct uploads
  <final relative keys>  public only after validation/promotion
```

## Database Asset Model

Asset records contain key, kind, status, MIME type, size, checksum, metadata,
validation errors, and validation timestamp. Product MODEL and Environment HDR
relations point to Asset records. Public URLs are generated at response time.

Statuses: `PENDING`, `READY`, `INVALID`, `MISSING`.

## Naming Conventions

- Use safe relative paths only; no full URLs, traversal, backslashes, or empty
  path segments.
- Existing simple keys: `models/product.glb`, `hdr/dawn.hdr`.
- Pilot/versioned convention:
  `products/<slug>/models/model-v<version>.glb`.
- Recommended extensions:
  - MODEL: `.glb`, `.gltf`
  - HDR: `.hdr`
  - IMAGE: `.png`, `.jpg`, `.jpeg`, `.webp`

## Validation Rules

- Every asset must exist and be non-empty.
- GLB requires the `glTF` magic header.
- HDR requires a Radiance/RGBE header.
- Declared upload kind, extension, content type, and size are checked before
  signing; actual metadata/header is checked on completion.
- Invalid/oversized staged uploads never become READY and are deleted after the
  INVALID result is persisted.

## Asset Flow

Admin creates/validates an Asset record or uploads directly to R2. Only READY
MODEL/HDR assets can be used for Product publish or default Environment actions.
Normal public API reads do not inspect storage.

## Optimization Rules

- Target primary GLB below 10 MB where visual quality permits.
- Target HDR below 8 MB; existing optimization doc suggests 2 MB where possible.
- Remove unused meshes/materials/textures/animations/cameras/lights.
- Prefer 1K/2K textures and compressed formats where browser support permits.
- Compare optimized assets visually and functionally before publishing.
- Keep originals in an external source-asset archive:
  **Unknown - requires user input**

## Risks

- `dawn.hdr` and `product.glb` are major bandwidth/decode bottlenecks.
- Static copies roughly double repository/runtime asset storage.
- No thumbnail/version/provenance model exists.
- Local storage has no built-in durability/versioning/CDN.
- R2 lifecycle/custom domain/current production contents:
  **Unknown - requires user input**

