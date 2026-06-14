# Showroom V2 Implementation Status

**Last updated:** 2026-06-14 (Phase 6 Final complete — visitor experience closure)
**Reference spec:** `docs/SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md`

---

## Current Phase: Phase 6 Final - Visitor Experience Closure COMPLETE

---

## Phase 6 Final Completion Checklist

| Requirement | Status | Evidence |
|---|---|---|
| 26 missing V2 viewer CSS classes | ✅ Done | `index.css` viewer section appended; all classes verified via node scan |
| BUG-012: pointer-lock re-acquisition after modal close | ✅ Done | `needsRelockPrompt` state in `showroomV2ViewerStore.js`; `.v2-relock-hint` in `ViewerHud`; 8 unit tests in `viewerStore.test.js` |
| Share button in HUD | ✅ Done | `ShareButton` component in `ShowroomV2Viewer.jsx`; clipboard API + `.v2-copy-toast` |
| Dynamic OG/social metadata | ✅ Done | `useEffect` in `ShowroomV2Viewer.jsx` injects `og:title`, `og:description`, `og:image`; cleanup on unmount |
| BUG-021: empty showroom state | ✅ Done | `.v2-empty-hint` overlay when `placements.length === 0` + back link to `/showrooms` |
| Public viewer Playwright E2E | ✅ Done | `showroom-v2-viewer.spec.js` — 3 tests; added to `test:e2e:ci` |
| `viewerStore.test.js` unit tests | ✅ Done | 8 assertions; added to `test:unit` and release gate |

### Verification Results (2026-06-14 — Phase 6 Final)

| Suite | Result |
|---|---|
| Backend unit + integration tests | ✅ 130/130 pass |
| Worker tests | ✅ 12/12 pass |
| Frontend lint | ✅ 0 errors |
| Frontend build | ✅ Pass (existing 960KB chunk warning) |
| Frontend unit tests | ✅ 24/24 pass (roomGeometry + phase5Helpers + viewerStore) |
| Playwright E2E CI (`test:e2e:ci`) | ✅ 31/31 pass (28 previous + 3 new viewer tests) |
| `npm run release:verify` | ✅ Pass |
| `git diff --check` | ✅ Pass (CRLF warnings Windows-only) |

### Files Changed in Phase 6 Final

| Group | Files |
|---|---|
| CSS | `frontend/src/index.css` — 454-line viewer section appended |
| Store | `frontend/src/stores/showroomV2ViewerStore.js` — `needsRelockPrompt`, `setRelockPrompt`, updated `closeProductModal`, updated `init` |
| Viewer | `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` — BUG-012 wiring, `ShareButton`, OG metadata effect, BUG-021 empty state, `ViewerHud` updated |
| Tests | `frontend/tests/viewerStore.test.js` (new), `frontend/tests/showroom-v2-viewer.spec.js` (new) |
| Scripts | `frontend/package.json` — `test:unit` and `test:e2e:ci` updated |

### Known Limitations After Phase 6

| Item | Status |
|---|---|
| OG metadata requires JS execution — not visible to non-JS crawlers | Documented; SSR needed for full crawler support |
| Pointer lock not testable in headless Playwright | Accepted; store transitions verified via unit tests |
| Visitor preview camera position E2E | Deferred; bounds logic verified via unit tests |

---

## Current Phase: Phase 5 - Overrides and Publishing COMPLETE

---

## Phase 1 Acceptance Criteria

Per `SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md` section 22:

> - Fix draft snapshot loss and preview-token ordering.
> - Standardize `instanceLabel`.
> - Add Showroom V2 backend integration tests.
> - Make local/CI seed and release verification reliable.
> - Restore canonical asset availability.

---

## Phase 1 Completion Checklist

| Requirement | Status | Evidence |
|---|---|---|
| Fix draft snapshot loss (BUG-001) | ✅ Done | `showroomService.js`: `snapshot: true` added to draft select |
| Fix preview token ordering (BUG-003) | ✅ Done | `showroomRoutes.js`: preview check moved before status check |
| Standardize `instanceLabel` (frontend contract) | ✅ Done | `ShowroomEditorPage.jsx`, `PropertyPanel.jsx`, `ShowroomV2Viewer.jsx` |
| Add Showroom V2 backend integration tests (BUG-007) | ✅ Done | `backend/test/showrooms.integration.test.js` — 36 tests |
| Fix CI seed for local storage (BUG-005) | ✅ Done | `backend/prisma/seed.js`: graceful skip for non-r2 |
| Fix frontend lint errors — 7 errors (BUG-004) | ✅ Done | All lint errors resolved |
| Fix isBuiltIn field rejection (BUG-008) | ✅ Done | `showroomSchemas.js` + `adminRoomTemplateRoutes.js` |
| Fix clone product relation leak | ✅ Done | `adminShowroomRoutes.js`: exclude `product` from createMany |
| Restore canonical asset availability (BUG-006) | ✅ N/A | R2 confirmed populated: `binh-hoa` product + 7 environment HDRs all return 200. Legacy demo assets (chair/table) were intentionally deleted. |

