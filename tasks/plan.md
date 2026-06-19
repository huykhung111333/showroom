# Product Visual Editor — Implementation Plan

Generated from `SPEC.md`. Updated 2026-06-19 to reflect current completion state.
Phase 7 added 2026-06-19: Variants Panel.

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

## Phase 7 — Variants Panel

### Overview

Add a Variants tab to the visual product editor that lets the author create and manage
colour and material variants for a product. On publish, variants are synced from the
draft JSON blob into the `ProductColor` / `ProductMaterial` DB tables (the same tables
the legacy editor writes to), and `defaultColorId` / `defaultMaterialId` are written to
the `Product` row.

### Architecture Decisions

- **Stable IDs, not localIds.** Hotspots use `localId` (temporary) because they get
  fresh UUIDs on every publish. Variants must not: `Product.defaultColorId` is a FK that
  must point to a real `ProductColor.id` in the DB. The draft therefore stores the same
  `id` value that will become `ProductColor.id` on publish. The pattern matches
  `productEditorModel.js:createRecord()` used by the legacy editor.

- **Draft-only transport; no separate bulk API endpoint.** The existing
  `PATCH /:id/draft` autosave carries colors/materials as part of the JSON config blob.
  No `PUT /:id/variants` endpoint is required. Variants are first-class keys inside the
  draft snapshot, written to the DB only on publish, matching how presets work today.

- **Port UI from legacy; don't duplicate logic.** `ColorsEditor` / `MaterialsEditor` in
  `frontend/src/admin/ProductEditors.jsx` already implement all required controls. The
  new `VariantsPanel.jsx` replaces the `form`/`update` prop pattern with direct store
  action calls; the field-level widgets can be inlined or imported.

- **No undo/redo for variants in this phase.** Hotspots need undo/redo because a
  misclick in 3D space permanently shifts a marker. Variant edits are text-field-based
  and the autosave debounce is sufficient recovery.

- **Tab order: Settings | Assets | Variants | Hotspots | Tour | Preview.** Variants
  follow Assets because the first question after assigning a model is "what colour
  options does it have?".

- **Validation added in the same backend pass as the publish sync.** Two new helper
  functions alongside `syncHotspotsAndTourSteps`: `validateVariants()` (called from
  `validateProductDraftForPublish`) and `syncColorsAndMaterials()` (called from
  `publishProductDraft`).

### Dependency Graph

```
ProductColor / ProductMaterial DB tables (already exist, no migration needed)
        │
        ├── productDraftService.js
        │       ├── validateProductDraftForPublish  ← add variant validation rules  (P7-T3)
        │       └── publishProductDraft             ← add syncColorsAndMaterials     (P7-T3)
        │
        └── useProductEditorStore.js
                ├── createEmptyConfig               ← add colors/materials/defaults  (P7-T1)
                ├── EDITOR_MODES                    ← add "variants"                 (P7-T1)
                └── variant actions                 ← addColor/updateColor/etc.      (P7-T1)
                        │
                        └── VariantsPanel.jsx       ← new left-panel tab             (P7-T2)
                                │
                                ├── EditorModeTabs.jsx  ← add "Variants" tab         (P7-T2)
                                └── ProductVisualEditorPage.jsx  ← render panel      (P7-T2)
```

Implementation order: **T1 → T2 → T3 → T4 → T5**
T2 depends on T1; T4 and T5 can run in parallel after T3 (T4 is backend, T5 is frontend).

### Tasks

---

#### P7-T1 — Extend `useProductEditorStore` with variant state and actions

**Description.** Add `colors`, `materials`, `defaultColorId`, and `defaultMaterialId` to
`createEmptyConfig()`. Register `"variants"` in `EDITOR_MODES`. Add six store actions:
`addColor`, `updateColor`, `removeColor`, `setDefaultColor`, `addMaterial`,
`updateMaterial`, `removeMaterial`, `setDefaultMaterial`. Each mutates `draftConfig`,
sets `isDirty = true`, and calls `_scheduleAutosave()` — the same pattern as hotspot
actions. `removeColor` must clear `defaultColorId` when the removed ID matches.
`removeMaterial` must clear `defaultMaterialId` likewise.

