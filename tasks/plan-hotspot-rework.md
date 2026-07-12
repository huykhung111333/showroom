# PLAN — Hotspot Feature Rework

Derived from `SPEC.md` (Hotspot Feature Rework, 2026-07-10). Read that first.
Working todo list: `tasks/todo-hotspot-rework.md`.

This plan slices the work **vertically**: each task delivers one complete,
verifiable path (data → logic → UI → test), not a horizontal layer. Tasks are
grouped by the spec's five phases with a **checkpoint** (human review + green
release gate) between phases.

Conventions:
- IDs `T<phase>.<n>`. Dependencies listed per task.
- Every task ends **green**: new tests pass, existing suites pass, and the
  layer's commands from `SPEC.md §4` run clean.
- TDD for pure logic (write the failing test first).
- No app-code changes outside the files a task names.

---

## Dependency graph

```
Phase 0 (foundation)
  T0.1 normalizeHotspot (frontend pure) ──┬────────────────────────────┐
  T0.2 backend validators (accept new)    │                            │
  T0.3 publish round-trip test ───────────┘                            │
                                                                        │
Phase 1 (correctness & parity) — all depend on T0.1                     │
  T1.1 front-facing placement   ← T0.1                                  │
  T1.2 HotspotPin (HTML) marker ← T0.1        (independent of T1.1/1.3) │
  T1.3 resolveTransition engine ← T0.1        (independent of T1.1/1.2) │
  T1.4 tab UX cleanup           ← T0.1, T1.2, T1.3                      │
  === CHECKPOINT A (all 4 customer complaints fixed) ===               │
                                                                        │
Phase 2 (customization) — depend on Phase 1                            │
  T2.1 marker.style plumbing    ← T0.1, T1.2                            │
  T2.2 style editor UI          ← T2.1                                  │
  T2.3 drag-to-reposition       ← T1.1, T1.2                            │
  === CHECKPOINT B ===                                                  │
                                                                        │
Phase 3 (rich content) — depend on Phase 2                             │
  T3.1 action.media             ← T0.1, T0.2                            │
  T3.2 richBody + sanitizer     ← T0.1, T0.2                            │
  T3.3 layers/groups            ← T0.1                                  │
  T3.4 advanced visibilityRule  ← T0.1                                  │
  === CHECKPOINT C ===                                                  │
                                                                        │
Phase 4 (guided experience) — depend on Phase 3                        │
  T4.1 sequential guided tour   ← T1.3, T3.3                            │
  T4.2 distance/occlusion fade  ← T1.2, T3.4                            │
  T4.3 click analytics          ← T0.2                                  │
  === CHECKPOINT D + docs update ===
```

Parallelizable within a phase: T1.2 ∥ T1.3 (then T1.4); T3.1 ∥ T3.2 ∥ T3.3 ∥ T3.4.

---

## Phase 0 — Foundation & schema

### T0.1 — `normalizeHotspot` schema-v2 helper (pure)
- **Goal:** one function upgrades any legacy hotspot shape to schema v2 in memory,
  supplying all new-field defaults. Nothing else may hand-roll defaults.
- **Files:** add `frontend/src/canvas/hotspotSchema.js`; add
  `frontend/tests/hotspotSchema.test.js`. Wire read sites incrementally
  (store selectors, `HotspotForm` `normalize*`, `viewerConfig.js`,
  `hotspotAnchors.resolveHotspotAnchor`) — keep those call-site swaps minimal and
  covered by their own suites.
- **Approach:** pure, framework-free. Accepts legacy top-level
  (`markerPosition/cameraPosition/target/actionType/iconType`, string
  `visibilityRule`) and nested shapes; returns canonical v2 (SPEC §3.2) with
  defaults `marker.style.shape="dot"`, `idleAnimation="pulse"`,
  `focus.easingId="smooth"`, object `visibilityRule.mode="always"`.
- **Acceptance:** unit tests for each legacy variant + already-v2 (idempotent);
  defaults exact per spec; no mutation of input.
- **Verify:** `cd frontend && npm run test:unit && npm run lint`.
- **Deps:** none.

### T0.2 — Backend validators accept + default new fields
- **Goal:** `productDraftService` accepts `marker.style`, `focus.easingId`,
  `action.media`, `action.richBody`, `layerId`, object `visibilityRule` without
  blocking save; invalid values coerce to defaults (non-fatal), never throw.