---

## Files Changed

### Backend

| File | Change |
|---|---|
| `backend/src/lib/showroomService.js` | Added `snapshot: true` to `showroomAdminInclude` draft select (BUG-001) |
| `backend/src/routes/showroomRoutes.js` | Moved preview token check before PUBLISHED/UNLISTED guard (BUG-003); documented UNLISTED behavior |
| `backend/src/routes/adminShowroomRoutes.js` | Fixed clone to exclude `product` relation from `createMany` data |
| `backend/src/routes/adminRoomTemplateRoutes.js` | Destructure and pass `isBuiltIn` from validated body (BUG-008) |
| `backend/src/validation/showroomSchemas.js` | Added `isBuiltIn` to `roomTemplateCreateSchema` (BUG-008) |
| `backend/prisma/seed.js` | Skip R2 verification when `STORAGE_PROVIDER !== r2` (BUG-005) |
| `backend/test/showrooms.integration.test.js` | **New file** — 36 integration tests for Showroom V2 API (BUG-007) |

### Frontend

| File | Change |
|---|---|
| `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx` | `label` → `instanceLabel` in API serializer, placement init, and label update handler; removed unused `tempPlacementsRef`; fixed synchronous setState in useEffect |
| `frontend/src/showroom-v2/editor/PropertyPanel.jsx` | `label` → `instanceLabel` in display and input; removed unused `prefix` param from `Vec3Row` |
| `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` | `label` → `instanceLabel` in hover HUD; replaced `useMemo` with `useRef` for mutable vectors; `camera.position.set()` instead of direct property assignment |
| `frontend/src/stores/showroomV2ViewerStore.js` | Fixed empty catch block (added comment) |
| `frontend/src/showroom-v2/editor/EditorCanvas.jsx` | Removed synchronous `setTarget(null)` from effect body; cleanup handles reset |

---

## Tests Added

**`backend/test/showrooms.integration.test.js`** — 36 new integration tests:

- Showroom CRUD (create, read, update, delete)
- Placement create/update/delete with canonical `instanceLabel`
- Rejection of incorrect `label` field name
- Lifecycle transitions: DRAFT → PUBLISHED → UNLISTED → ARCHIVED → DRAFT
- Invalid transition rejections (409)
- Public access by status: PUBLISHED visible, UNLISTED accessible by direct URL, DRAFT/ARCHIVED 404
- Draft create, duplicate rejection, discard
- **BUG-001 regression**: `PATCH /draft` with subset fields preserves full snapshot
- **BUG-003 regression**: preview token returns draft snapshot for PUBLISHED showroom
- Atomic draft publish (replaces placements + clears draft)
- Clone with placements
- Room template CRUD and deletion protection
- `isBuiltIn` flag accepted in create
- Auth enforcement (401 without API key)
- Field-level validation errors

---

## Test Results (2026-06-14)

| Suite | Result |
|---|---|
| Backend unit + integration tests | ✅ 104/104 pass |
| Frontend lint | ✅ 0 errors |
| Frontend build | ✅ Pass (960KB chunk warning pre-existing) |
| Playwright E2E | ✅ 11/11 pass (1 skipped) |
| `git diff --check` | ✅ Pass (CRLF warnings Windows-only, not errors) |

---

## Open Issues After Phase 1

| ID | Severity | Description | Phase to fix |
|---|---|---|---|
| BUG-002 | High | UNLISTED behavior documented in code; confirmed intentional per spec sec 12.2 | Resolved (no code change needed) |
| BUG-010 | Medium | Playwright E2E tests depend on pre-seeded database | Phase 2 or post-Phase 1 |
| BUG-012 | Medium | Pointer lock not restored after V1 modal close | Phase 6 |
| BUG-013 | Medium | Spawn point Y ignored in viewer (always 1.7m) | Phase 4 |
| BUG-014 | Medium | No spawn point editor UI | Phase 4 |
| BUG-016 | Medium | Rotation unit display | Phase 3 |
| BUG-017 | Medium | No delete confirmation dialog | Phase 3 |
| BUG-018 | Medium | No undo/redo | Phase 3 |
| BUG-020 | Medium | modelAsset null in public product API | Separate fix |
| BUG-021 | Medium | Empty showroom shows no state | Phase 2/6 |

---

## Risks and Blockers

No blockers remain. R2 bucket is confirmed populated with production content. Demo data (chair/table/dawn/dusk) was intentionally deleted and is not a code issue.

