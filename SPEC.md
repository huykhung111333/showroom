# SPEC: Product Visual Editor

**Version:** 1.0  
**Date:** 2026-06-18  
**Status:** Draft — awaiting approval before `/build auto`

---

## Objective

Replace the current form-based `ProductEditorPage` (at `/admin/products/:id/edit`) with a
full-screen, 3-panel visual editor at `/admin/products/:id/editor`. Admin can create a
product with one click, upload a 3D model, configure the scene visually, place hotspots
on the live 3D preview, build a tour guide with camera steps, and publish — all without
leaving the editor.

**Core constraint:** A product cannot be published unless it has a READY MODEL asset.
This gate is enforced server-side (the existing `assertProductCanBePublished` logic) and
reflected client-side via a publish checklist.

**Target user:** The single admin operator who currently manages products through the
form-based editor at `/admin/products/:id/edit`. The form-based editor remains accessible;
the new visual editor is an additive route, not a replacement of the existing one.

---

## Background: Existing Code That Must Be Reused

| Asset | Location | Used by |
|---|---|---|
| Model upload pipeline | `frontend/src/admin/ProductEditorPage.jsx` `uploadModelAsset()` | Phase 1 Asset panel |
| `productEditorModel.js` | `frontend/src/admin/productEditorModel.js` | Phase 1 validation helpers |
| `adminApi.js` upload functions | `frontend/src/admin/adminApi.js` | Phase 1 upload |
| `adminProductRoutes.js` | `backend/src/routes/adminProductRoutes.js` | All phases |
| `productLifecycle.js` | `backend/src/lib/productLifecycle.js` | Publish gate |
| `ShowroomDraft` pattern | `backend/prisma/schema.prisma` | `ProductDraft` model |
| `AdminCommon.jsx` | `frontend/src/admin/AdminCommon.jsx` | All shared UI atoms |
| `AdminApp.jsx` route parser | `frontend/src/admin/AdminApp.jsx` | New route registration |
| Asset upload flow | `backend/src/routes/adminUploadRoutes.js` | Asset panel |
| V1 viewer R3F setup | `frontend/src/app/` | Center canvas |

---

## Phases

### Phase 1 — Draft Creation + Editor Shell + Publish Gate

**Scope**

- "Create Product Draft" button on the products list creates a product instantly and
  redirects to the new editor route.
- New route `/admin/products/:id/editor` renders a full-screen 3-panel shell.
- Admin can upload a 3D model via the existing upload pipeline.
- Autosave writes to a new `ProductDraft` working copy (mirror of `ShowroomDraft`).
- Publish is blocked server-side and shows clear client-side errors when requirements
  are not met.

**Database changes**

Add migration `add_product_draft_and_visual_config`:

```sql
-- New model: ProductDraft (working copy, mirrors ShowroomDraft pattern)
-- Fields: id, productId (unique FK), configSnapshot (Json),
--         previewToken (unique, cuid default),
--         previewTokenExpiresAt (DateTime?), createdAt, updatedAt

-- New model: ProductPublishedConfig (snapshot at publish time)
-- Fields: id, productId (unique FK), configSnapshot (Json), publishedAt

-- Add to Product:
--   slug         String?  @unique
--   thumbnailAssetId String?  (FK → Asset, onDelete: SetNull)
--   environmentConfig  Json?
--   floorConfig        Json?
--   lightingConfig     Json?
--   cameraConfig       Json?
--   introConfig        Json?
```

**Product.status extension**

The existing `ProductStatus` enum (`DRAFT | PUBLISHED | ARCHIVED`) stays unchanged.
`UNPUBLISH` action sets status back to `DRAFT` (current behaviour already does this).
No new enum values in Phase 1.

**Backend tasks**

1. Prisma migration file and `prisma generate`.
2. `POST /api/admin/products` — create Product with `status: DRAFT`, empty
   `ProductDraft { configSnapshot: {} }`, return `{ id, name, status }`. Zod body:
   `{ name: string (1–200 chars) }`.
