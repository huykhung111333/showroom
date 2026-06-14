# Local Development Resources

Local source assets, customer references, and temporary test fixtures belong in:

```text
C:\Study\showroom\local-storages-for-dev
```

The complete directory is intentionally ignored by Git. Do not place the only
copy of an important production asset there. Production-ready assets must
eventually be uploaded through the Asset pipeline and stored in R2.

## Directory Map

```text
local-storages-for-dev/
  00-inbox/
  fixtures/
    models/
    environments/
    room-templates/
    thumbnails/
  production-candidates/
    products/
    environments/
    room-templates/
    thumbnails/
  branding/
    logos/
    fonts/
    colors/
    icons/
  ux-references/
    editor/
    infinite-studio/
    viewer/
    videos/
  specifications/
  licenses/
  rejected/
```

## Usage

### `00-inbox`

Temporary landing area for unclassified files. Move each file into the correct
directory after checking its purpose, ownership, format, and license.

### `fixtures`

Small, deterministic assets intended for local development and automated tests.

- Models should preferably be `.glb`, below 1-2 MB, Y-up, meter-scaled, and
  centered near the origin.
- Environment fixtures should preferably be `.hdr`, around 1-2 MB.
- Room templates should document scale, origin, floor level, and whether a
  collision mesh exists.
- Fixtures must have a known license before being copied into tracked test
  directories.

### `production-candidates`

Assets being evaluated for eventual upload to R2. Organize product assets in a
directory named after the stable product ID.

Recommended product layout:

```text
production-candidates/products/<product-id>/
  model/
  textures/
  thumbnails/
  source/
  notes.md
```

Do not use these files directly as production URLs.

### `branding`

Customer-provided logos, fonts, colors, and icon references. Add license or
ownership evidence under `licenses/`.

### `ux-references`

Screenshots and short videos showing the desired Editor, Infinite Studio, and
Viewer experience. Add a short note describing what should be copied and what
should be avoided.

### `specifications`

Customer-provided briefs, measurements, naming conventions, product mappings,
and other source documents that may contain private information.

### `licenses`

Store license files, attribution requirements, source URLs, and proof that each
external asset can be used.

### `rejected`

Assets that should not be used because of licensing, size, quality, orientation,
or compatibility problems. Add a note explaining the rejection reason.

## Naming Rules

- Use lowercase ASCII names with hyphens.
- Avoid spaces and version words such as `final-final`.
- Use explicit versions when needed: `chair-model-v1.glb`.
- Keep the stable product ID in the directory name.
- Never place credentials, API keys, or environment files here.

## Minimum Resources Recommended Before Phase 3

- Two small product GLB fixtures with different dimensions.
- One small HDR fixture.
- One Infinite Studio visual reference.
- Screenshots or video showing the preferred Three.js Editor interactions.
- Logo, color, and typography direction.
- License/source notes for every external asset.