---

## Phase 2 Completion Checklist

Per `SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md` section 22:

| Requirement | Status | Evidence |
|---|---|---|
| Dedicated full-screen route shell | ✅ Done | `AdminApp.jsx`: showroom-edit bypasses admin-shell entirely |
| `.v2-*` design system and responsive layout | ✅ Done | `index.css`: all `.v2-*` tokens, shell, topbar, sidebar, viewport, statusbar |
| Correct initial camera (inside room) | ✅ Done | `EditorCanvas.jsx`: camera `[0, 8, 9]` — inside front wall (Z=10.15) |
| Floor grid | ✅ Done | `EditorCanvas.jsx`: `<Grid>` from drei, 1m cells, 5m sections |
| World-axis orientation gizmo | ✅ Done | `EditorCanvas.jsx`: `<GizmoHelper>/<GizmoViewport>` bottom-right |
| Empty-room onboarding card | ✅ Done | Shows "Room is empty / Add a product..." when placements.length === 0 |
| Status bar | ✅ Done | Dirty state, placement count, selected object coords, keyboard hints |

### Browser QA (2026-06-14)

- ✅ Admin shell header absent — editor fills full viewport
- ✅ Grid visible — floor grid with 1m/5m major lines
- ✅ Camera inside room — floor and walls visible from interior perspective
- ✅ Onboarding card — "Room is empty" with correct instructions
- ✅ Status bar — saved state, placement count, keyboard shortcuts
- ✅ GizmoViewport — XYZ axes bottom-right corner
- ✅ All 7 products visible in product library
- ✅ Toolbar — Back, showroom name + DRAFT badge, T/R/S, Snap, Preview/Save/Publish

### R2 Product Import (2026-06-14)

Updated `importR2Products.js` to include all 7 products (was missing `decol-1` and `tu-nhac`). All 7 products now registered in local database as PUBLISHED with READY model assets.

---

## Phase 2 Extension: SpaceType System (2026-06-14)

### SpaceType Completion Checklist

| Requirement | Status | Evidence |
|---|---|---|
| `SHOWROOM_V2_PRODUCT_AND_UX_SPEC.md` updated with SpaceType section | ✅ Done | Section 11.0 (SpaceType system), 11.1 (INFINITE_STUDIO), updated 15.2 (roomConfig per type), Phase 2 scope |
| Prisma `ShowroomSpaceType` enum + `spaceType` field | ✅ Done | `schema.prisma`: enum + `@default(INFINITE_STUDIO)` on Showroom |
| Migration with backfill | ✅ Done | `20260614120000_add_showroom_space_type`: `TEMPLATE` for rows with templateId, `BOUNDED_ROOM` for others |
| Validation cross-field contract | ✅ Done | `showroomSchemas.js`: `superRefine` rejects INFINITE/BOUNDED + roomTemplateId; requires templateId for TEMPLATE |
| Routes: create/update/clone enforce contract | ✅ Done | `adminShowroomRoutes.js`: all three handlers validate effective spaceType+templateId |
| Draft snapshot includes `spaceType` | ✅ Done | `adminShowroomRoutes.js` draft create; PATCH allowed keys include `spaceType` |
| `serializeShowroom` includes `spaceType` | ✅ Done | Spread `{ ...showroom }` — no explicit change needed |
| Backend integration tests (8 scenarios) | ✅ Done | `showrooms.integration.test.js`: 44/44 pass |
| `roomGeometry.js`: `INFINITE_STUDIO_DEFAULTS` + `getInfiniteStudioConfig()` | ✅ Done | New defaults and config helper |
| `ShowroomV2Scene.jsx`: `InfiniteStudio` component | ✅ Done | Large white floor, ContactShadows, fog, soft studio lights; routing by `spaceType` |
| Fix `placement.label` → `placement.instanceLabel` in ShowroomV2Scene | ✅ Done | Lines 137 + 185 fixed |
| `EditorCanvas.jsx`: camera per spaceType | ✅ Done | INFINITE_STUDIO: `[0,3,8]`; BOUNDED_ROOM/TEMPLATE: `[0,8,9]` |
| `EditorCanvas.jsx`: grid size per spaceType | ✅ Done | `EditorHelpers` uses `workspaceRadius×2` for studio, room dims for others |
| `ShowroomEditorPage.jsx`: spaceType in status bar | ✅ Done | Muted label shows `"INFINITE STUDIO"` / `"BOUNDED ROOM"` / `"TEMPLATE"` |
| Frontend lint | ✅ Done | 0 errors |
| Frontend build | ✅ Done | Pass (960KB chunk warning pre-existing) |
| `git diff --check` | ✅ Done | CRLF warnings only (Windows, pre-existing) |

### Test Results (2026-06-14 — SpaceType)