Draft config shape for colors:
```js
{ id: "color-<shortcuid>", label: "Red", value: "#e53e3e", preserveOriginal: false }
```
Draft config shape for materials:
```js
{ id: "mat-<shortcuid>", label: "Matte", roughness: 0.9, metalness: 0.0, preserveOriginal: false }
```

The `id` generator follows the same helper as `productEditorModel.js:createRecord()`:
`"color-" + crypto.randomUUID().slice(0, 8)` (or equivalent).

**Acceptance criteria:**
- [ ] `createEmptyConfig()` returns `colors: [], materials: [], defaultColorId: null, defaultMaterialId: null`
- [ ] `EDITOR_MODES` includes `"variants"` and `setEditorMode("variants")` sets mode correctly
- [ ] `addColor()` appends a color with a stable `id` and calls `_scheduleAutosave`
- [ ] `updateColor(id, patch)` merges patch into the matching color, marks dirty
- [ ] `removeColor(id)` removes color; also clears `defaultColorId` if it matched
- [ ] `setDefaultColor(id)` sets `defaultColorId`; if `id` is null, clears it
- [ ] Material actions mirror color actions exactly
- [ ] `init()` seeds `colors` / `materials` / `defaultColorId` / `defaultMaterialId` from the snapshot (falling back to `[]` / `null`)

**Verification:**
- [ ] `cd frontend && npm run test:unit` (new unit tests in P7-T4 will cover this)
- [ ] TypeScript / lint: `npm run lint` passes

**Dependencies:** None

**Files touched:**
- `frontend/src/stores/useProductEditorStore.js`

**Scope:** S

---

#### P7-T2 — `VariantsPanel.jsx` + tab + page wiring

**Description.** Create `frontend/src/admin/editor/VariantsPanel.jsx`. The panel has two
sections: **Colors** and **Materials**. Each section shows the current list from
`draftConfig`, an "Add" button, drag-to-reorder (HTML5 drag, same pattern as
`TourPanel`), and an inline edit form per record.

Color record form fields: label (text), hex value (colour picker + text input), preserve-
original checkbox, default-color checkbox (radio-style: only one can be set).

Material record form fields: label (text), roughness (0–1 number, blank = null),
metalness (0–1 number, blank = null), preserve-original checkbox, default-material
checkbox.

Add the `"Variants"` tab to `EditorModeTabs.jsx` between `"Assets"` and `"Hotspots"`.
Render `<VariantsPanel />` in `ProductVisualEditorPage.jsx` when `editorMode ===
"variants"`. Add keyboard shortcut `V` for the Variants tab (alongside existing H/T/P
shortcuts).

No new API calls in this component — all mutations go through store actions that
autosave via the existing `PATCH /:id/draft`.

**Acceptance criteria:**
- [ ] "Variants" tab appears in the left panel between Assets and Hotspots
- [ ] Clicking "Add Color" appends a color entry with label "New color", hex `#ffffff`, `preserveOriginal: false`
- [ ] Editing the label field calls `updateColor` and triggers autosave
- [ ] Colour picker and hex text input stay in sync
- [ ] Checking "Default color" calls `setDefaultColor`; only one color shows the checkbox as checked
- [ ] Delete button calls `removeColor`; if that color was default, the default indicator clears
- [ ] Drag-to-reorder reorders the `draftConfig.colors` array (calls `updateConfig`)
- [ ] Material section mirrors all of the above with numeric roughness/metalness inputs
- [ ] Keyboard shortcut `V` (not in input/textarea/select) switches to variants mode
- [ ] `editorMode === "variants"` is accepted by `setEditorMode` without being silently dropped

**Verification:**
- [ ] `cd frontend && npm run lint` passes
- [ ] `cd frontend && npm run build` passes (no dead imports)
- [ ] Manual: open editor, click Variants tab, add a colour, navigate away and back — colour persists (autosaved to draft)