- **Files:** `backend/src/lib/productDraftService.js`
  (`validateHotspotMarker/Focus/Action` + new `validateHotspotStyle/Media`);
  extend `backend/test/productEditor.integration.test.js` (or a focused unit test)
  for accept / default / reject-invalid.
- **Acceptance:** valid v2 hotspot saves; unknown enum values → default + no error;
  malformed `media.assetKey` (absolute URL) rejected per asset-key rule.
- **Verify:** `cd backend && npm run prisma:generate && npm test`.
- **Deps:** none (parallel with T0.1).

### T0.3 — Publish round-trip fidelity test (no schema change)
- **Goal:** prove new fields survive publish via `publishedConfig.configSnapshot`
  (SPEC §3.1 — no migration).
- **Files:** `backend/test/productEditor.integration.test.js`.
- **Approach:** create draft with `marker.style` + `focus.easingId` → publish →
  fetch served product → assert `configSnapshot.hotspots[0]` retains both.
- **Acceptance:** test green; **no Prisma schema/migration diff** introduced.
- **Verify:** `cd backend && npm test`.
- **Deps:** T0.2 (so the fields validate on save).

**Exit Phase 0:** legacy products load unchanged; `npm run release:verify` green.

---

## Phase 1 — Correctness & parity  (fixes all four complaints)

### T1.1 — Front-facing placement (fix "hotspot xuyên tường")
- **Goal:** clicking the visible outer surface never lands a hotspot on an
  interior/back face.
- **Files:** add pure helper `selectFrontFacingHit(intersections, camera)` in
  `frontend/src/canvas/hotspotAnchors.js`; use it in
  `frontend/src/admin/editor/EditorScene.jsx` `handleSurfaceClick`; offset marker
  toward camera side in `HotspotMarker.jsx` / `ViewerHotspots.jsx`
  (`offsetHotspotPosition`). Tests: extend `frontend/tests/hotspotAnchors.test.js`
  + `frontend/tests/placementBaseline.test.js`.
- **Approach:** reject hits where `dot(worldNormal, cameraToPoint) >= 0`; pick the
  nearest front-facing intersection; if none, no-op (create nothing). R3F exposes
  the nearest hit only, so read `event.intersections` when present.
- **Acceptance:** unit test over synthetic intersections (front vs back) picks
  front; e2e places on outer surface of a hollow box; clicking through an opening
  creates nothing.
- **Verify:** `npm run test:unit`; targeted e2e in `productEditor.e2e.spec.js`.
- **Deps:** T0.1.

### T1.2 — `HotspotPin` HTML marker (small blinking dot, easy to click)
- **Goal:** replace the world-unit 3D mesh with a drei `<Html occlude>` pin using
  the existing `.pe-hotspot-pin` / `.pv-hotspot-pin` CSS; remove `isOccluded`.
- **Files:** add `frontend/src/canvas/HotspotPin.jsx`; use it in
  `admin/editor/HotspotMarker.jsx` and `viewer/ViewerHotspots.jsx`; delete
  `frontend/src/canvas/HotspotPin3D.jsx`; verify `.pe-hotspot-pin` markup in
  `index.css` matches (add shape/anim variant classes only if missing). Tests:
  extend `frontend/tests/markerDisplayControls.test.js` (render + active/hover).
- **Approach:** `<Html center occlude>` rendering the pin button; `active` /
  `hovered` / `onClick`; constant screen-space size. Confirm occlude perf with
  ~12 pins (SPEC §9).
- **Acceptance:** consistent on-screen size across models; hidden behind geometry;
  hover enlarges (existing CSS `scale(1.14)`); click registers reliably; both
  editor and viewer render it.
- **Verify:** `npm run test:unit && npm run lint && npm run build`; browser-verify
  hover/blink/occlusion.
- **Deps:** T0.1.

### T1.3 — Real transition engine (`resolveTransition` + easing)
- **Goal:** `smooth_orbit`, `dolly_in`, `fly_in`, `cut` produce **distinct**
  camera paths; `focus.easingId` is honored. Unify the two duplicated animators.
- **Files:** add `frontend/src/canvas/hotspotTransitions.js`
  (`resolveTransition(preset, easingId)` + easing table
  `linear|smooth|ease_out|back`); consume in
  `viewer/ViewerCameraControllers.jsx` (`CameraFocusController`) **and**
  `admin/editor/HotspotPreviewCamera.jsx` (dedupe the copy-pasted lerp);
  normalize in `viewer/viewerConfig.js` (`normalizeFocusTarget`). Tests: add
  `frontend/tests/hotspotTransitions.test.js`.