| Suite | Result |
|---|---|
| Backend integration tests | ✅ 44/44 pass |
| Frontend lint | ✅ 0 errors |
| Frontend build | ✅ Pass |
| Playwright E2E | 15/26 pass — 11 pre-existing failures (BUG-010 `chair` product + product count mismatch from 7-product import; zero V2 regressions) |
| `git diff --check` | ✅ Pass |

### API Verification (2026-06-14)

Existing showroom `cmqclf5d60000s8uhujpkdx0b` backfilled correctly:
```
"spaceType": "BOUNDED_ROOM"
```
(Was created without `roomTemplateId`, so backfill rule applies.)

---

## Next Phase

**Phase 4: Room and navigation authoring**

- Add visual spawn-point and room-boundary authoring.
- Complete visitor preview/navigation parity.
- Keep the Phase 3 command and complete-snapshot contracts as the authoring foundation.

---

## Phase 3 Completion (2026-06-14)

### Three.js Editor pattern mapping

| Three.js Editor pattern | Showroom Editor application |
|---|---|
| Scene outliner is the selection and focus gateway | Placement-ID hierarchy with stable single-object selection, local visibility, duplicate, delete, and frame actions |
| Sidebar reflects the selected object | Right Inspector exposes General, Transform, Identity, asset readiness, and Behavior for the selected placement |
| TransformControls attach to the selected Object3D and commit once on drag end | Object-ref registry, deterministic detach on removal, drag-start capture, Escape reset, and one transform command on mouse-up |
| History uses undo/redo command stacks | Zustand business-snapshot commands for add, edit, transform, duplicate, delete, and showroom fields |
| Focus computes an object bounding box | Frame selected and frame all use `Box3` camera framing |

Showroom Editor keeps React, R3F, Zustand, and the Showroom API as its source of truth. It does not fork Three.js Editor or use Three.js branding/assets.

### Core authoring checklist

| Requirement | Status | Evidence |
|---|---|---|
| Scene hierarchy/outliner | Done | `ProductPanel.jsx`: room, spawn placeholder, placements, selection/focus, visibility, duplicate, and delete actions |
| Product Library readiness | Done | All admin products remain visible with lifecycle and model-asset readiness; Add is disabled without a READY model |
| Stable single-object selection | Done | Placement IDs remain authoritative across outliner, canvas, Inspector, history, and save |
| Stable TransformControls lifecycle | Done | `EditorCanvas.jsx`: mounted object registry, attach/detach lifecycle, one command per completed drag, Escape reset |
| Right Inspector | Done | Showroom General view plus selected-placement Transform, Identity, asset, Behavior, reset, duplicate, and remove |
| Duplicate and delete confirmation | Done | Confirmations are required; duplicate labels follow `Product`, `Product (2)`, ... |
| Command-based undo/redo | Done | Local commands with separate undo/redo stacks; save resets history |
| Camera framing | Done | Frame selected (`F`) and frame all (`Home`) |
| Keyboard shortcuts | Done | T/R/S, F, Home, Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+D, Delete/Backspace, Ctrl/Cmd+S, Escape |
| Complete validated working-snapshot persistence | Done | `PUT /api/admin/showrooms/:id/snapshot` validates the complete snapshot and transactionally replaces DRAFT or working-copy data |
| External-asset-independent tests | Done | E2E setup creates a valid minimal GLB; unavailable products use labeled procedural placeholders |

### Verification

| Suite | Result |
|---|---|
| Backend unit + integration tests | 115/115 pass |
| Frontend lint | Pass |
| Frontend build | Pass (existing 960KB GLTF chunk warning) |
| Playwright E2E | 25 pass, 2 skipped |
| Phase 3 browser flow | Pass: create/open, add, select, frame, transform, keyboard undo/redo, duplicate, delete, save, refresh |
| Phase 3 Console and Network assertions | Pass: no console errors and no HTTP responses >= 400 in the Phase 3 flow |
| Worker tests | Not run; no worker files or contracts changed |
| `git diff --check` | Pass (Windows line-ending warnings only) |

Chrome DevTools MCP was not available in this session. Direct Three.js Editor/GitHub research was completed, and browser verification used Playwright Chromium with explicit Console and Network assertions.

---

## Release Gate Stabilisation (2026-06-14)

### Problems found and fixed

