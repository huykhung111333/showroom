# AI TODO

Last audited: 2026-06-14 (Medium-term: JWT auth, asset optimization, R2 pilot complete)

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
- **Phase 6 Final — Visitor Experience Closure** (2026-06-14): 26 missing V2 viewer CSS classes defined; **BUG-012 fixed** (pointer-lock re-acquisition prompt `needsRelockPrompt` state + `.v2-relock-hint` overlay); share button in HUD (`ShareButton`, `.v2-share-btn`, clipboard API + toast); dynamic OG/social metadata injection (`og:title`, `og:description`, `og:image`, `document.title` on showroom load, cleanup on unmount); **BUG-021 fixed** (empty showroom state with `.v2-empty-hint`); public viewer Playwright E2E spec (`showroom-v2-viewer.spec.js`, 3 tests); `viewerStore.test.js` unit tests (8 assertions) added to `test:unit` and release gate.
- **Short-term Cleanup and Hardening** (2026-06-14): `express-rate-limit` added to backend — general 100 req/min on all `/api/*`, admin 20 req/min on `/api/admin/*`, skipped in `NODE_ENV=test`; E2E backend now receives `NODE_ENV=test`; existing IMAGE asset picker added to showroom thumbnail inspector (`AssetPickerModal` in `PropertyPanel.jsx`, `handleChooseExistingThumbnail` in `ShowroomEditorPage.jsx`, CSS `v2-asset-picker-*`). 31/31 release gate.
- **Medium-term JWT Auth** (2026-06-14): Replaced static `ADMIN_API_KEY` with JWT + bcrypt. `POST /api/admin/auth` issues 24h Bearer tokens (`jsonwebtoken` + `bcryptjs`); `x-admin-api-key` fallback kept in `NODE_ENV=test` only. Admin login screen replaced with username/password form. `generateAdminCredentials.js` script for `.env` setup. `showroomAdminApi.js` updated to use `Authorization: Bearer`. E2E test helpers updated for the new login flow. 31/31 release gate.
- **Medium-term Asset Optimization Scripts** (2026-06-14): `verifyAssetSizes.js` — read-only table of READY assets with size flags (HDR > 8 MB, MODEL > 10 MB). `optimizeAssets.js` — `--dry-run` flag, per-asset download → backup (`.original.ext`, never overwrite) → GLB optimization via gltf-transform `dedup/prune/quantize` → HDR via ffmpeg if available → re-upload if saving ≥ 20% → DB update. 31/31 release gate.
- **Medium-term R2 Pilot** (2026-06-14): `verifyR2Pilot.js` — 7-check end-to-end script (env vars, connectivity, write, Worker read, CORS GET, CORS preflight, cleanup). `docs/R2_PRODUCTION_SETUP.md` — env vars, CORS config, lifecycle rule, Worker binding, pre-flight checklist, rollback. 31/31 release gate.

## In Progress

- Asset relation rollout still retains legacy key columns.
- Run `optimizeAssets.js` on production assets once R2 or local storage has real large assets.
- Flip `STORAGE_PROVIDER=r2` after running `verifyR2Pilot.js` with real credentials.
- Production operational configuration outside the repository.

## Blocked

- Production domains/providers/credentials:
  **Unknown - requires user input**
- Production Admin credentials: generate with `node scripts/generateAdminCredentials.js <password>` and set `JWT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` in production environment.
- Backup retention, restore owner, and release owner:
  **Unknown - requires user input**
- Performance targets and expected traffic:
  **Unknown - requires user input**

## Next Priorities

### Phase 6 (Showroom V2 public visitor experience — COMPLETE)

All Phase 6 visitor-facing gaps are closed. Remaining open items are production
infrastructure decisions and admin workflow improvements.

Closed in Phase 6 Final:
- ~~**BUG-012** Pointer-lock re-acquisition after modal close~~ — **Fixed**: `needsRelockPrompt` state + `.v2-relock-hint` overlay.
- ~~**Dynamic OG/social metadata**~~ — **Done**: `og:title`, `og:description`, `og:image` injected on load (SPA-only; see limitation note below).
- ~~**Share button in HUD**~~ — **Done**: `ShareButton` copies URL to clipboard with toast.
- ~~**BUG-021** Empty showroom state~~ — **Fixed**: `.v2-empty-hint` overlay with back link.
- ~~**Zero public viewer E2E coverage**~~ — **Fixed**: `showroom-v2-viewer.spec.js` (3 tests, included in CI).
- ~~**26 missing V2 viewer CSS classes**~~ — **Fixed**: added to `index.css` viewer section.

Still deferred:
- **Visitor preview camera position E2E**: full round-trip proof requires Playwright pointer-lock or headless flag. Movement bounds verified via unit tests.
- **Existing IMAGE asset picker**: thumbnail workflow is upload-only; selecting an existing READY IMAGE Asset from the store is not exposed.
- **OG metadata SSR**: current implementation requires JS execution; crawlers without JS will not see tags. SSR/edge rendering needed for full crawler support — requires product/infra decision.

### Production / Infrastructure

1. ~~Optimize large assets (HDR, GLB)~~ — **Scripts ready**: run `node scripts/verifyAssetSizes.js` to identify oversized assets, then `node scripts/optimizeAssets.js --dry-run` before running live. Requires production assets to be loaded.
2. ~~Verify R2 end-to-end~~ — **Script ready**: run `STORAGE_PROVIDER=r2 node scripts/verifyR2Pilot.js` with real credentials in `backend/.env`, then set `STORAGE_PROVIDER=r2` in production. See `docs/R2_PRODUCTION_SETUP.md`.
3. Remove duplicated frontend/backend runtime assets from `frontend/public/` only
   after the canonical production delivery path (R2) is verified end-to-end.
4. ~~Replace shared Admin key with secure sessions and individual actor attribution~~ — **Done**: JWT + bcrypt login; `generateAdminCredentials.js` for credential setup.
5. ~~Add rate limiting (`express-rate-limit`) to all API endpoints~~ — **Done**: 100 req/min general, 20 req/min admin, skipped in test.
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

- **Visitor preview camera position E2E**: Playwright headless cannot acquire pointer lock; movement clamping verified via unit tests.
- **READY thumbnail orphan reporting/cleanup**: Retain unreferenced READY IMAGE assets conservatively until reference checks and retention requirements are defined.
- **OG metadata SSR**: SPA-only meta injection implemented; full crawler support needs SSR or edge rendering (product/infra decision).
- ~~**Existing IMAGE asset picker**~~ — **Done**: `AssetPickerModal` in PropertyPanel.jsx; selecting from READY IMAGE assets now available in showroom thumbnail section.

## Future Ideas

- Visual hotspot placement and camera capture tools.
- Drag-and-drop tour step ordering.
- Per-mesh/material variant mapping.
- Rich room layouts/collision and quality presets.
- Asset thumbnails, versions, provenance, and optimization jobs.
- Localization / i18n support.
- User favorites.
- User analytics and content lifecycle audit dashboard.

