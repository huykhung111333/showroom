# AI TODO

Last audited: 2026-06-13

## Completed

- Public website, product listing, and product detail routes.
- Multi-product 3D showroom and legacy URL migration.
- API-backed product config with runtime validation and local fallback.
- Orbit, walk, focus, hotspots, guided tour, variants, environments, share URL,
  screenshot, fullscreen, loading, and asset failure fallback.
- Product, Environment, and Asset Admin pages.
- Product draft/publish/unpublish/archive lifecycle.
- Local/R2 storage abstraction and asset validation.
- R2 presigned direct-upload state flow and read-only public Worker.
- PostgreSQL schema, migrations, seed, integration tests, CI, and smoke tests.
- Optional frontend/backend Sentry wiring and request IDs.
- Initial deployment, asset pipeline, Admin, and optimization docs.

## In Progress

- Asset relation rollout still retains legacy key columns.
- Production asset optimization and R2 migration.
- Production operational configuration outside the repository.

## Blocked

- Production domains/providers/credentials:
  **Unknown - requires user input**
- Production Admin authentication choice:
  **Unknown - requires user input**
- Backup retention, restore owner, and release owner:
  **Unknown - requires user input**
- Performance targets and expected traffic:
  **Unknown - requires user input**

## Next Priorities

1. Optimize `dawn.hdr` (~97 MB), `dusk.hdr` (~25.8 MB), and
   `product.glb` (~34.7 MB); verify visual quality before replacement.
2. Remove duplicated frontend/backend runtime assets only after the canonical
   production delivery path is verified.
3. Replace shared Admin key with secure sessions, roles, rate limits, and
   individual actor attribution before broad production access.
4. Resolve the backend Prisma dev-dependency advisory without a breaking
   downgrade; re-run `npm audit` after a compatible upstream release.
5. Establish production backups, restore test, monitoring alerts, release
   checklist, and rollback ownership.
6. Add visual regression and full WebGL showroom CI coverage where runner GPU
   stability permits.

## Future Ideas

- Visual hotspot placement and camera capture tools.
- Drag-and-drop ordering.
- Per-mesh/material variant mapping.
- Rich room layouts/collision and quality presets.
- Asset thumbnails, versions, provenance, and optimization jobs.
- User analytics and content lifecycle audit dashboard.