3. `GET /api/admin/products/:id/editor` — return product + draft `configSnapshot` +
   `publishedConfig` (if exists) + publish checklist results. Auth: JWT Bearer.
4. `PATCH /api/admin/products/:id/draft` — upsert `ProductDraft.configSnapshot` with
   incoming partial config. Zod: `{ config: z.record(z.unknown()) }`. Returns
   `{ updatedAt }`. Creates draft if missing.
5. `POST /api/admin/products/:id/validate` — run publish checklist, return
   `{ valid: boolean, errors: ValidationError[], warnings: Warning[] }`.
   Blocking errors: missing name, missing slug, missing modelAssetId, model not READY.
   Warnings: missing thumbnail, missing description.
6. Extend `PATCH /api/admin/products/:id/publish` to call validate first and return
   `400 { errors }` if invalid. On success: snapshot `ProductDraft.configSnapshot` into
   `ProductPublishedConfig`, update `Product` live fields (name, slug, thumbnailAssetId,
   environmentConfig, floorConfig, lightingConfig, cameraConfig, introConfig) from
   snapshot, set `status: PUBLISHED`.
7. `POST /api/admin/products/:id/revert` — copy `ProductPublishedConfig.configSnapshot`
   → `ProductDraft.configSnapshot`. Returns 404 if no published config exists.
8. `POST /api/admin/products/:id/duplicate` — Zod body `{ name: string }`. Clone
   product + draft config, new cuid ID, status DRAFT. Return `{ id, name }`.

**Frontend tasks**

1. Add route kind `product-visual-editor` to `parseAdminRoute` in `AdminApp.jsx`:
   pattern `/admin/products/:id/editor`.
2. `ProductVisualEditorPage` — full-screen shell (no admin sidebar/topbar). Same
   pattern as `ShowroomEditorPage` for the `showroom-edit` route kind.
3. `EditorLayout` — 3-column CSS grid: left sidebar 280px, center flex-grow, right
   panel 300px.
4. `EditorHeader` — product name (editable inline), `StatusBadge`, `AutosaveIndicator`
   ("Saved 2s ago" / "Saving…" / "Error"), `PreviewButton`, `PublishButton`.
5. `PublishButton` — disabled with tooltip listing errors when checklist not passed.
6. `useProductEditorStore` (Zustand) — holds `draftConfig`, `editorMode`,
   `autosaveStatus`, `isDirty`, `checklist`. Autosave: debounced 1500 ms, calls
   `PATCH /api/admin/products/:id/draft`.
7. `RightPanel` — `PublishChecklist` component listing blocking errors and warnings.
8. `AssetPanel` (left sidebar, mode=asset) — reuse upload flow from existing
   `ProductEditorPage.jsx` `uploadModelAsset()` logic. On READY: call
   `PATCH /api/admin/products/:id/draft` with `{ modelAssetId }`.
9. `CenterPreview` — placeholder canvas (grey with "No model loaded" message) until
   model is assigned. No R3F in Phase 1.
10. Products list "Create Product Draft" button → `POST /api/admin/products` →
    redirect `/admin/products/:id/editor`.

**Validation / tests**

- Backend integration tests:
  - `POST /api/admin/products` → creates Product + ProductDraft.
  - `PATCH /api/admin/products/:id/draft` → upserts configSnapshot.
  - `POST /api/admin/products/:id/validate` returns errors when model missing.
  - `PATCH /api/admin/products/:id/publish` returns 400 when no model.
  - `PATCH /api/admin/products/:id/publish` succeeds and creates ProductPublishedConfig.
  - `POST /api/admin/products/:id/revert` replaces draft configSnapshot.
  - `POST /api/admin/products/:id/duplicate` creates new product with cloned config.
- Frontend unit tests:
  - `useProductEditorStore` autosave debounce fires after 1500 ms.
  - `PublishButton` disabled state when checklist has errors.