| Problem | Root cause | Fix |
|---|---|---|
| `npm run release:verify` failed when `STORAGE_PROVIDER=r2` in `backend/.env` | `prisma/seed.js` reads `.env` via `dotenv/config` and throws when R2 data is not populated | Added `process.env.STORAGE_PROVIDER = "local"` in `release-verify.js` before spawning child processes; dotenv does not override pre-set env vars |
| `npm run release:verify` failed when port 4173 or 4100 already in use | `playwright.config.js` uses fixed default ports; `reuseExistingServer: false` causes hard error if port is occupied | Added `findFreePort()` in `release-verify.js` to assign ephemeral OS-allocated ports via `E2E_FRONTEND_PORT`/`E2E_BACKEND_PORT` before the Playwright step |
| `THREE.HDRLoader: Bad File Format: missing format specifier` in E2E browser logs | HDR fixtures written as bare `"#?RADIANCE\n"` — Three.js `HDRLoader` (formerly `RGBELoader`) also requires `FORMAT=` and dimension lines | Replaced stub with a complete 1×1 Radiance RGBE file in `setupE2EDatabase.js` and `runBackendTests.js`; backend header check (`#?RADIANCE`) still passes |
| `PCFSoftShadowMap has been deprecated` console warning in Three.js 0.184 | Three.js r184 deprecated `PCFSoftShadowMap` (constant 2); R3F Canvas `shadows={true}` sets that type implicitly | Changed `shadows` to `shadows="percentage"` (maps to `PCFShadowMap`) in `Scene.jsx` and `EditorCanvas.jsx` |
| `test:e2e:ci` too narrow — skipped HDR and Phase 3 editor verification | `test:e2e:ci` only ran `public-routes` and `admin` specs | Added `showroom.smoke.spec.js` and `showroom-v2-editor.spec.js` to `test:e2e:ci` in `frontend/package.json` |

### THREE.Clock deprecation — known dependency issue

- **Source:** `@react-three/fiber@9.6.1` calls `new THREE.Clock()` internally
- **Evidence:** `frontend/node_modules/@react-three/fiber/dist/events-f19bcc32.cjs.dev.js:1041`
- **Three.js change:** `THREE.Clock` deprecated in r183 in favour of `THREE.Timer`
- **Symptom:** `console.warn("THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.")` on every Canvas mount
- **Status:** Cannot be fixed without modifying `node_modules`. `@react-three/fiber@9.6.1` is the current latest release. The warning is `console.warn` (not `console.error`), so it does not trigger any test assertion failure.
- **Action:** No code change; documented here for tracking. Re-evaluate when R3F ships a patch release.

### Test results after stabilisation (2026-06-14)

| Suite | Result |
|---|---|
| Backend unit + integration tests | ✅ 115/115 pass |
| Worker tests | ✅ 12/12 pass |
| Frontend lint | ✅ 0 errors |
| Frontend build | ✅ Pass (existing 960KB GLTF chunk warning) |
| `npm run release:verify` (with `STORAGE_PROVIDER=r2` in `.env`) | ✅ Pass |
| Full Playwright E2E (`test:e2e`) | ✅ 25 pass, 2 skipped (R2 tests, intentional) |
| Playwright CI (`test:e2e:ci`) | ✅ 25 pass (now includes showroom + Phase 3 editor) |
| `git diff --check` | ✅ Pass (CRLF warnings Windows-only) |

### Remaining warnings

| Warning | Type | Fixable | Notes |
|---|---|---|---|
| `THREE.Clock: This module has been deprecated.` | `console.warn` | No (upstream) | From `@react-three/fiber@9.6.1`; does not fail tests |
| `WebGLProgram: Shader Error … CUBEUV_TEXEL_HEIGHT … cannot convert from 'const int' to 'highp float'` | `console.error` | No (upstream) | SwiftShader limitation in headless Playwright; not reproducible in real Chrome with GPU |
| 960KB GLTF chunk in frontend build | Build warning | Future | Pre-existing; tracked in AI_TODO |

---

## Phase 4 Completion (2026-06-14)

### Phase 4 Acceptance Criteria

