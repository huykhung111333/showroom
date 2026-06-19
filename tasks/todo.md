# Product Visual Editor — Todo

Last updated: 2026-06-19

Phases 1, 2, 3, and most of 4 are complete.
Six tasks remain before the feature ships.

---

## Remaining Tasks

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

## Checkpoints

| After | Gate |
|---|---|
| T2 | `cd backend && npm test` |
| T4 | `cd frontend && npm run test:unit && npm run lint` |
| T5 | `cd frontend && npm run build && npm run check:bundle` |
| T6 | `npm run release:verify` (root) |

---

## Completed

- [x] P1 — Draft creation, editor shell, publish gate (backend + frontend + tests)
- [x] P2 — Visual settings panel + live R3F canvas
- [x] P3 — Hotspot editor (panel, placer, marker, store actions, undo/redo)
- [x] P4 (partial) — Tour panel, TourStepForm, TourPreviewCamera, store actions, `PUT /:id/tour` endpoint
- [x] P6 (partial) — GLB size warning/blocking-error in validate endpoint