**Dependencies:** P7-T1

**Files touched:**
- `frontend/src/admin/editor/VariantsPanel.jsx` (new)
- `frontend/src/admin/editor/EditorModeTabs.jsx`
- `frontend/src/admin/editor/ProductVisualEditorPage.jsx`

**Scope:** M

---

#### P7-T3 — Backend: publish sync + validate for variants

**Description.** Two changes to `backend/src/lib/productDraftService.js`:

**A — `syncColorsAndMaterials(productId, config, tx)`** (new private function, called
from `publishProductDraft` inside the same transaction as
`syncHotspotsAndTourSteps`):

1. `await tx.productColor.deleteMany({ where: { productId } })`
2. For each entry in `config.colors` (if any): `tx.productColor.create({ data: { id: entry.id, productId, label, value, preserveOriginal } })`
3. Same delete-all + re-insert for `config.materials` → `ProductMaterial`

**B — `extractLiveFields(config, product)`** (extend existing function):

Add `defaultColorId` and `defaultMaterialId` extraction:
```
if (config.defaultColorId !== undefined) fields.defaultColorId = config.defaultColorId ?? null
if (config.defaultMaterialId !== undefined) fields.defaultMaterialId = config.defaultMaterialId ?? null
```

**C — `validateProductDraftForPublish`** (extend validation):

Add a `validateVariants(config, errors, warnings)` call after hotspot validation:
- Each color must have a non-empty `label`
- Color `value` when present must match `/^#[0-9a-fA-F]{3,6}$/`
- Color `id` must be non-empty and unique within the array
- `defaultColorId` when set must reference an existing color `id`
- Same rules for materials; additionally `roughness` and `metalness` when not null must
  be in `[0, 1]`

These are warnings, not blocking errors (same level as MISSING_THUMBNAIL).

**Acceptance criteria:**
- [ ] Publish with `colors` in draft → `ProductColor` rows exist in DB with correct `id`, `label`, `value`, `preserveOriginal`
- [ ] Publish with `defaultColorId` set → `Product.defaultColorId` equals that value in DB
- [ ] Publish clears existing `ProductColor` rows before inserting (idempotent re-publish)
- [ ] Publish with `materials` in draft → `ProductMaterial` rows created correctly
- [ ] Validate returns `VARIANT_INVALID_COLOR` warning when a color hex value is malformed
- [ ] Validate returns `VARIANT_DUPLICATE_ID` error when two colors share an `id`
- [ ] Validate returns `VARIANT_INVALID_DEFAULT` error when `defaultColorId` references a missing color
- [ ] All existing integration tests continue to pass (no regression on products without variants)

**Verification:**
- [ ] `cd backend && npm test` passes
- [ ] New integration tests in P7-T5 cover the above scenarios

**Dependencies:** None (parallel with P7-T1, P7-T2)

**Files touched:**
- `backend/src/lib/productDraftService.js`

**Scope:** S

---

#### P7-T4 — Frontend unit tests for variant store actions

**Description.** Extend `frontend/tests/productEditorStore.test.js` with a
`describe("variant actions")` block. Cover the full action surface introduced in P7-T1.

Tests to add:
- `addColor` creates a color with a stable `id` string prefixed `"color-"`
- `addColor` schedules autosave (timer is non-null)
- `updateColor(id, patch)` merges patch into the matching record only
- `updateColor` with unknown id is a no-op (no crash, no dirty flag set)
- `removeColor(id)` removes the record from `draftConfig.colors`
- `removeColor` when removed id equals `defaultColorId` → clears `defaultColorId` to null
- `removeColor` when removed id does NOT equal `defaultColorId` → `defaultColorId` unchanged
- `setDefaultColor(id)` sets `draftConfig.defaultColorId`
- `setDefaultColor(null)` clears `draftConfig.defaultColorId`
- Mirror the above six cases for material actions

Also verify that `init()` with a snapshot containing `colors` and `defaultColorId`
correctly seeds those into `draftConfig` (and that `init()` without them defaults to
`[]` / `null`).