- E2E smoke: navigate `/admin/products` → Create → redirect to `/editor` → status badge
  shows "Draft".

**Acceptance criteria**

- [ ] Clicking "Create Product Draft" on the products list redirects to
      `/admin/products/:id/editor`.
- [ ] Editor renders 3-panel layout (left sidebar / center / right panel).
- [ ] Uploading a READY MODEL asset enables the Publish button.
- [ ] Attempting to publish without a model returns validation errors.
- [ ] Autosave indicator transitions idle → saving → saved.
- [ ] Publish action sets status to PUBLISHED and creates ProductPublishedConfig.
- [ ] Revert action restores draft from last published config.
- [ ] Duplicate action creates new DRAFT product.

---

### Phase 2 — Visual Settings Editor + Live 3D Preview

**Scope**

Replace the `CenterPreview` placeholder with a real R3F canvas that reacts to settings
changes. Add a `SettingsPanel` in the left sidebar for environment, floor, lighting,
camera, intro, and view mode.

**Backend tasks**

- None required. Phase 1 `PATCH /api/admin/products/:id/draft` already accepts full
  `configSnapshot`. Environment list is already served by `GET /api/environments`.

**Frontend tasks**

1. `ProductEditorCanvas` — R3F Canvas that reads `draftConfig` from
   `useProductEditorStore`. Lazy-loaded chunk (same pattern as Showroom V2 viewer).
2. `EditorScene` — renders `<Model>`, `<Environment>`, `<Floor>`, `<Lighting>` from
   config. Uses Drei `<Environment>` and `<ContactShadows>`.
3. `SettingsPanel` in left sidebar when `editorMode === 'settings'`. Sections:
   - `EnvironmentSection` — dropdown of environments from API + background mode
     toggle (color / skybox / transparent) + color picker.
   - `FloorSection` — color picker, roughness slider, metalness slider, 4 preset
     buttons (Studio, Marble, Concrete, Wood).
   - `LightingSection` — preset dropdown (Studio, Outdoor, Sunset) + custom sliders
     for ambient/directional intensity.
   - `CameraSection` — FOV slider, min/max distance sliders, autoRotate toggle.
   - `IntroSection` — enable toggle, style dropdown (Fade, Zoom In, Orbit Reveal).
   - `ViewModeSection` — radio: Orbit / Turntable / Fixed.
4. `EditorModeTabs` in left sidebar header — tabs: Settings / Asset / Hotspot / Tour /
   Preview.
5. Canvas reacts to `draftConfig` changes via Zustand selector with no reload.
   All visual setting changes reflect within one render frame.

**Validation / tests**

- Frontend unit: each settings section emits correct `updateConfig` shape.
- Frontend unit: `EditorScene` receives correct R3F props from store selectors.
- E2E: change floor color → canvas background colour changes (screenshot assertion).

**Acceptance criteria**

- [ ] Changing environment dropdown updates the HDR environment in the canvas.
- [ ] Changing floor color updates the floor mesh color immediately.
- [ ] Changing lighting preset changes ambient/directional values.
- [ ] All settings changes are autosaved within 1500 ms.
- [ ] Canvas renders model at `/showroom/:id` parity (same environment, same floor).

---

### Phase 3 — Hotspot Editor

**Scope**

Admin can click directly on the 3D model surface to create a hotspot at the exact
intersection point. Existing hotspots are shown as draggable markers. A form panel
edits the selected hotspot.

**Backend tasks**

1. `PUT /api/admin/products/:id/hotspots` — replace-all hotspots in one batch. Zod
   body: array of `{ id?, title, description?, markerPosition[3], cameraPosition[3],
   target[3] }`. Returns `{ hotspots }`.
2. Extend `POST /api/admin/products/:id/validate` — hotspot title required, positions
   valid float arrays, no duplicate IDs.
