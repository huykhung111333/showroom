# Product Visual Editor — Implementation Plan

Generated from `SPEC.md`. Updated 2026-06-19 to reflect current completion state.

Legend: ✅ Done · 🔲 Remaining

---

## Phase 1 — Draft Creation + Editor Shell + Publish Gate

| # | Task | Files | Status |
|---|---|---|---|
| P1-T1 | Prisma migration: ProductDraft, ProductPublishedConfig, slug/thumbnail/config cols on Product | `backend/prisma/migrations/20260618130000_add_product_draft_and_visual_config/` | ✅ |
| P1-T2 | `productDraftService.js`: upsertDraft, validateForPublish, publishProductDraft, revertProductDraft, duplicateProduct | `backend/src/lib/productDraftService.js` | ✅ |
| P1-T3 | `adminProductEditorRoutes.js`: POST /, GET /:id/editor, PATCH /:id/draft, POST /:id/validate, POST /:id/publish, POST /:id/revert, POST /:id/duplicate | `backend/src/routes/adminProductEditorRoutes.js` | ✅ |
| P1-T4 | Backend integration tests for all Phase 1 editor endpoints | `backend/test/productEditor.integration.test.js` | ✅ |
| P1-T5 | `useProductEditorStore`: Zustand store with autosave 1500 ms debounce + hotspot + tour actions | `frontend/src/stores/useProductEditorStore.js` | ✅ |
| P1-T6 | `ProductVisualEditorPage` + `EditorLayout` 3-column shell | `frontend/src/admin/editor/ProductVisualEditorPage.jsx`, `EditorLayout.jsx` | ✅ |
| P1-T7 | `EditorHeader`, `AutosaveIndicator`, `PublishButton` | `frontend/src/admin/editor/EditorHeader.jsx`, `AutosaveIndicator.jsx`, `PublishButton.jsx` | ✅ |
| P1-T8 | `AssetPanel`: model upload reusing existing pipeline | `frontend/src/admin/editor/AssetPanel.jsx` | ✅ |
| P1-T9 | `RightPanel` + `PublishChecklist` | `frontend/src/admin/editor/RightPanel.jsx`, `PublishChecklist.jsx` | ✅ |
| P1-T10 | AdminApp route `product-visual-editor` + Products list "Create Product Draft" button | `frontend/src/admin/AdminApp.jsx` | ✅ |
| P1-T11 | Frontend unit tests: store autosave, PublishButton disabled state | `frontend/tests/productEditorStore.test.js` | ✅ |

---

## Phase 2 — Visual Settings Editor + Live 3D Preview

| # | Task | Files | Status |
|---|---|---|---|
| P2-T1 | `ProductEditorCanvas` (R3F) + `EditorScene` (model/env/floor/lighting) | `frontend/src/admin/editor/ProductEditorCanvas.jsx`, `EditorScene.jsx` | ✅ |
| P2-T2 | `SettingsPanel` with Environment, Floor, Lighting, Camera, Intro, ViewMode sections | `frontend/src/admin/editor/SettingsPanel.jsx` | ✅ |
| P2-T3 | `EditorModeTabs` + canvas reactivity to `draftConfig` | `frontend/src/admin/editor/EditorModeTabs.jsx` | ✅ |

---

## Phase 3 — Hotspot Editor

| # | Task | Files | Status |
|---|---|---|---|
| P3-T1 | Backend: `PUT /:id/hotspots` endpoint | `backend/src/routes/adminProductEditorRoutes.js` | ✅ |
| P3-T2 | `HotspotPanel` + `HotspotForm` | `frontend/src/admin/editor/HotspotPanel.jsx`, `HotspotForm.jsx` | ✅ |
| P3-T3 | `HotspotPlacer` (raycast) + `HotspotMarker` (sphere, drag) | `frontend/src/admin/editor/HotspotPlacer.jsx`, `HotspotMarker.jsx` | ✅ |
| P3-T4 | Store hotspot actions + undo/redo | `frontend/src/stores/useProductEditorStore.js` | ✅ |
| P3-T5 | Extend validate endpoint: hotspot title, positions, duplicate IDs | `backend/src/lib/productDraftService.js` | 🔲 T2 |

---

## Phase 4 — Tour Guide + Camera Animation

