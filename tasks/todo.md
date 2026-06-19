# Product Visual Editor — Todo

Last updated: 2026-06-19

Phases 1, 2, 3, and most of 4 are complete.
Phase 7 (Variants Panel) added as the next feature block.

---

## Remaining Tasks — Pre-existing (T1–T6)

- [ ] **T1** — Phase 4 gap: add `transitionPreset` migration on `TourStep`, sync
  tour steps to `TourStep` table on publish
  `backend/prisma/schema.prisma` · `productDraftService.js`

- [ ] **T2** — Extend validate endpoint with hotspot rules (title, positions,
  duplicate IDs) and tour rules (title, positions, hotspotId refs)
  `backend/src/lib/productDraftService.js` · `backend/test/productEditor.integration.test.js`
  _Depends on T1_

- [ ] **T3** — Phase 5 backend: `ProductPreset` migration + seed + `GET /product-presets`
  + `POST /:id/preset` endpoints
  `backend/prisma/schema.prisma` · `backend/prisma/seed.js` · `backend/src/routes/adminPresetRoutes.js`

- [ ] **T4** — Phase 5 frontend: `VersionPanel` (revert dialog) + `ProductInfoForm`
  (name, tagline, CTA, specs), wired into `RightPanel`
  `frontend/src/admin/editor/VersionPanel.jsx` · `ProductInfoForm.jsx` · `RightPanel.jsx`
  _Parallel with T3_

- [ ] **T5** — Phase 5 frontend: `PresetPickerModal` + keyboard shortcuts (Cmd+S, H,
  T, P, Esc) + loading skeletons + error boundary around canvas
  `frontend/src/admin/editor/PresetPickerModal.jsx` · `ProductVisualEditorPage.jsx`
  _Depends on T3_

- [ ] **T6** — Phase 6: lazy-load canvas chunk (dynamic import), E2E Playwright
  suite (full publish, revert, validation flows), visual regression screenshot,
  bundle gate < 600 KB
  `frontend/src/admin/editor/ProductVisualEditorPage.jsx` · `frontend/tests/productEditor.e2e.spec.js`
  _Depends on T2, T4, T5_

---

## Remaining Tasks — Phase 7: Variants Panel

- [ ] **P7-T1** — Extend `useProductEditorStore`: add `colors`, `materials`,
  `defaultColorId`, `defaultMaterialId` to `createEmptyConfig()`; register `"variants"`
  in `EDITOR_MODES`; add actions `addColor`, `updateColor`, `removeColor`,
  `setDefaultColor`, `addMaterial`, `updateMaterial`, `removeMaterial`,
  `setDefaultMaterial` — each marks dirty and schedules autosave.
  `frontend/src/stores/useProductEditorStore.js`
  _No dependencies_

- [ ] **P7-T2** — New `VariantsPanel.jsx` with Colors and Materials sections (inline
  edit form, hex picker, roughness/metalness number inputs, drag-to-reorder,
  default-variant checkbox); add "Variants" tab to `EditorModeTabs` between Assets and
  Hotspots; wire panel into `ProductVisualEditorPage`; add keyboard shortcut `V`.
  `frontend/src/admin/editor/VariantsPanel.jsx` (new)
  · `EditorModeTabs.jsx` · `ProductVisualEditorPage.jsx`
  _Depends on P7-T1_

- [ ] **P7-T3** — Backend publish + validate for variants: add
  `syncColorsAndMaterials(productId, config, tx)` called inside `publishProductDraft`
  transaction; extend `extractLiveFields` to write `defaultColorId` /
  `defaultMaterialId` to the `Product` row; extend `validateProductDraftForPublish`
  with color/material validation rules (label required, hex format, unique IDs,
  defaultColorId references existing id).
  `backend/src/lib/productDraftService.js`
  _No dependencies — parallel with P7-T1_

- [ ] **P7-T4** — Frontend unit tests: `describe("variant actions")` block in
  `productEditorStore.test.js` covering all six color actions, all six material
  actions, and `init()` with a snapshot that contains variants.
  `frontend/tests/productEditorStore.test.js`
  _Depends on P7-T1_

- [ ] **P7-T5** — Backend integration tests: publish with colors/materials in draft
  verifies DB rows and `defaultColorId` on Product; re-publish is idempotent; validate
  returns correct error codes for malformed hex, duplicate IDs, and bad defaultColorId.
  `backend/test/productEditor.integration.test.js`
  _Depends on P7-T3_

---

## Checkpoints

| After | Gate |
|---|---|
| T2 | `cd backend && npm test` |
| T4 | `cd frontend && npm run test:unit && npm run lint` |
| T5 | `cd frontend && npm run build && npm run check:bundle` |
| T6 | `npm run release:verify` (root) |
| P7-T5 | `npm run release:verify` (root) |

---

## Execution Order

```
T1 → T2 → T3 → T4 (‖ T3) → T5 → T6
                                    │
                            (start Phase 7 after T6, or interleave after T2)
                                    │
P7-T1 ──────────────────────────────┤
P7-T3 (‖ P7-T1)                     │
P7-T2 (after P7-T1) ────────────────┤
P7-T4 (after P7-T1)                 │
P7-T5 (after P7-T3) ────────────────┘
```

---

## Completed

- [x] P1 — Draft creation, editor shell, publish gate (backend + frontend + tests)
- [x] P2 — Visual settings panel + live R3F canvas
- [x] P3 — Hotspot editor (panel, placer, marker, store actions, undo/redo)
- [x] P4 (partial) — Tour panel, TourStepForm, TourPreviewCamera, store actions,
  `PUT /:id/tour` endpoint, live camera capture for tour steps
- [x] P6 (partial) — GLB size warning/blocking-error in validate endpoint
