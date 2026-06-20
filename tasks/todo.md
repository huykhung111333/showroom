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

## Completed Tasks — Phase 7: Variants Panel

- [x] **P7-T1** — Extend `useProductEditorStore`: add `colors`, `materials`,
  `defaultColorId`, `defaultMaterialId` to `createEmptyConfig()`; register `"variants"`
  in `EDITOR_MODES`; add 8 variant CRUD actions.
  `frontend/src/stores/useProductEditorStore.js` (commit b873ad4)

- [x] **P7-T2** — New `VariantsPanel.jsx` with Colors and Materials sections; Variants
  tab in `EditorModeTabs`; panel wired into `ProductVisualEditorPage`; `V` shortcut.
  (commit 4891e05)

- [x] **P7-T3** — Backend publish + validate for variants: `syncColorsAndMaterials`,
  extended `extractLiveFields`, extended `validateProductDraftForPublish`.
  `backend/src/lib/productDraftService.js` (commit ecbe3a2)

- [x] **P7-T4** — 19 frontend unit tests for variant store actions.
  `frontend/tests/productEditorStore.test.js` (commit c06cc49)

- [x] **P7-T5** — 11 backend integration tests for variant publish and validate.
  `backend/test/productEditor.integration.test.js` (commit 589a910)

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

## Phase 8 — Intro Animation

Sequence: P8-T1 → P8-T2 → P8-T4 → P8-T5 → P8-T3 → P8-T6 → Checkpoint

- [x] **P8-T1** — Store foundation + schema migration
  Add `_introReplayCounter: 0` + `replayIntro()` action; add `"intro"` to `EDITOR_MODES`;
  migrate old `{ durationMs, startDistanceMultiplier }` → `{ enabled, presetId: "dolly_in" }` in `init()`.
  `frontend/src/stores/useProductEditorStore.js`

- [x] **P8-T2** — Icon-only tab bar + Intro tab
  Remove `<span>` labels from tabs, add `title` tooltip, add Intro tab (`Clapperboard` icon).
  Adjust `.pe-mode-tab` CSS for icon-only layout at 280px sidebar.
  `frontend/src/admin/editor/EditorModeTabs.jsx` · `frontend/src/index.css`
  _Depends on P8-T1_

- [x] **P8-T4** — `IntroAnimController` canvas component
  New file + new `frontend/src/canvas/` directory. Define `INTRO_PRESETS` (4 presets:
  `dolly_in`, `arc_reveal`, `rise`, `zoom_burst`). Implement animation logic:
  `useEffect(replayCounter)` snaps camera to start; `useFrame` lerps to end; OrbitControls
  `"start"` event interrupts animation. Export both `IntroAnimController` and `INTRO_PRESETS`.
  `frontend/src/canvas/IntroAnimController.jsx` (new)
  _Depends on P8-T1_

- [x] **P8-T5** — Canvas wiring + SmoothZoom coordination
  Import `IntroAnimController`; add `introActiveRef = useRef(false)`; subscribe to
  `draftConfig.introConfig` + `_introReplayCounter`; pass `introActiveRef` to both
  `SmoothZoomController` (guard in `useFrame`) and `IntroAnimController`.
  `frontend/src/admin/editor/ProductEditorCanvas.jsx`
  _Depends on P8-T4_

- [x] **P8-T3** — IntroPanel UI + sidebar wiring
  New `IntroPanel.jsx`: enable toggle + 2×2 preset card grid + Play button.
  Wire into `ProductVisualEditorPage` (`editorMode === "intro"`).
  Remove old Intro section from `SettingsPanel.jsx`. Add `.pe-intro-*` CSS.
  `frontend/src/admin/editor/IntroPanel.jsx` (new) · `ProductVisualEditorPage.jsx`
  · `SettingsPanel.jsx` · `frontend/src/index.css`
  _Depends on P8-T1, P8-T2, P8-T4_

- [x] **P8-T6** — Preview mode replay trigger
  One `useEffect` in `ProductVisualEditorPage`: call `replayIntro()` when
  `editorMode` transitions to `"preview"`.
  `frontend/src/admin/editor/ProductVisualEditorPage.jsx`
  _Depends on P8-T1_

- [x] **P8-CHECKPOINT** — End-to-end smoke test (lint ✓ build ✓ 58 unit tests ✓)
  6 icon tabs no-overflow · Intro tab opens IntroPanel · 4 presets each play distinct
  animation · toggle on/off · Preview mode triggers replay · drag interrupts · zoom
  blocked during animation · SettingsPanel has no old Intro section · `npm run lint` +
  `npm run build` pass

---

## Completed

- [x] P1 — Draft creation, editor shell, publish gate (backend + frontend + tests)
- [x] P2 — Visual settings panel + live R3F canvas
- [x] P3 — Hotspot editor (panel, placer, marker, store actions, undo/redo)
- [x] P4 (partial) — Tour panel, TourStepForm, TourPreviewCamera, store actions,
  `PUT /:id/tour` endpoint, live camera capture for tour steps
- [x] P6 (partial) — GLB size warning/blocking-error in validate endpoint
