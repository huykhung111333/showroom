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

**Description.** Add `colors`, `materials`, `defaultColorId`, and `defaultMaterialId` to['']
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

---

## Phase 8 — Intro Animation

Source spec: `intro-animation-spec.html` (artifact, 2026-06-20)
Design decisions: icon-only tab bar (6 tabs at 280px), preset-based config, shared
`IntroAnimController` canvas component usable in public viewer.

### Architecture decisions

- **Preset-based, not slider-based.** Old `introConfig` had `durationMs` +
  `startDistanceMultiplier`. New schema: `{ enabled: boolean, presetId: string }`.
  4 presets defined as constants in code — admin picks, never tweaks raw numbers.

- **Schema migration in-memory.** `init()` detects old format (`durationMs` present,
  `presetId` absent) and maps to `{ enabled, presetId: "dolly_in" }`. No DB migration.

- **Shared canvas component.** `frontend/src/canvas/IntroAnimController.jsx` — new
  directory for Canvas components used in both admin editor and public viewer.
  Admin passes `replayCounter` from store; viewer passes constant `1` for auto-play.

- **`introActiveRef` coordination.** A plain `useRef(false)` created in
  `ProductEditorCanvas` and passed to both `IntroAnimController` and
  `SmoothZoomController`. When intro is playing, `SmoothZoomController` skips its
  `useFrame`. No Zustand needed — purely Canvas-internal.

- **Icon-only tabs.** Sidebar is 280px. 6 tabs × icon+text would overflow "Hotspots".
  Solution: remove `<span>` labels, add `title` (native tooltip). Each tab ~42px.
  Permanent fix — no future overflow regardless of tab count.

- **Intro tab position.** Between "Variants" and "Hotspots" (natural flow: model → variants → intro → hotspots → tour).

### Dependency graph

```
P8-T1: Store foundation
│   useProductEditorStore.js
│   – _introReplayCounter: 0
│   – replayIntro() action
│   – "intro" added to EDITOR_MODES
│   – init() migration: old durationMs/startDistanceMultiplier → presetId
│
├─► P8-T2: Icon-only tab bar + Intro tab  [no other deps after T1]
│       EditorModeTabs.jsx + index.css
│
├─► P8-T4: IntroAnimController canvas component  [no other deps after T1]
│       frontend/src/canvas/IntroAnimController.jsx  (new dir + file)
│       │
│       └─► P8-T5: Canvas wiring + SmoothZoom coordination
│               ProductEditorCanvas.jsx
│
├─► P8-T3: IntroPanel UI  [after T1 + T2 so tab is visible]
│       IntroPanel.jsx (new) + ProductVisualEditorPage.jsx
│       + SettingsPanel.jsx (remove old section) + index.css
│
└─► P8-T6: Preview mode replay trigger  [after T1]
        ProductVisualEditorPage.jsx

CHECKPOINT: end-to-end smoke test
```

Recommended sequence: **P8-T1 → P8-T2 → P8-T4 → P8-T5 → P8-T3 → P8-T6 → CHECKPOINT**

### Tasks

---

#### P8-T1 — Store foundation + schema migration

**Files:** `frontend/src/stores/useProductEditorStore.js`

**Changes:**

1. Add `"intro"` to `EDITOR_MODES` (after `"variants"`, before `"hotspot"`):
   ```js
   const EDITOR_MODES = ["settings", "asset", "variants", "intro", "hotspot", "tour", "preview"];
   ```

2. Add to initial state:
   ```js
   _introReplayCounter: 0,
   ```

3. Add `replayIntro` action after `resetCamera`:
   ```js
   replayIntro() {
     set((s) => ({ _introReplayCounter: s._introReplayCounter + 1 }));
   },
   ```

4. In `init()`, after building `base`, add migration guard before the `set(...)` call:
   ```js
   if (base.introConfig?.durationMs !== undefined && !base.introConfig?.presetId) {
     base.introConfig = { enabled: base.introConfig.enabled ?? false, presetId: "dolly_in" };
   }
   ```

**Acceptance criteria:**
- `EDITOR_MODES.includes("intro")` true; `setEditorMode("intro")` accepted
- `_introReplayCounter` starts at 0; each `replayIntro()` call increments by 1
- `init()` with old `{ enabled, durationMs, startDistanceMultiplier }` → `introConfig` becomes `{ enabled, presetId: "dolly_in" }`
- `init()` with new `{ enabled, presetId }` → passes through unchanged
- `init()` with `introConfig: null` → remains `null`