- **Approach:**
  - `smooth_orbit`: slerp the start→end offset vector around target + lerp radius.
  - `dolly_in`: fix direction, interpolate radius only.
  - `fly_in`: position lerp with mild back-ease overshoot on arrival.
  - `cut`: instant. Reuse scratch `Vector3` refs; **no per-frame allocation**.
- **Acceptance:** unit test asserts the three non-cut presets yield **different**
  camera positions at t=0.5 for identical start/end; easingId changes the timing
  curve; `cut` unchanged; preview and viewer share one code path.
- **Verify:** `npm run test:unit`; browser-verify each preset visibly differs.
- **Deps:** T0.1.

### T1.4 — Hotspot tab UX cleanup
- **Goal:** placement is discoverable; camera-transition settings are correctly
  labeled; list has core actions.
- **Files:** `admin/editor/HotspotPanel.jsx`, `admin/editor/HotspotForm.jsx`,
  `index.css`, `i18n/locales/{en,vi}/editor.json`. Tests: extend
  `frontend/tests/productEditorStore.test.js` (duplicate/visibility actions) and
  `productEditor.e2e.spec.js` (affordance + regrouped form).
- **Approach:**
  - Placement active → crosshair cursor + canvas overlay hint; `Esc` sets
    `hotspotPlacementMode="idle"`.
  - Split `<details>`: **"Camera transition"** group (preset + duration + easing)
    vs **"Anchor"** group (read-only anchor data).
  - List item: inline rename, duplicate (store `duplicateHotspot`), per-hotspot
    visibility toggle, "fly camera to hotspot" (reuse `previewHotspot`), visible
    drag handle.
- **Acceptance:** e2e covers placement affordance, regrouped form, and each list
  action; existing editor suites unchanged.
- **Verify:** `npm run test:unit && npm run lint && npm run test:e2e:ci`.
- **Deps:** T0.1, T1.2, T1.3.

### ✅ CHECKPOINT A  (human review)
All four customer complaints resolved. Run full `npm run release:verify`.
Browser-verify (`/verify`): placement accuracy on a hollow model, blink + hover +
occlusion, four distinct transitions, new list actions. **Stop for review before
Phase 2.**

---

## Phase 2 — Customization & expressiveness

### T2.1 — `marker.style` plumbing (schema → CSS vars/classes)
- **Goal:** `marker.style` (shape/icon/color/size/idleAnimation/label) flows from
  data to the pin as CSS custom properties + variant classes.
- **Files:** `frontend/src/canvas/HotspotPin.jsx` (map style→`--hotspot-color`,
  `--hotspot-size`, shape/anim class), `index.css` (shape/anim variants;
  `idleAnimation: pulse|none|ring`), `hotspotSchema.js` (already defaults it).
  Tests: `frontend/tests/markerDisplayControls.test.js` (mapping).
- **Acceptance:** style values render distinct pins; defaults unchanged from T1.2.
- **Verify:** `npm run test:unit && npm run build`.
- **Deps:** T0.1, T1.2.

### T2.2 — Style editor UI + live preview
- **Files:** `admin/editor/HotspotForm.jsx` (style group: shape, color picker,
  size S/M/L, idle animation, optional always-on label),
  `i18n/locales/{en,vi}/editor.json`. Tests: e2e in `productEditor.e2e.spec.js`.
- **Acceptance:** changing style updates the canvas marker immediately and
  survives save/publish (ties to T0.3 fidelity).
- **Verify:** `npm run test:e2e:ci`; browser-verify live preview.
- **Deps:** T2.1.

### T2.3 — Drag-to-reposition marker
- **Files:** `admin/editor/HotspotMarker.jsx` / `HotspotPin.jsx` (drag on surface),
  `admin/editor/EditorScene.jsx` (re-raycast on drag, reuse
  `createMeshSurfaceAnchor`), store `updateHotspot`. Tests: store test for anchor
  re-resolution.
- **Approach:** pointer-drag re-raycasts the model with the T1.1 front-facing
  rule; snap to surface; persist new anchor.
- **Acceptance:** dragging moves + re-anchors; back-face rule respected; persists.
- **Verify:** `npm run test:unit`; browser-verify drag.
- **Deps:** T1.1, T1.2.