| Criterion | Status | Evidence |
|---|---|---|
| Backend: roomConfig validation per spaceType | ✅ Done | `showroomSchemas.js`: `refineRoomConfigForSpaceType` + `nonZeroDirection`; 7 new integration tests |
| Visual spawn marker in editor | ✅ Done | `SpawnMarker` component in `ShowroomV2Scene.jsx` — green/blue cone+disc, editor-only |
| Spawn selectable from Scene outliner | ✅ Done | Spawn Point row in `ProductPanel.jsx` calls `selectSpawn()` |
| Spawn selectable from viewport (TransformControls) | ✅ Done | `EditorCanvas.jsx` registers spawn in objects map; TC attaches on selection |
| Spawn translate updates position | ✅ Done | `onSpawnTransformChange` in `SceneControls.onMouseUp` |
| Spawn rotate updates direction (normalized) | ✅ Done | `direction = [-sin(yaw), 0, -cos(yaw)]` — always unit length |
| Scale disabled for spawn | ✅ Done | `effectiveGizmoMode`: `scale` → `translate` when `isSpawnSelected`; keyboard `s` guard |
| SpawnInspector: position/yaw, reset, set-from-camera | ✅ Done | `PropertyPanel.jsx` `SpawnInspector`; `handleResetSpawn`, `handleSetSpawnFromCamera` in `ShowroomEditorPage.jsx` |
| Spawn edits join undo/redo | ✅ Done | `updateSpawnPoint` uses `runCommand`; E2E verified Ctrl+Z/Ctrl+Shift+Z |
| SpawnInspector always sends complete {position, direction} | ✅ Done | Fixed: spreads defaults instead of nullable `spawnPoint`; prevents 400 on new showrooms |
| Out-of-bounds warning | ✅ Done | `isOutOfBounds()` in `PropertyPanel.jsx`; workspace-radius for INFINITE_STUDIO |
| Room settings UI (INFINITE_STUDIO + BOUNDED_ROOM + TEMPLATE) | ✅ Done | `InfiniteStudioSettings`, `BoundedRoomSettings`; TEMPLATE uses bounded settings |
| Room settings join undo/redo | ✅ Done | `updateRoomConfig` uses `runCommand`; E2E verified fogDistance change + save |
| Create flow sends correct spaceType | ✅ Done | `ShowroomPages.jsx`: `spaceType: isTemplate ? "TEMPLATE" : form.spaceType` |
| Room Template Admin UI: list, create, edit, delete | ✅ Done | `RoomTemplatesPage.jsx` at `/admin/room-templates` |
| Room Template: built-in read-only | ✅ Done | Backend returns 409 on modify/delete; frontend shows "Read-only" |
| Room Template: delete blocked when in use | ✅ Done | Backend 409 if active showrooms reference template |
| Room Template: asset readiness + usage count | ✅ Done | `_count.showrooms` returned by backend; "Showrooms" column added to table |
| BUG-013: Viewer spawn Y and direction | ✅ Done | `ShowroomV2Viewer.jsx`: `eyeY` from config; `camera.lookAt` with spawn direction; Y preserved during movement |
| Preview mode FPS parity | ✅ Done | `PreviewFpsMovement`: same spawn Y, direction, speed; INFINITE_STUDIO visitorRadius bounds; BOUNDED_ROOM logical bounds |
| Public Viewer FPS parity (INFINITE_STUDIO visitorRadius) | ✅ Done | `FpsMovement` in `ShowroomV2Viewer.jsx` now calls shared `getMovementBounds(spaceType, roomConfig, collisionEnabled)` — same bounds logic as preview |
| `getMovementBounds` shared helper | ✅ Done | `roomGeometry.js`: single source of truth for movement bounds across editor preview and public viewer; 6 unit tests |
| Camera save/restore on Preview toggle | ✅ Done | `CameraStateManager` inside Canvas saves/restores on `isPreviewMode` change |
| Preview does not modify working snapshot | ✅ Done | `setPreviewMode` does not touch `isDirty`; E2E verified "Saved" persists after preview exit |
| `collisionDefault` respected as initial viewer state | ✅ Done | Viewer store `init()` sets `collisionEnabled` from `roomConfig.collisionDefault ?? true`; Preview uses same default |
| Backend integration tests (Phase 4) | ✅ Done | 7 tests: valid/invalid roomConfig per spaceType, zero direction rejection, round-trip persistence |
| E2E: spawn authoring, room settings, preview, persistence | ✅ Done | Phase 4 test in `showroom-v2-editor.spec.js` |
| E2E: Room Template CRUD smoke flow | ✅ Done | `showroom-v2-editor.spec.js`: create, verify usage count=0, edit, delete |
| `localStorageProvider.ensureReady()` creates storage dir | ✅ Done | `mkdir({recursive:true})` + `access(R_OK|W_OK)`; health check passes on fresh installs |

### Files Changed in Phase 4 (including final review fixes)

#### Backend

| File | Change |
|---|---|
| `backend/src/validation/showroomSchemas.js` | `nonZeroDirection` validator; `refineRoomConfigForSpaceType` cross-field check |
| `backend/test/showrooms.integration.test.js` | 7 new Phase 4 integration tests |
| `backend/src/lib/storageProviders/localStorageProvider.js` | `ensureReady()`: `mkdir({recursive:true})` instead of `access()` — creates storage dir if missing |
| `backend/scripts/verify-migrations.js` | Health check retries: 50 → 100 (10s window) |

#### Frontend