| # | Task | Files | Status |
|---|---|---|---|
| P4-T1 | Prisma migration `add_tour_step_transition_preset` on `TourStep` | `backend/prisma/schema.prisma`, new migration | 🔲 T1 |
| P4-T2 | `PUT /:id/tour` endpoint | `backend/src/routes/adminProductEditorRoutes.js` | ✅ |
| P4-T3 | Publish flow syncs tour steps to `TourStep` table | `backend/src/lib/productDraftService.js` | 🔲 T1 |
| P4-T4 | `TourPanel` + `TourStepForm` + `TourPreviewCamera` | `frontend/src/admin/editor/TourPanel.jsx`, `TourStepForm.jsx`, `TourPreviewCamera.jsx` | ✅ |
| P4-T5 | Store tour actions + `setCurrentCameraAsStep` + `reorderTourSteps` | `frontend/src/stores/useProductEditorStore.js` | ✅ |
| P4-T6 | Extend validate: tour step title, camera positions, hotspotId refs | `backend/src/lib/productDraftService.js` | 🔲 T2 |

---

## Phase 5 — Presets / Duplicate / Revert / Version Panel / Polish

| # | Task | Files | Status |
|---|---|---|---|
| P5-T1 | Prisma migration `ProductPreset` + seed + `GET /product-presets` + `POST /:id/preset` | `backend/prisma/schema.prisma`, `backend/prisma/seed.js`, `backend/src/routes/adminPresetRoutes.js` | 🔲 T3 |
| P5-T2 | `VersionPanel` + revert dialog, wired into `RightPanel` | `frontend/src/admin/editor/VersionPanel.jsx`, `RightPanel.jsx` | 🔲 T4 |
| P5-T3 | `ProductInfoForm` (name, tagline, CTA, specs) in `RightPanel` | `frontend/src/admin/editor/ProductInfoForm.jsx`, `RightPanel.jsx` | 🔲 T4 |
| P5-T4 | `PresetPickerModal` + "Browse presets" links in SettingsPanel | `frontend/src/admin/editor/PresetPickerModal.jsx`, `SettingsPanel.jsx` | 🔲 T5 |
| P5-T5 | Keyboard shortcuts (Cmd+S, H, T, P, Esc) in `ProductVisualEditorPage` | `frontend/src/admin/editor/ProductVisualEditorPage.jsx` | 🔲 T5 |
| P5-T6 | Loading skeletons + error boundary around canvas | `frontend/src/admin/editor/ProductVisualEditorPage.jsx`, `ProductEditorCanvas.jsx` | 🔲 T5 |

---

## Phase 6 — Performance Validation + QA

| # | Task | Files | Status |
|---|---|---|---|
| P6-T1 | GLB size warning/error in validate endpoint | `backend/src/lib/productDraftService.js` | ✅ |
| P6-T2 | Lazy-load `ProductEditorCanvas` via dynamic `import()` | `frontend/src/admin/editor/ProductVisualEditorPage.jsx` | 🔲 T6 |
| P6-T3 | E2E Playwright: full publish, revert, validation-error flows | `frontend/tests/productEditor.e2e.spec.js` | 🔲 T6 |
| P6-T4 | Visual regression screenshot: editor shell with placeholder canvas | `frontend/tests/productEditor.e2e.spec.js` | 🔲 T6 |
| P6-T5 | Bundle gate: editor canvas chunk < 600 KB gzip | `frontend/` (check:bundle script) | 🔲 T6 |

---

## Implementation Task Order

```
T1  Phase 4 gap: TourStep migration + publish sync
T2  Phase 3/4 gap: extend validate (hotspot + tour rules)  [depends T1]
T3  Phase 5 backend: ProductPreset migration + seed + routes
T4  Phase 5 frontend: VersionPanel + ProductInfoForm        [parallel T3]
T5  Phase 5 frontend: PresetPickerModal + shortcuts + UX    [depends T3]
T6  Phase 6: lazy canvas chunk + E2E + bundle gate          [depends T2,T4,T5]
```

---

## Checkpoints

After T2: `cd backend && npm test` must pass.  
After T4: `cd frontend && npm run test:unit && npm run lint` must pass.  
After T5: Full `cd frontend && npm run build && npm run check:bundle` must pass.  
After T6: `npm run release:verify` root gate must pass.

---

Each task commit contains: implementation + test + todo status update.  
All tasks must pass `npm run release:verify` before the phase is considered shipped.