3. Autosave `PATCH /api/admin/products/:id/draft` already stores hotspots array in
   configSnapshot. The `PUT /api/admin/products/:id/hotspots` endpoint syncs the
   normalized `Hotspot` table and is called on publish.

**Frontend tasks**

1. `HotspotPanel` in left sidebar when `editorMode === 'hotspot'`.
   - `HotspotList` — list of hotspot cards, click to select.
   - `HotspotForm` — edit title, description, icon type (Info / Camera / Material /
     Link / Media), action type (show_text / show_image / focus_camera /
     change_material / open_product_info / open_external_link).
2. `HotspotPlacer` R3F component — raycasts on pointer click against model mesh,
   emits surface intersection point. Active only in `editorMode === 'hotspot'`.
   Shows cursor crosshair when active.
3. `HotspotMarker` R3F component — sphere mesh at `markerPosition`, highlight ring
   on selected, drag-to-reposition via pointer events + raycast.
4. `addHotspot(position)` action on store — appends new hotspot with `localId`,
   default title "New Hotspot", triggers autosave.
5. Undo/redo stack (local session state) for add / move / delete hotspot.

**Validation / tests**

- Backend: integration test `PUT /api/admin/products/:id/hotspots` — replaces existing
  hotspots, rejects invalid position arrays.
- Frontend unit: `HotspotPlacer` emits correct Vector3 from mock raycast intersection.
- Frontend unit: `addHotspot` appends to draftConfig and marks isDirty.

**Acceptance criteria**

- [ ] Clicking the model surface in hotspot mode creates a marker at the click point.
- [ ] Dragging a marker repositions it; position is autosaved.
- [ ] Editing hotspot title/description autosaves within 1500 ms.
- [ ] Deleting a hotspot removes the marker from canvas immediately.
- [ ] Undo removes the last-added hotspot.
- [ ] Hotspot with missing title fails `POST /api/admin/products/:id/validate`.

---

### Phase 4 — Tour Guide + Camera Animation Presets

**Scope**

Admin builds a tour guide as an ordered list of camera steps. Each step stores a camera
position and target captured from the live canvas. A "Set current camera as step" button
populates the position from the orbiting camera. Tour preview animates the camera through
all steps.

**Database changes**

Add `transitionPreset String? @default("smooth_orbit")` to `TourStep`.
Migration: `add_tour_step_transition_preset`.

**Backend tasks**

1. `PUT /api/admin/products/:id/tour` — replace-all tour steps in one batch. Zod body:
   array of `{ id?, order, title, description?, cameraPosition[3], target[3],
   duration (> 0), dwellDuration (≥ 0), transitionPreset?, hotspotId?, linkedMedia? }`.
   Normalises order 0…N. Returns `{ tourSteps }`.
2. Extend `POST /api/admin/products/:id/validate` — tour step title required, camera
   positions valid, hotspotId references must exist in the product's hotspot list.
3. Prisma migration: `transitionPreset` on `TourStep`.

**Frontend tasks**

1. `TourPanel` in left sidebar when `editorMode === 'tour'`.
   - `TourStepList` — drag-reorder (HTML5 drag or pointer events), numbered rows.
   - "Add Step from current camera" button — captures canvas camera state, appends new
     step with `localId`.
   - `TourStepForm` — title, description, transition preset dropdown, duration slider
     (0.5 – 10 s), dwell duration slider (0 – 30 s), link-to-hotspot dropdown.
2. `setCurrentCameraAsStep(localId)` store action — reads camera `position` and
   `target` from a shared `editorCameraRef` (R3F imperative ref).
3. "Preview step" button — animates canvas camera to the step position using `gsap`
   (already a transitive dependency via Three.js ecosystem) or `useFrame` lerp.
4. Camera animation presets implemented as named lerp configurations:
   - `smooth_orbit` — spherical lerp, 1× speed multiplier.
   - `zoom_in` — linear move along radial, 1.5× speed.
   - `pan_left` — lateral translate, 1× speed.
   - `pan_right` — lateral translate right.
   - `overview_to_detail` — zoom + tilt.