**Acceptance criteria:**
- [ ] `cd frontend && npm run test:unit` passes with the new describe block present
- [ ] No test touches the network (fetch mock already in place in that file)
- [ ] All existing tests still pass (no regression)

**Verification:**
- [ ] `cd frontend && npm run test:unit` exits 0

**Dependencies:** P7-T1

**Files touched:**
- `frontend/tests/productEditorStore.test.js`

**Scope:** S

---

#### P7-T5 — Backend integration tests for variants publish + validate

**Description.** Extend `backend/test/productEditor.integration.test.js` with variant
scenarios. Each test creates and cleans up its own DB fixtures.

Tests to add:

**Publish path:**
- `POST /:id/publish` with `colors` in draft snapshot → asserts `ProductColor` rows
  exist with correct field values; asserts `Product.defaultColorId` matches
- `POST /:id/publish` twice (re-publish) → asserts no duplicate `ProductColor` rows
  (delete-insert is idempotent)
- `POST /:id/publish` with `materials` in draft snapshot → asserts `ProductMaterial`
  rows exist
- `POST /:id/publish` with no `colors` key in snapshot → asserts zero `ProductColor`
  rows (no crash)

**Validate path:**
- `POST /:id/validate` with a color whose `value` is not a valid hex → response contains
  warning with code `VARIANT_INVALID_COLOR`
- `POST /:id/validate` with duplicate color `id` → response contains error with code
  `VARIANT_DUPLICATE_ID`
- `POST /:id/validate` with `defaultColorId` pointing to a missing color → response
  contains error with code `VARIANT_INVALID_DEFAULT`

**Acceptance criteria:**
- [ ] All seven new test cases pass
- [ ] All pre-existing tests in the file pass
- [ ] `cd backend && npm test` exits 0

**Verification:**
- [ ] `cd backend && npm test` exits 0

**Dependencies:** P7-T3

**Files touched:**
- `backend/test/productEditor.integration.test.js`

**Scope:** S

---

### Phase 7 — Checkpoint

After P7-T5:

- [ ] `cd backend && npm test` passes (integration + unit)
- [ ] `cd frontend && npm run test:unit` passes
- [ ] `cd frontend && npm run lint` passes
- [ ] `cd frontend && npm run build` passes
- [ ] Manual walkthrough: create product, add 2 colours and 1 material, set defaults,
  publish, open `/api/products/:id/config` — verify colours and defaultColorId appear
- [ ] `npm run release:verify` (root gate) passes

---

## Implementation Task Order (full picture)

```
T1  Phase 4 gap: TourStep migration + publish sync
T2  Phase 3/4 gap: extend validate (hotspot + tour rules)  [depends T1]
T3  Phase 5 backend: ProductPreset migration + seed + routes
T4  Phase 5 frontend: VersionPanel + ProductInfoForm        [parallel T3]
T5  Phase 5 frontend: PresetPickerModal + shortcuts + UX    [depends T3]
T6  Phase 6: lazy canvas chunk + E2E + bundle gate          [depends T2,T4,T5]
──── Phase 7 ────────────────────────────────────────────
P7-T1  Store: variant state + actions                       [no deps, can run after T6 or in parallel]
P7-T2  UI: VariantsPanel + tab + shortcut                   [depends P7-T1]
P7-T3  Backend: syncColorsAndMaterials + validation         [no deps, parallel with P7-T1]
P7-T4  Frontend unit tests for store                        [depends P7-T1]
P7-T5  Backend integration tests                            [depends P7-T3]
```

---

## Checkpoints

After T2: `cd backend && npm test` must pass.
After T4: `cd frontend && npm run test:unit && npm run lint` must pass.
After T5: Full `cd frontend && npm run build && npm run check:bundle` must pass.
After T6: `npm run release:verify` root gate must pass.
After P7-T5: `npm run release:verify` root gate must pass.

---

Each task commit contains: implementation + test + todo status update.
All tasks must pass `npm run release:verify` before the phase is considered shipped.