**Verification:** Browser console on editor page:
```js
useProductEditorStore.getState()._introReplayCounter // 0
useProductEditorStore.getState().replayIntro()
useProductEditorStore.getState()._introReplayCounter // 1
```

**Dependencies:** None
**Files touched:** `frontend/src/stores/useProductEditorStore.js`
**Scope:** XS

---

#### P8-T2 — Icon-only tab bar + Intro tab

**Files:** `frontend/src/admin/editor/EditorModeTabs.jsx`, `frontend/src/index.css`

**Changes in EditorModeTabs.jsx:**

1. Add `Clapperboard` to lucide import.
2. Add Intro entry between Variants and Hotspots in `TABS`:
   ```js
   { mode: "intro", label: "Intro", Icon: Clapperboard },
   ```
3. Remove `<span>{label}</span>` from button render.
4. Add `title={label}` to each `<button>`.

Result button shape:
```jsx
<button
  key={mode}
  type="button"
  className={`pe-mode-tab${editorMode === mode ? " pe-mode-tab--active" : ""}`}
  onClick={() => setEditorMode(mode)}
  aria-label={label}
  title={label}
  aria-current={editorMode === mode ? "page" : undefined}
>
  <Icon size={15} strokeWidth={1.75} />
</button>
```

**Changes in index.css:**
Find `.pe-mode-tab` rule and adjust to icon-only:
- Remove `flex-direction: column` (or set to `row` / remove)
- Set `padding: 10px 0` (no side padding needed without text)
- Gap between icon and nonexistent text: remove `gap`

**Acceptance criteria:**
- 6 tabs render at 280px sidebar with no text overflow or clipping
- Each tab shows only the icon
- Hovering any tab shows a native tooltip with the label
- `editorMode` updates correctly when each tab is clicked
- Active tab still shows the highlight style

**Verification:** Open editor → count 6 icon tabs → hover each → tooltip → click Intro tab → `editorMode === "intro"`.

**Dependencies:** P8-T1 (for `"intro"` in `EDITOR_MODES`)
**Files touched:** `frontend/src/admin/editor/EditorModeTabs.jsx`, `frontend/src/index.css`
**Scope:** S

---

#### P8-T4 — IntroAnimController canvas component

**Files:** `frontend/src/canvas/IntroAnimController.jsx` (new file + new directory)

Create `frontend/src/canvas/` directory and the file. Full implementation below.

**`INTRO_PRESETS` catalog:**
```js
const INTRO_PRESETS = {
  dolly_in: {
    label: "Dolly In",
    description: "Camera lướt vào từ xa",
    durationMs: 2000,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    getStartPos(endPos, target) {
      const dir = endPos.clone().sub(target).normalize();
      const r   = endPos.distanceTo(target);
      return target.clone().addScaledVector(dir, r * 2.8);
    },
  },
  arc_reveal: {
    label: "Arc Reveal",
    description: "Quét từ bên hông vào",
    durationMs: 2200,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    getStartPos(endPos, target) {
      const r  = endPos.distanceTo(target) * 2.0;
      const dx = endPos.x - target.x, dz = endPos.z - target.z;
      const a  = Math.atan2(dx, dz) + Math.PI * 0.6;
      return new THREE.Vector3(
        target.x + Math.sin(a) * r,
        endPos.y,
        target.z + Math.cos(a) * r,
      );
    },
  },
  rise: {
    label: "Rise",
    description: "Nâng từ dưới lên tầm mắt",
    durationMs: 1800,
    easing: (t) => 1 - Math.pow(1 - t, 3),
    getStartPos(endPos, target) {
      const dir = endPos.clone().sub(target);
      dir.y -= 1.8;
      dir.multiplyScalar(1.4);
      return target.clone().add(dir);
    },
  },
  zoom_burst: {
    label: "Zoom Burst",
    description: "Kéo xa từ cực gần",
    durationMs: 1600,
    easing: (t) => t < 0.5
      ? 4 * t * t * t
      : 1 - Math.pow(-2 * t + 2, 3) / 2,
    getStartPos(endPos, target) {
      const dir = endPos.clone().sub(target).normalize();
      const r   = endPos.distanceTo(target);
      return target.clone().addScaledVector(dir, r * 0.25);
    },
  },
};
export { INTRO_PRESETS };
```