5. Tour autoplay toggle in `TourPanel` header — runs preview sequence on click.

**Validation / tests**

- Backend: `PUT /api/admin/products/:id/tour` normalises order, rejects missing title.
- Backend: validate endpoint returns error when tour step hotspotId has no matching
  hotspot.
- Frontend unit: `setCurrentCameraAsStep` writes correct position from mock camera ref.
- Frontend unit: drag-reorder updates step `.order` values correctly.

**Acceptance criteria**

- [ ] "Add Step from current camera" captures the live camera position into a new step.
- [ ] Drag-reorder changes the step sequence; autosaved within 1500 ms.
- [ ] "Preview step" animates camera to the step's recorded position.
- [ ] Tour autoplay runs through all steps sequentially.
- [ ] Tour step referencing a deleted hotspot fails publish validation.
- [ ] `transitionPreset` is stored on `TourStep` in the database.

---

### Phase 5 — Presets / Duplicate / Revert / Version Panel / Polish

**Scope**

Built-in presets for environment + lighting + floor. Duplicate product action. Revert
to last published from right panel. Right panel version info. Keyboard shortcuts. Polish.

**Database changes**

New model `ProductPreset`:
```
id, name (unique), category (environment|lighting|floor|camera_animation),
isBuiltIn (default true), config Json, thumbnailAssetId String?,
createdAt, updatedAt. Index on category, isBuiltIn.
```

**Backend tasks**

1. Migration: `ProductPreset` model.
2. Seed file: built-in presets (Studio Light, Outdoor Soft, Sunset Warm for lighting;
   Studio White, Marble, Concrete, Wood for floor; 5 camera animation presets).
3. `GET /api/admin/product-presets?category=lighting` — returns preset list.
4. `POST /api/admin/products/:id/preset` — Zod body `{ presetId, mergeMode: 'replace'
   | 'merge' }`. Merges preset.config into draft configSnapshot. Returns updated draft.
5. `POST /api/admin/products/:id/duplicate` already in Phase 1.

**Frontend tasks**

1. `VersionPanel` in right panel — "Last published: 3 days ago" + "Revert to published"
   button (confirms with dialog before calling `POST /api/admin/products/:id/revert`).
2. Preset picker modal — browse presets by category with thumbnail. Triggered from
   settings sections (e.g. "Browse lighting presets" link).
3. Keyboard shortcuts: `Cmd/Ctrl+S` → immediate save; `H` toggle hotspot mode;
   `T` toggle tour mode; `P` → preview mode; `Esc` → settings mode.
4. `ShortcutHelp` overlay (reuse `AdminCommon` `ShortcutHelp` component).
5. Right panel `ProductInfoForm` — name, tagline (new field, stored in configSnapshot),
   CTA label + URL, specs list (label / value pairs).
6. Loading skeletons for editor data load phase.
7. Error boundary around `ProductEditorCanvas` with retry button.

**Validation / tests**

- Backend: `GET /api/admin/product-presets?category=lighting` returns seeded presets.
- Backend: `POST /api/admin/products/:id/preset` merges config correctly.
- Frontend unit: keyboard shortcut handler fires correct store action.
- E2E: apply lighting preset → canvas ambient intensity changes.

**Acceptance criteria**

- [ ] "Revert to published" restores draft config to last published snapshot.
- [ ] Preset picker shows built-in presets with thumbnails.
- [ ] Applying a lighting preset updates canvas lighting immediately.
- [ ] `Cmd+S` immediately triggers save without debounce.
- [ ] `ProductInfoForm` fields are stored in configSnapshot and appear in checklist.

---

### Phase 6 — Performance Validation + QA

**Scope**

Bundle size gate for editor chunk, GLB size warning in publish checklist, E2E coverage
for full create→configure→publish→revert flow, visual regression screenshots.

**Backend tasks**

