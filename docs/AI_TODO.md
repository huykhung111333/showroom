# AI TODO

Last audited: 2026-06-14 (Phase 5 release-closed; Phase 6 public viewer core delivered)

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
- **Phase 4 complete**: Room settings (INFINITE_STUDIO / BOUNDED_ROOM / TEMPLATE), visual spawn marker, SpawnInspector, preview FPS parity, shared `getMovementBounds` helper, Room Template CRUD admin, `collisionDefault` initial viewer state, backend spaceType-aware validation, 28/28 release gate.
- **Phase 5 release-closed**: Runtime-safe overrides including `tourAvailable`, spawn-based thumbnail capture, full-snapshot structured publish validation, transactional working-copy publish, Showroom lifecycle audit events, public `thumbnailUrl`, and a passing final `npm run release:verify`.
- **Phase 6 public viewer core** (delivered alongside Phase 4/5): Public FPS pointer-lock (`PointerLockControls`), center-screen crosshair + hover label (`FpsCrosshairRaycaster`, `ViewerHud`), product detail overlay (`ProductModalOverlay` with override passthrough from Phase 5), per-showroom collision toggle button visible to all visitors, mobile guard screen, enter-to-explore hint.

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

### Phase 6 (Showroom V2 public visitor experience — remaining gaps)

The core public visitor experience is shipped: FPS walk, pointer-lock, crosshair,
hover label, collision toggle, product overlay, override passthrough, and mobile guard.

Remaining work:

- **Pointer-lock re-acquisition after modal close** (BUG-012): browser security requires a fresh user gesture; currently users must click the viewport again. Requires a UX solution (e.g. a re-enter prompt).
- **Visitor preview camera position E2E**: full round-trip proof that preview spawn lands at the configured position requires Playwright pointer-lock or a headless flag. Deferred; movement bounds verified via unit tests.
- **Dynamic OG/social metadata**: `thumbnailUrl` is public but the SPA does not generate crawler-visible per-showroom `<meta og:image>` tags.
- **Existing IMAGE asset picker**: thumbnail workflow currently upload-only; selecting an existing READY IMAGE Asset from the store is not exposed.

### Production / Infrastructure

1. Optimize `dawn.hdr` (~97 MB → target < 8 MB), `dusk.hdr` (~25.8 MB → < 8 MB),
   and `product.glb` (~34.7 MB → < 10 MB); use `gltf-transform optimize` for GLB
   and downscale HDR to 2K; verify visual quality before replacement.
2. Verify R2 end-to-end with one pilot asset (CORS, lifecycle rule for `uploads/`,
   Worker delivery) before flipping `STORAGE_PROVIDER=r2` on Render.
3. Remove duplicated frontend/backend runtime assets from `frontend/public/` only
   after the canonical production delivery path (R2) is verified end-to-end.
4. Replace shared Admin key with secure sessions, roles, rate limits, and
   individual actor attribution before broad production access.
5. Add rate limiting (`express-rate-limit`) to all API endpoints — none exists
   currently; admin endpoints are especially exposed.
6. Resolve the backend Prisma dev-dependency advisory without a breaking
   downgrade; re-run `npm audit` after a compatible upstream release.
7. Establish production backups (PostgreSQL restore drill), monitoring alerts
   (confirm Sentry DSN), release checklist, and rollback ownership.
8. Add visual regression and full WebGL showroom CI coverage where runner GPU
   stability permits.

## Cleanup

- Remove `react.svg` and `vite.svg` from `frontend/public/` — confirmed unreferenced
  in `frontend/src/` per `docs/ASSETS.md:24-25`.
- THREE.Clock deprecation warning: `@react-three/fiber@9.6.1` uses the deprecated `THREE.Clock`
  internally. Cannot fix without modifying node_modules. Re-evaluate when R3F ships a patch.
  PCFSoftShadowMap warning: **Fixed** — `Scene.jsx` and `EditorCanvas.jsx` now use `shadows="percentage"`
  which maps to `PCFShadowMap` (not deprecated).
- Remove legacy `Product.modelUrl` and `Environment.hdrUrl` columns after production
  confirms all records have non-null Asset relations.

## Showroom Deferred (Post Phase 6)

- **Pointer-lock re-acquisition after modal close** (BUG-012): moved to Phase 6 remaining above.
- **Visitor preview camera position E2E**: moved to Phase 6 remaining above.
- **READY thumbnail orphan reporting/cleanup**: Retain unreferenced READY IMAGE assets conservatively until reference checks and retention requirements are defined.
- **Dynamic OG/social metadata**: moved to Phase 6 remaining above.
- **Existing IMAGE asset picker and image processing jobs**: thumbnail workflow is upload-only; selecting an existing READY IMAGE Asset from the store is not exposed.

## Future Ideas

- Visual hotspot placement and camera capture tools.
- Drag-and-drop tour step ordering.
- Per-mesh/material variant mapping.
- Rich room layouts/collision and quality presets.
- Asset thumbnails, versions, provenance, and optimization jobs.
- Localization / i18n support.
- User favorites.
- User analytics and content lifecycle audit dashboard.