**`IntroAnimController` component:** Props: `{ config, replayCounter, introActiveRef }`.
Internal `anim` ref tracks `{ active, elapsed, startPos, endPos, durationSec, easing }`.

- `useEffect([replayCounter])`: if config enabled + preset exists + controls present →
  compute `endPos` (camera.position), `startPos` (preset.getStartPos), snap camera to
  start, set `anim.current = { active: true, ... }`, set `introActiveRef.current = true`
- `useEffect([controls])`: add `"start"` listener to OrbitControls — sets
  `anim.current.active = false` and `introActiveRef.current = false` on user drag
- `useFrame(_, delta)`: if `anim.active`, increment `elapsed`, compute `t` + eased value,
  `camera.position.lerpVectors(startPos, endPos, ease)`. When `t >= 1`, mark inactive.

**Acceptance criteria:**
- File exports `IntroAnimController` and `INTRO_PRESETS`
- 4 preset keys present: `dolly_in`, `arc_reveal`, `rise`, `zoom_burst`
- Each preset: `easing(0) === 0`, `easing(1) === 1`
- `getStartPos` for `dolly_in` returns a point 2.8× further from target than endPos
- `getStartPos` for `zoom_burst` returns a point 0.25× distance from target
- When `replayCounter` increments with valid config: camera snaps, `introActiveRef.current = true`
- When OrbitControls emits `"start"`: `active` becomes false, `introActiveRef.current` becomes false

**Verification:** Wire into canvas (P8-T5), observe animation on canvas.

**Dependencies:** P8-T1
**Files touched:** `frontend/src/canvas/IntroAnimController.jsx` (new)
**Scope:** M

---

#### P8-T5 — Canvas wiring + SmoothZoom coordination

**Files:** `frontend/src/admin/editor/ProductEditorCanvas.jsx`

**Changes:**

1. Add import:
   ```js
   import { IntroAnimController } from "../../canvas/IntroAnimController";
   ```

2. Add `introActiveRef` prop to `SmoothZoomController` and guard in `useFrame`:
   ```js
   function SmoothZoomController({ introActiveRef }) {
     // ... existing state/effects ...
     useFrame(() => {
       if (introActiveRef?.current) return;  // blocked during intro
       // ... existing zoom logic ...
     }, 1);
   }
   ```

3. In `ProductEditorCanvas`, add store subscriptions and ref:
   ```js
   const introConfig   = useProductEditorStore((s) => s.draftConfig.introConfig);
   const replayCounter = useProductEditorStore((s) => s._introReplayCounter);
   const introActiveRef = useRef(false);
   ```

4. Update JSX to pass ref and add controller:
   ```jsx
   <SmoothZoomController introActiveRef={introActiveRef} />
   <IntroAnimController
     config={introConfig}
     replayCounter={replayCounter}
     introActiveRef={introActiveRef}
   />
   ```