1. Extend `POST /api/admin/products/:id/validate` — add warning when model
   `sizeBytes > 10_000_000` (10 MB) and blocking error when `sizeBytes > 100_000_000`.
2. No schema changes.

**Frontend tasks**

1. Bundle: editor canvas chunk must be separate (dynamic `import()`). Gate: gzip size
   < 600 KB.
2. `check:bundle` script already exists — verify editor chunk appears in output.
3. E2E Playwright suite additions:
   - Full flow: create draft → upload model → configure floor color → add hotspot →
     add tour step → publish → verify status PUBLISHED.
   - Revert flow: edit draft → revert → verify config restored.
   - Validation flow: publish without model → checklist shows error.
4. Visual regression: screenshot of editor shell with model loaded (stable bg colour).

**Validation / tests**

- `npm run check:bundle` must pass with editor chunk < 600 KB gzip.
- All 3 E2E scenarios must pass on `npm run test:e2e:ci`.
- Backend: validate endpoint returns warning for model > 10 MB.

**Acceptance criteria**

- [ ] Editor canvas chunk is code-split and < 600 KB gzip.
- [ ] E2E full publish flow passes.
- [ ] GLB > 10 MB shows warning in publish checklist (not blocking).
- [ ] GLB > 100 MB is a blocking error in publish checklist.

---

## Commands

```powershell
# Full release gate (must pass after every phase)
npm run release:verify

# Backend
cd backend && npm test

# Frontend
cd frontend && npm run test:unit
cd frontend && npm run lint
cd frontend && npm run build
cd frontend && npm run check:bundle
cd frontend && npm run test:e2e:ci

# Apply Prisma migration
cd backend && npx prisma migrate dev --name <migration_name>
cd backend && npm run prisma:generate
```

---

## Project Structure

New files introduced by this spec:

```text
backend/
  prisma/migrations/
    <ts>_add_product_draft_and_visual_config/  (Phase 1)
    <ts>_add_tour_step_transition_preset/       (Phase 4)
    <ts>_add_product_preset/                   (Phase 5)
  src/
    routes/
      adminProductEditorRoutes.js   (Phase 1 — new editor-specific endpoints)
    lib/
      productDraftService.js        (Phase 1 — draft upsert, validate, publish snapshot)

frontend/src/admin/
  ProductVisualEditorPage.jsx       (Phase 1 — full-screen shell)
  editor/
    EditorLayout.jsx                (Phase 1)
    EditorHeader.jsx                (Phase 1)
    EditorModeTabs.jsx              (Phase 1)
    AutosaveIndicator.jsx           (Phase 1)
    PublishButton.jsx               (Phase 1)
    PublishChecklist.jsx            (Phase 1)
    AssetPanel.jsx                  (Phase 1)
    RightPanel.jsx                  (Phase 1)
    VersionPanel.jsx                (Phase 5)
    ProductInfoForm.jsx             (Phase 5)
    settings/
      SettingsPanel.jsx             (Phase 2)
      EnvironmentSection.jsx        (Phase 2)
      FloorSection.jsx              (Phase 2)
      LightingSection.jsx           (Phase 2)
      CameraSection.jsx             (Phase 2)
      IntroSection.jsx              (Phase 2)
      ViewModeSection.jsx           (Phase 2)
    canvas/
      ProductEditorCanvas.jsx       (Phase 2)
      EditorScene.jsx               (Phase 2)
    hotspot/
      HotspotPanel.jsx              (Phase 3)
      HotspotList.jsx               (Phase 3)
      HotspotForm.jsx               (Phase 3)
      HotspotPlacer.jsx             (Phase 3)
      HotspotMarker.jsx             (Phase 3)
    tour/
      TourPanel.jsx                 (Phase 4)
      TourStepList.jsx              (Phase 4)
      TourStepForm.jsx              (Phase 4)
      TourPreviewCamera.jsx         (Phase 4)
    presets/
      PresetPickerModal.jsx         (Phase 5)

frontend/src/stores/
  useProductEditorStore.js          (Phase 1)
```