| File | Change |
|---|---|
| `frontend/src/stores/showroomV2EditorStore.js` | `selectedSpawn`, `selectSpawn()`, `updateSpawnPoint()`, updated `clearSelection()`, `selectPlacement()` |
| `frontend/src/stores/showroomV2ViewerStore.js` | `init()` sets `collisionEnabled` from `roomConfig.collisionDefault ?? true` |
| `frontend/src/showroom-v2/ShowroomV2Scene.jsx` | `SpawnMarker` component; `yawFromDirection` helper |
| `frontend/src/showroom-v2/editor/EditorCanvas.jsx` | `PreviewFpsMovement` (with INFINITE_STUDIO visitorRadius bounds), `CameraStateManager`, spawn in `TransformControls`, `PreviewCrosshairRaycaster`; `collisionDefault ?? true` |
| `frontend/src/showroom-v2/editor/PropertyPanel.jsx` | `SpawnInspector` (fixed: always sends position+direction), `InfiniteStudioSettings`, `BoundedRoomSettings`, `ColorInput` |
| `frontend/src/showroom-v2/editor/ProductPanel.jsx` | Spawn Point row clickable, `selected` styling |
| `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx` | Spawn handlers: `handleSelectSpawn`, `handleUpdateSpawnPoint`, `handleResetSpawn`, `handleSetSpawnFromCamera` |
| `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` | BUG-013 fix: spawn Y from config; spawn direction applied; Y preserved during movement; now uses `getMovementBounds` for INFINITE_STUDIO visitorRadius |
| `frontend/src/admin/RoomTemplatesPage.jsx` | **New** — Room Template CRUD admin page; Showrooms usage count column |
| `frontend/src/admin/AdminApp.jsx` | `/admin/room-templates` route + nav link |
| `frontend/src/admin/ShowroomPages.jsx` | `spaceType` form state; `TEMPLATE` sent when template selected |
| `frontend/tests/showroom-v2-editor.spec.js` | Phase 4 E2E (spawn, preview, room settings, persistence) + Room Template CRUD smoke test |
| `frontend/src/showroom-v2/roomGeometry.js` | Added `getMovementBounds(spaceType, roomConfig, collisionEnabled)` shared helper |
| `frontend/tests/roomGeometry.test.js` | **New** — 13 `node:test` unit tests for `getRoomDimensions`, `getInfiniteStudioConfig`, `getRoomBounds`, `getMovementBounds` |
| `frontend/package.json` | Added `test:unit` script: `node --test tests/roomGeometry.test.js` |
| `scripts/release-verify.js` | Added `frontend unit tests` step before lint |

### Test Results (2026-06-14 — Phase 4 final)

| Suite | Result |
|---|---|
| Backend unit + integration tests | ✅ 122/122 pass |
| Worker tests | ✅ 12/12 pass |
| Frontend lint | ✅ 0 errors |
| Frontend build | ✅ Pass (existing 960KB chunk warning) |
| Frontend unit tests | ✅ 13/13 pass (`node --test`) |
| `npm run release:verify` (28 steps incl. unit+E2E) | ✅ 28/28 pass |
| `git diff --check` | ✅ Pass (CRLF warnings Windows-only) |

### Known Deferred Items (Phase 5/6)

| Item | Reason for deferral |
|---|---|
| Pointer-lock restoration after V1 modal (BUG-012) | Browser security requires fresh user gesture; Phase 6 |
| Preview camera position verification via E2E | Playwright headless cannot pointer-lock; movement clamping verified via unit tests + code review |

---

## Phase 5: Overrides and Publishing (2026-06-14)

**Status:** Complete and release-closed. All known Phase 5 implementation
blockers are resolved and the final release gate passes.

### Delivered Behavior

| Area | Status | Current behavior |
|---|---|---|
| Placement override editing | Done | Inspector supports `environmentId`, `colorId`, `materialId`, `hotspotsVisible`, `tourAvailable`, and `introAnimation`; removing a value means inherit |
| Override persistence | Done | Overrides participate in the existing complete snapshot, dirty state, undo/redo, save, and reload flow |
| Runtime override handoff | Done | V2 placement passes normalized overrides into the V1 modal; environment, color, material, hotspot visibility, tour availability, and intro behavior are applied with stale-reference fallback |
| Publish validation API | Done | `POST /api/admin/showrooms/:id/validate-publish` returns `{ valid, issues }`; invalid publish endpoints return `422` with structured issues |
| First publish validation | Done | `PATCH /api/admin/showrooms/:id/publish` re-validates DRAFT content before changing status |
| Working-copy publish validation | Done | `POST /api/admin/showrooms/:id/draft/publish` re-validates the stored snapshot; invalid drafts are preserved |
| Working-copy lifecycle UI | Done | Published/UNLISTED showrooms load or create a working copy; banner, Save, Preview mode, Discard, and Publish actions are available |
| Transactional draft publish | Done | Placement replacement, live showroom update including `thumbnailAssetId`, status/timestamps, and draft deletion run in one Prisma transaction |
| Thumbnail capture/upload | Done | Capture temporarily applies the exact configured spawn position/direction, renders stable frames, restores the editor camera, and uploads through the existing R2 direct-upload Asset pipeline |
| Public thumbnail delivery | Done | Admin/public serialization resolves `thumbnailUrl` through the active storage provider; missing thumbnails return `null` and the listing uses its placeholder |