**Acceptance criteria:**
- `SmoothZoomController` skips zoom logic while `introActiveRef.current === true`
- `IntroAnimController` receives live `introConfig` and `replayCounter` from store
- No additional React renders caused by `introActiveRef` (it's a ref, not state)
- Console: no errors when intro is enabled and Intro tab is opened

**Verification:**
1. Open editor with model loaded
2. Open Intro tab → animation plays on canvas
3. Scroll wheel during animation: no position jump
4. After animation ends: zoom works normally
5. Click-drag during animation: stops immediately

**Dependencies:** P8-T4 (IntroAnimController must exist to import)
**Files touched:** `frontend/src/admin/editor/ProductEditorCanvas.jsx`
**Scope:** S

---

#### P8-T3 — IntroPanel UI + sidebar wiring

**Files:**
- `frontend/src/admin/editor/IntroPanel.jsx` (new)
- `frontend/src/admin/editor/ProductVisualEditorPage.jsx`
- `frontend/src/admin/editor/SettingsPanel.jsx`
- `frontend/src/index.css`

**IntroPanel.jsx** — uses `INTRO_PRESETS` from `IntroAnimController.jsx`:
- Enable toggle → `updateConfig({ introConfig: { ...intro, enabled } })` + `replayIntro()` when enabling
- 4 preset cards in 2-column grid, disabled when `!enabled`
- Selecting a preset → `updateConfig(...)` + `replayIntro()`
- "Play Preview" button, disabled when `!enabled`
- `useEffect([], () => { if (enabled) replayIntro(); })` — auto-preview on mount

**ProductVisualEditorPage.jsx:**
- Import `IntroPanel`
- Add to left sidebar switch: `{editorMode === "intro" && <IntroPanel />}`

**SettingsPanel.jsx:**
- Remove the entire `{/* Intro */}` section (lines 171–204 in current file)
- Remove `const intro = draftConfig.introConfig ?? {};` (line 37)

**index.css — new classes:**
```css
.pe-intro-panel--disabled { opacity: 0.45; pointer-events: none; }
.pe-intro-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pe-intro-card { display: flex; flex-direction: column; align-items: flex-start;
  padding: 10px 12px; background: var(--pe-surface-2); border: 1px solid var(--pe-border);
  border-radius: 7px; cursor: pointer; text-align: left; transition: border-color 0.15s; }
.pe-intro-card:hover:not(:disabled) { border-color: var(--pe-accent-dim); }
.pe-intro-card--active { border-color: var(--pe-accent); background: var(--pe-accent-subtle); }
.pe-intro-card__icon { font-size: 18px; margin-bottom: 4px; }
.pe-intro-card__name { font-size: 12px; font-weight: 600; color: var(--pe-text); }
.pe-intro-card__desc { font-size: 11px; color: var(--pe-text-muted); margin-top: 1px; }
```

**Acceptance criteria:**
- `editorMode === "intro"` renders IntroPanel (not placeholder)
- Enabling intro → preset grid becomes interactive, auto-plays animation
- Clicking a preset card → `draftConfig.introConfig.presetId` updates + counter increments
- "Play Preview" disabled when toggle is off
- SettingsPanel: no Intro section, no `durationMs`/`startDistanceMultiplier` controls

**Verification:**
1. Open Intro tab → IntroPanel renders with toggle + 4 cards
2. Toggle on → animation plays; click "Arc Reveal" → arc animation plays
3. Toggle off → cards and Play button dimmed/disabled
4. Open Scene tab → no Intro section visible

**Dependencies:** P8-T1 (store), P8-T2 (tab visible), P8-T4 (INTRO_PRESETS export)
**Files touched:** `IntroPanel.jsx` (new), `ProductVisualEditorPage.jsx`, `SettingsPanel.jsx`, `index.css`
**Scope:** M

---

#### P8-T6 — Preview mode replay trigger

**Files:** `frontend/src/admin/editor/ProductVisualEditorPage.jsx`

**Change:** Add one `useEffect` after the keyboard shortcuts effect:
```js
const replayIntro = useProductEditorStore((s) => s.replayIntro);

useEffect(() => {
  if (editorMode === "preview") replayIntro();
}, [editorMode]); // eslint-disable-line react-hooks/exhaustive-deps
```

**Acceptance criteria:**
- Switching `editorMode` to `"preview"` triggers intro animation
- Switching from `"preview"` to other modes does NOT replay
- Initial load in preview mode does NOT auto-play (only tab switch triggers)

**Verification:**
1. Open editor
2. Navigate away from Preview tab
3. Click Preview (Eye icon in CanvasToolbar) → intro animation plays on canvas

**Dependencies:** P8-T1 (replayIntro action)
**Files touched:** `frontend/src/admin/editor/ProductVisualEditorPage.jsx`
**Scope:** XS

---

### Phase 8 — Checkpoint

After P8-T6, verify end-to-end:

1. **Tab bar** — 6 icon-only tabs at 280px, no overflow, hover tooltip on each
2. **Intro tab** — opens IntroPanel; if enabled, animation auto-plays on canvas
3. **Preset grid** — all 4 cards visible; selecting each plays a visually distinct animation
4. **Toggle** — disabling dims grid + Play button; re-enabling auto-plays
5. **Preview mode** — switching to Preview replays the intro animation
6. **Interrupt** — click-dragging canvas during animation stops it immediately
7. **Zoom block** — scroll wheel during animation has no effect; normal after
8. **SettingsPanel** — no `durationMs`/`startDistanceMultiplier` inputs
9. **Schema migration** — old `draftConfig.introConfig` with `durationMs` migrates cleanly
10. **Lint + build** — `npm run lint` and `npm run build` pass (no new errors)