---

## Code Style

- All new backend files: Node.js ESM (`import`/`export`), same as existing routes.
- Backend validation: Zod 4 schemas in `backend/src/validation/`. Unknown keys rejected
  with `.strict()`.
- Frontend: React 19, function components, hooks. No class components.
- State: Zustand store in `frontend/src/stores/useProductEditorStore.js`.
- No TypeScript — project is JS. JSDoc for complex function signatures only.
- CSS: follow existing `admin-*` class naming convention from `AdminCommon.jsx`.
- No new npm packages unless unavoidable. Prefer existing: Zustand, Drei, R3F, Lucide.
- Editor canvas chunk must be in a separate dynamic `import()` to keep the main bundle
  clean.
- Follow `frontend-review.md` and `backend-review.md` skills for review criteria.

---

## Testing Strategy

| Layer | Tool | Scope |
|---|---|---|
| Backend integration | `node:test` | All new API endpoints |
| Frontend unit | `node:test` or Vitest (existing setup) | Store actions, validation helpers, component props |
| E2E | Playwright | Full publish flow, validation flow, revert flow |
| Visual regression | Playwright screenshot | Editor shell with model loaded |
| Bundle size | `check:bundle` script | Editor canvas chunk < 600 KB gzip |

Tests are written **before** the implementation (RED → GREEN) following the
`/build` TDD loop. Backend integration tests use the `x-admin-api-key` test header
(per architecture: test-only). Frontend tests use the existing unit test runner.

---

## Boundaries

### Always do

- Reuse existing upload pipeline (`createUpload`, `uploadAssetFile`, `completeUpload`
  from `adminApi.js`) without modification.
- Enforce publish gate server-side in `productDraftService.js`; never rely on
  client-side gate alone.
- Keep `Product.modelUrl` and `Product.status` backward-compatible (keep legacy column,
  keep existing enum values).
- Use JWT Bearer auth on all new admin endpoints (`requireAdminApiKeyForAllMethods`).
- Return `x-request-id` on all responses (existing middleware handles this).
- Add Prisma `@@index` for all new FK columns.
- Run `npm run release:verify` after each phase before committing.

### Ask first about

- Adding a new npm dependency.
- Changing existing API contracts that other admin pages consume
  (e.g. modifying `GET /api/admin/products` response shape).
- Modifying existing `adminProductRoutes.js` endpoints in ways that affect the
  existing form-based `ProductEditorPage`.
- Any destructive database migration (column drop, rename).
- Changing `ProductStatus` enum values.

### Never do

- Remove or modify `Product.modelUrl` or `Product.status` existing enum values.
- Expose R2 credentials or presigned URLs to the browser beyond the existing upload
  pipeline pattern.
- Skip backend validation before publish (even if client already validated).
- Commit secrets or real environment values.
- Use `x-admin-api-key` in non-test production code paths.
- Add `console.log` to production code paths.
- Store absolute URLs in database columns (asset keys are relative paths only).

---

## Open Questions (decide before Phase 3)

1. **Hotspot action types in scope for Phase 3:** The plan lists 6 action types
   (`show_text`, `show_image`, `show_video`, `focus_camera`, `change_material`,
   `open_external_link`). Should Phase 3 implement all 6 or only `show_text` +
   `focus_camera` as MVP?

2. **Preview route for Product Draft:** Should `POST /api/admin/products/:id/preview-token`
   be added in Phase 1 so the "Preview" button opens the public viewer with draft data,
   or is preview-in-editor canvas sufficient for Phases 1–3?

3. **`READY_FOR_REVIEW` status:** The plan proposed adding this enum value. Decision:
   skip for single-admin MVP (current DRAFT→PUBLISHED flow is sufficient)?
   **Recommendation:** Skip — add if multi-role review is requested later.

---

*Approve this spec to proceed to `/build auto`.*