### Authoritative Publish Validation

The backend currently validates:

- non-empty showroom name;
- TEMPLATE reference and READY template MODEL Asset;
- optional thumbnail reference exists, is `IMAGE`, and is `READY`;
- every referenced Product exists and is `PUBLISHED`;
- every complete snapshot field, room config/spawn point, and placement
  transform passes `showroomSnapshotSchema`;
- each Product has a READY MODEL Asset;
- override `environmentId`, `colorId`, and `materialId` references exist.

The structured issue shape is:

```json
{
  "code": "OVERRIDE_INVALID_COLOR",
  "path": "products[product-id].overrides.colorId",
  "message": "Color override ... is not valid ...",
  "productId": "product-id",
  "productName": "Product name"
}
```

The frontend validation dialog is a convenience only. Both publish endpoints
perform their own backend validation.

### Persistence And Transaction Boundaries

- PostgreSQL is the source of truth for live showroom fields, placements,
  overrides, complete working-copy snapshots, lifecycle state, and
  `thumbnailAssetId`.
- A normal Editor Save writes PostgreSQL only. It does not create or update an
  R2 object.
- R2 changes only when the browser uploads a binary thumbnail through the Asset
  direct-upload pipeline.
- Thumbnail upload completes before snapshot save or publish. PostgreSQL and R2
  do not participate in a distributed transaction.
- Working-copy publish validates before the transaction, then atomically
  replaces live placements and fields, assigns the thumbnail reference, marks
  the showroom PUBLISHED, and deletes the draft.
- A validation or database transaction failure leaves the live version and
  working copy unchanged.

### Thumbnail Failure And Orphan Policy

- Upload uses canonical versioned keys:
  `showrooms/<showroom-id>/thumbnails/<timestamp>-<uuid>.png`.
- The current thumbnail remains referenced until the new IMAGE Asset reaches
  READY and the complete snapshot is saved/published.
- Failed or abandoned staged uploads follow the existing `uploads/` cleanup and
  R2 lifecycle policy.
- If upload completion succeeds but the subsequent PostgreSQL save/publish
  fails, the READY IMAGE Asset may be orphaned. Current code keeps it for
  conservative manual cleanup; it does not automatically delete a potentially
  referenced Asset.

### Deferred After Phase 5

| Gap | Impact / next action |
|---|---|
| Existing READY IMAGE selection is not exposed in the Showroom Inspector | Current manual flow uploads a new image only |
| READY thumbnail orphan cleanup is manual | Add conservative reporting/cleanup tooling if operationally needed |
| Direct visual assertion of the captured PNG camera pose | Headless Playwright does not reliably inspect WebGL output; exact pose/capture orchestration is covered by deterministic helper tests |

Dynamic OG/social metadata, pointer-lock restoration, mobile viewer support,
image optimization/jobs, collaborative editing, and a PostgreSQL/R2 distributed
transaction remain deferred.

### Files Changed (Phase 5)

| Group | Files |
|---|---|
| Backend contracts | `backend/src/routes/adminShowroomRoutes.js`, `backend/src/lib/showroomService.js` |
| Backend tests/audit | `backend/test/showrooms.integration.test.js`, `backend/test/audit.integration.test.js`, `backend/src/middleware/audit.js`, `backend/src/lib/audit.js` |
| Editor and runtime | `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx`, `PropertyPanel.jsx`, `EditorCanvas.jsx`, `thumbnailCapture.js`, `frontend/src/showroom-v2/runtimeOverrides.js`, `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`, `frontend/src/ShowroomBootstrap.jsx`, `frontend/src/stores/showroomStore.js` |
| Frontend API and tests | `frontend/src/admin/showroomAdminApi.js`, `frontend/tests/showroom-v2-editor.spec.js`, `frontend/tests/phase5Helpers.test.js` |

### Verification Results

| Check | Result |
|---|---|
| Backend integration run | Pass: 130/130 tests |
| Frontend lint | Pass: 0 errors |
| Frontend build | Pass; existing large-chunk warning remains |
| Frontend unit tests | Pass: 16/16, including runtime overrides and spawn capture pose |
| Focused Phase 5 Playwright | Pass; Discard confirms and restores live state |
| `npm run release:verify` | Pass |
| R2 production verification/cleanup | Release verification uses local storage; no R2 test object was created |
| `git diff --check` | Pass; Windows LF-to-CRLF notices only |
| Final worktree status | Phase 5 changes prepared for the intentional closeout commit |
