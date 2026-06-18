# Product Visual Editor — Implementation Plan

Generated from `SPEC.md` on 2026-06-18.

## Phase 1 — Draft Creation + Editor Shell + Publish Gate

| # | Task | Files | Depends on |
|---|---|---|---|
| P1-T1 | Prisma migration: ProductDraft, ProductPublishedConfig, slug/thumbnailAssetId/config cols on Product | `backend/prisma/schema.prisma`, `backend/prisma/migrations/` | — |
| P1-T2 | `productDraftService.js`: validateForPublish, upsertDraft, snapshotToPublished | `backend/src/lib/productDraftService.js` | P1-T1 |
| P1-T3 | `adminProductEditorRoutes.js`: POST /products, GET /:id/editor, PATCH /:id/draft, POST /:id/validate, POST /:id/revert, POST /:id/duplicate; extend publish | `backend/src/routes/adminProductEditorRoutes.js`, `backend/src/server.js` | P1-T2 |
| P1-T4 | Backend integration tests for all Phase 1 editor endpoints | `backend/test/productEditor.integration.test.js` | P1-T3 |
| P1-T5 | `useProductEditorStore.js`: Zustand store with autosave 1500 ms debounce | `frontend/src/stores/useProductEditorStore.js` | — |
| P1-T6 | `ProductVisualEditorPage` + `EditorLayout` 3-column shell | `frontend/src/admin/ProductVisualEditorPage.jsx`, `frontend/src/admin/editor/EditorLayout.jsx` | P1-T5 |
| P1-T7 | `EditorHeader`: AutosaveIndicator, StatusBadge, PublishButton with checklist gate | `frontend/src/admin/editor/EditorHeader.jsx`, `frontend/src/admin/editor/AutosaveIndicator.jsx`, `frontend/src/admin/editor/PublishButton.jsx` | P1-T6 |
| P1-T8 | `AssetPanel`: model upload reusing existing pipeline | `frontend/src/admin/editor/AssetPanel.jsx` | P1-T6 |
| P1-T9 | `RightPanel` + `PublishChecklist` | `frontend/src/admin/editor/RightPanel.jsx`, `frontend/src/admin/editor/PublishChecklist.jsx` | P1-T6 |
| P1-T10 | AdminApp route `product-visual-editor` + Products list "Create Product Draft" button + `adminApi` functions | `frontend/src/admin/AdminApp.jsx`, `frontend/src/admin/adminApi.js` | P1-T7, P1-T8, P1-T9 |
| P1-T11 | Frontend unit tests: store autosave, PublishButton disabled state | `frontend/tests/productEditorStore.test.js` | P1-T10 |

## Phase 2 — Visual Settings Editor + Live 3D Preview

| # | Task | Files | Depends on |
|---|---|---|---|
| P2-T1 | `ProductEditorCanvas` (lazy R3F) + `EditorScene` (model/env/floor/lighting) | `frontend/src/admin/editor/canvas/ProductEditorCanvas.jsx`, `frontend/src/admin/editor/canvas/EditorScene.jsx` | P1-T6 |
| P2-T2 | `SettingsPanel` + 6 sections (Environment, Floor, Lighting, Camera, Intro, ViewMode) | `frontend/src/admin/editor/settings/` | P2-T1 |
| P2-T3 | `EditorModeTabs` + wire canvas reactivity to `draftConfig` | `frontend/src/admin/editor/EditorModeTabs.jsx` | P2-T2 |

## Phase 3 — Hotspot Editor

| # | Task | Files | Depends on |
|---|---|---|---|
| P3-T1 | Backend: `PUT /:id/hotspots` endpoint + validation extension | `backend/src/routes/adminProductEditorRoutes.js`, `backend/src/lib/productDraftService.js` | P1-T3 |
| P3-T2 | `HotspotPanel` + `HotspotList` + `HotspotForm` | `frontend/src/admin/editor/hotspot/` | P2-T3 |
| P3-T3 | `HotspotPlacer` (raycast) + `HotspotMarker` (sphere, drag) | `frontend/src/admin/editor/hotspot/HotspotPlacer.jsx`, `frontend/src/admin/editor/hotspot/HotspotMarker.jsx` | P2-T1 |
| P3-T4 | Store hotspot actions + undo/redo + backend integration tests | `frontend/src/stores/useProductEditorStore.js`, `backend/test/productEditor.integration.test.js` | P3-T2, P3-T3 |

## Phase 4 — Tour Guide + Camera Animation

| # | Task | Files | Depends on |
|---|---|---|---|
| P4-T1 | Prisma migration `transitionPreset` on `TourStep` + `PUT /:id/tour` endpoint | `backend/prisma/schema.prisma`, `backend/src/routes/adminProductEditorRoutes.js` | P3-T1 |
| P4-T2 | `TourPanel` + `TourStepList` (drag-reorder) + `TourStepForm` | `frontend/src/admin/editor/tour/` | P2-T3 |
| P4-T3 | Store tour actions + `setCurrentCameraAsStep` + `TourPreviewCamera` + animation presets | `frontend/src/stores/useProductEditorStore.js`, `frontend/src/admin/editor/tour/TourPreviewCamera.jsx` | P4-T2 |

## Phase 5 — Presets / Duplicate / Revert / Polish

| # | Task | Files | Depends on |
|---|---|---|---|
| P5-T1 | Prisma migration `ProductPreset` + seed + `GET /product-presets` + `POST /:id/preset` | `backend/prisma/schema.prisma`, `backend/prisma/seed.js` | P1-T3 |
| P5-T2 | `VersionPanel` + `PresetPickerModal` + `ProductInfoForm` + keyboard shortcuts | `frontend/src/admin/editor/` | P1-T9 |

## Phase 6 — QA / Performance

| # | Task | Files | Depends on |
|---|---|---|---|
| P6-T1 | Extend validate for GLB size + E2E Playwright full-flow tests + bundle check | `backend/src/lib/productDraftService.js`, `frontend/tests/e2e/` | P5-T2 |

## Acceptance Criteria Summary

All tasks must pass `npm run release:verify` before commit.
Each task commit contains: implementation + test + todo status update.