### ✅ CHECKPOINT B  (human review) — `release:verify` green + browser-verify.

---

## Phase 3 — Rich content

### T3.1 — `action.media` (image/video via asset key)
- **Files:** `hotspotSchema.js`, `productDraftService.js` (validate assetKey is a
  safe relative path, not URL), `api/responseValidation.js`,
  `admin/editor/HotspotForm.jsx` (media picker via existing asset flow), viewer
  panel component (`ProductViewerExperience`/detail). Tests: backend validation +
  frontend render.
- **Acceptance:** media renders in viewer panels via asset-proxy; absolute URLs
  rejected; no fidelity loss on publish.
- **Verify:** backend `npm test`; frontend `npm run test:unit`.
- **Deps:** T0.1, T0.2.

### T3.2 — `richBody` minimal Markdown + sanitizer
- **Files:** small allowlist renderer (`strong/em/a/br/p/ul/li`, links http/https
  via existing `isSafeUrl`), viewer panel, `HotspotForm` editor. Tests: sanitizer
  unit tests (XSS payloads stripped).
- **Acceptance:** bold/italic/link/list render; `<script>/<iframe>/on*` stripped;
  no `dangerouslySetInnerHTML` on unsanitized input.
- **Verify:** `npm run test:unit`.
- **Deps:** T0.1, T0.2.

### T3.3 — Layers / groups (`layerId`)
- **Files:** store (layer CRUD), `HotspotPanel` (assign layer), viewer group
  toggle UI. Tests: store + viewer toggle.
- **Acceptance:** hotspots group by layer; viewer toggles groups on/off.
- **Verify:** `npm run test:unit && npm run test:e2e:ci`.
- **Deps:** T0.1.

### T3.4 — Advanced `visibilityRule`
- **Files:** `viewerConfig.js` / viewer marker filter
  (variant/tour_step/distance), `HotspotForm` rule editor. Tests: each mode.
- **Acceptance:** `variant` shows only when color/material active; `tour_step`
  ties to active step; `distance` fades beyond `maxDistance`.
- **Verify:** `npm run test:unit`.
- **Deps:** T0.1.

### ✅ CHECKPOINT C  (human review) — `release:verify` green + preview-verify viewer.

---

## Phase 4 — Guided experience

### T4.1 — Sequential guided tour (next/prev)
- **Files:** viewer tour controller (build on `play_tour_step`), keyboard arrows.
  Tests: sequencing (advance/reverse with correct transitions via T1.3).
- **Acceptance:** ordered next/prev with correct camera transitions.
- **Deps:** T1.3, T3.3.

### T4.2 — Distance / occlusion fade
- **Files:** `HotspotPin.jsx` (opacity by camera distance + occlude); respects
  `visibilityRule.maxDistance`. Tests: fade math unit test.
- **Acceptance:** markers fade with distance; respect maxDistance.
- **Deps:** T1.2, T3.4.

### T4.3 — Per-hotspot click analytics
- **Files:** viewer click emits count-only event; backend aggregate endpoint;
  admin surfacing. Tests: event fires once per click; no PII.
- **Acceptance:** counts aggregate per hotspot; single event per click.
- **Deps:** T0.2.

### ✅ CHECKPOINT D  (human review)
`release:verify` green. **Update `docs/`** (02_ARCHITECTURE, 03_CURRENT_STATE,
05_DECISIONS, 04_ROADMAP) per CLAUDE.md; keep `SPEC.md` in sync. Final
browser/preview verification of the full feature.

---

## Global verification (per SPEC §4)
```powershell
npm run release:verify              # gate before every checkpoint
cd backend  && npm run prisma:generate && npm test
cd frontend && npm run test:unit && npm run lint && npm run build && npm run check:bundle && npm run test:e2e:ci
```

## Risks / watch-items
- **drei `<Html occlude>` cost** at ~12 pins — measure at T1.2 against the FPS HUD
  (SPEC §9); fall back to a sprite only if a real regression appears.
- **Two camera animators** must not diverge again — T1.3 unifies them; do not
  leave a second lerp copy in `HotspotPreviewCamera`.
- **Legacy data** — every read must go through `normalizeHotspot`; grep for direct
  `hotspot.markerPosition` / `actionType` access after T0.1.
- **Asset-key rule** — media is a safe relative key, never a public URL (T3.1).
