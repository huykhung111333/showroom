# SPEC — Hotspot Feature Rework (Product Editor + Viewer)

Status: **Shipped** · Owner: Showroom team · Created: 2026-07-10 · Completed:
2026-07-11 (Checkpoint D). All four phases implemented and browser-verified;
see `tasks/todo-hotspot-rework.md` for the per-task record and deviations,
and `docs/02_ARCHITECTURE.md` § Hotspot Schema V2 for the as-built design.

> Supersedes the previous `SPEC.md` (Viewer Pages Rework — Home Redesign, Split
> Detail Pages, Catalog Search, shipped 2026-07-04). That content is preserved
> in git history and is not lost.

This spec defines a full rework of the Showroom hotspot feature across the
product **editor** and the **viewer**, from bug-fix baseline through a complete,
production-grade capability. Scope was confirmed as **all four phases**, with
authorization to redesign the hotspot schema and migrate (or discard) existing
hotspot data. Marker rendering uses an **HTML overlay** (typical product has
1–3 hotspots, rarely >10, so DOM cost is negligible and quality/consistency
win).

Read alongside `docs/02_ARCHITECTURE.md` and the review skills in `skills/`.

---

## 1. Objective

### 1.1 Problem

The current hotspot feature is functional but "sơ sài" (bare-bones) and has four
customer-reported defects:

1. **Placement passes through walls.** On enclosed/hollow models (e.g. a box
   with an interior cavity), clicking to place a hotspot lands it on an
   *interior* surface even though the user clicked what looks like the outside.
   Root cause: [`EditorScene.jsx` `handleSurfaceClick`](frontend/src/admin/editor/EditorScene.jsx#L62-L91)
   accepts the raycast hit without checking that the hit face points toward the
   camera (no back-face rejection), and [`HotspotMarker.jsx`](frontend/src/admin/editor/HotspotMarker.jsx#L8)
   offsets along a possibly inward-facing normal.

2. **Animation looks broken and there are too few.**
   [`CameraFocusController`](frontend/src/viewer/ViewerCameraControllers.jsx#L105-L167)
   ignores `transitionPreset` entirely except `"cut"`. `smooth_orbit`,
   `dolly_in`, and `fly_in` all run the *same* cubic-eased straight-line lerp.
   `focus.easingId` is stored but never read. The four options in
   [`HotspotForm.jsx`](frontend/src/admin/editor/HotspotForm.jsx#L17-L22) are
   cosmetic. Markers also have no idle animation.

3. **Marker is hard to click and is not the requested "small blinking dot."**
   [`HotspotPin3D`](frontend/src/canvas/HotspotPin3D.jsx) is a static 3D mesh
   sized in **world units** (`BASE_SCALE = 0.62`), so it is inconsistently
   large/small across models. Every click/hover runs a full-scene occlusion
   raycast (`isOccluded`) that frequently rejects valid clicks. A complete
   HTML-pin design already exists in
   [`index.css`](frontend/src/index.css#L3300-L3406)
   (`.pe-hotspot-pin` / `.pv-hotspot-pin`: 9px dot, `hotspot-pulse` blink,
   `hotspot-spark`, hover `scale(1.14)`, `is-active` state) — exactly what the
   customer asked for — but it is **orphaned CSS** rendered by no component.

4. **Hotspot tab UX is weak.** Placement is a hidden mode toggle with no cursor
   feedback; camera-transition settings are mislabeled under an "Anchor"
   `<details>`; list lacks rename/duplicate/visibility/"fly-to"; drag-reorder
   has no handle affordance.

### 1.2 Goal

Deliver a hotspot feature that is **accurate to place, expressive to configure,
consistent and easy to interact with, and rich enough to drive marketing**,
without material quality/performance regressions. Reuse the existing pulse-pin
CSS design and the existing anchor-resolution system where sound; rewrite the
marker component, the camera-transition engine, and the hotspot data schema.

### 1.3 Target users

- **Editors (admin):** place, style, and configure hotspots on a product model.
- **End viewers (public):** discover and interact with hotspots on the product.

### 1.4 Non-goals

- No change to the tour-step, variant, gallery, or environment subsystems beyond
  the interfaces hotspots already touch (`play_tour_step`, `toggle_variant`).
- No new backend auth surface; existing session-cookie + CSRF model unchanged.

---

## 2. Scope & Phasing

Each phase is independently shippable and leaves the feature in a working state.

| Phase | Theme | Ships |
|------|-------|-------|
| **0** | Foundation & schema | New hotspot schema v2, marker style/animation/focus fields, migration/normalization, no visible behavior change beyond defaults |
| **1** | Correctness & parity | Placement no longer passes through walls; HTML pulse-pin marker (small blinking dot, hover-to-grow, occlusion-aware); real transition presets; tab UX cleanup |
| **2** | Customization & expressiveness | Per-hotspot style (color/size/icon/label), idle-animation styles, post-placement drag-to-reposition |
| **3** | Rich content | Image/video/rich-text panels, hotspot layers/groups, advanced visibility rules |
| **4** | Guided experience | Sequential guided tour (next/prev), distance/occlusion fade, per-hotspot click analytics |

Phase 0 lands first because Phases 1–4 all depend on the schema and the shared
marker component.

---

## 3. Architecture & Data Model

### 3.1 Two persistence paths (current, confirmed)

- **Draft (source of truth for editing):** `ProductDraft.config` JSON. Full
  fidelity `marker` / `focus` / `action` objects, validated by
  [`productDraftService.js`](backend/src/lib/productDraftService.js#L119-L286).
- **Published relational projection:** `Hotspot` rows
  ([schema.prisma:253](backend/prisma/schema.prisma#L253)) carry only
  `title, description, markerPosition, cameraPosition, target, displayOrder`.
  Rich anchor/focus/action data is **dropped on publish**.
- **Viewer runtime** reads a product config whose hotspots are validated by
  [`responseValidation.js`](frontend/src/api/responseValidation.js#L297-L344),
  which *does* expect `marker` / `focus` / `action`.

**Decision (Phase 0) — RESOLVED, no schema change needed.** Verified in
[`publishProductDraft`](backend/src/lib/productDraftService.js#L357-L411):
publish writes the **entire** `draft.configSnapshot` verbatim into
`publishedConfig.configSnapshot`, and
[`serializeProduct`](backend/src/lib/productLifecycle.js#L14-L26) returns that
snapshot to the viewer. The relational `Hotspot` table
([schema.prisma:253](backend/prisma/schema.prisma#L253)) is only a **secondary
denormalized projection** for tour-step FKs and validation — the viewer does
**not** read it. Therefore all new hotspot fields (`marker.style`,
`focus.easingId`, `action.media`, …) round-trip losslessly through the snapshot
with **no new columns and no storage migration**. Task 0.4 reduces to a
round-trip test asserting the new fields survive publish. The relational
`Hotspot` rows stay as-is (`syncHotspotsAndTourSteps` unchanged).

### 3.2 Hotspot schema v2

Canonical shape stored in `draftConfig.hotspots[]` and carried through publish.
All new fields are optional with safe defaults so legacy hotspots keep working.

```jsonc
{
  "localId": "hs-…",            // editor identity (existing)
  "id": "cuid",                 // persisted identity after publish (existing)
  "title": "string",
  "description": "string",

  "marker": {
    "anchor": { … },            // existing anchor system, unchanged (mesh_surface | floor | legacy)
    "position": [x, y, z],      // world fallback (existing)
    "normal": [x, y, z],        // existing
    "anchorMode": "surface|floor",
    "objectName": "string|null",
    "materialName": "string|null",
    "style": {                  // NEW (Phase 2)
      "shape": "dot|numbered|icon|label",   // default "dot"
      "icon": "info|plus|arrow|price|null", // default "info" when shape=icon
      "color": "#RRGGBB|null",              // default null → theme accent
      "size": "s|m|l",                      // default "m"
      "idleAnimation": "pulse|none|ring",   // default "pulse" (small, distinct set)
      "labelText": "string|null",           // shown when shape=label
      "alwaysShowLabel": false
    }
  },

  "focus": {
    "enabled": true,
    "cameraPosition": [x, y, z],
    "target": [x, y, z],
    "transitionPreset": "smooth_orbit|dolly_in|fly_in|cut", // now behaviorally distinct
    "easingId": "linear|smooth|ease_out|back",              // NOW READ (Phase 1)
    "durationMs": 1200
  },

  "action": {
    "type": "show_panel|show_callout|open_url|play_tour_step|toggle_variant|none",
    "url": "string",
    "variantColorId": "string|null",
    "variantMaterialId": "string|null",
    "tourStepId": "string|null",
    "media": {                  // NEW (Phase 3), only for panel/callout
      "type": "none|image|video",
      "assetKey": "safe/relative/path", // asset key, NOT a public URL
      "alt": "string"
    },
    "richBody": "string|null"   // NEW (Phase 3): sanitized limited markup
  },

  "layerId": "string|null",     // NEW (Phase 3): group membership
  "visibilityRule": {           // NEW (Phase 3), superset of legacy "always"
    "mode": "always|variant|tour_step|distance",
    "variantColorId": "string|null",
    "variantMaterialId": "string|null",
    "tourStepId": "string|null",
    "maxDistance": 0
  }
}
```

Legacy top-level fields (`markerPosition`, `cameraPosition`, `target`,
`actionType`, `iconType`, string `visibilityRule`) remain readable via
normalization; new writes use the nested shape.

### 3.3 Migration / normalization

- **Read path:** a single `normalizeHotspot(raw)` helper (frontend) upgrades any
  legacy shape to schema v2 in memory. Backend
  `productDraftService.js` validators extended to accept (and default) the new
  fields; unknown/invalid values fall back, never throw.
- **Data migration: none required.** Rich hotspot data lives in the config
  snapshot JSON (see §3.1), so no Prisma column changes and no data migration.
  `normalizeHotspot` supplies defaults (`shape:"dot"`, `idleAnimation:"pulse"`,
  `easingId:"smooth"`) at read time. No existing hotspot is deleted.
- Authorization to hard-reset hotspots exists but is **not** exercised by
  default; a hard reset is only a fallback if a specific product's legacy data
  cannot be normalized (must be surfaced to the user first — see Boundaries).

### 3.4 Shared marker component

New `HotspotPin` (drei `<Html>` overlay) replaces `HotspotPin3D` in **both**
editor ([`HotspotMarker.jsx`](frontend/src/admin/editor/HotspotMarker.jsx)) and
viewer ([`ViewerHotspots.jsx`](frontend/src/viewer/ViewerHotspots.jsx)). It:

- renders the existing `.pe-hotspot-pin` / `.pv-hotspot-pin` markup,
- maps `marker.style` → CSS custom properties (`--hotspot-color`,
  `--hotspot-size`) and a shape/animation class,
- uses drei `<Html occlude>` for depth-correct hiding — **removing** the manual
  `isOccluded` full-scene raycast,
- exposes `active` / `hovered` / `onClick` and a stable screen-space hit area.

The camera-transition engine `CameraFocusController` gains a
`resolveTransition(preset, easingId)` module that produces distinct
position/target interpolation curves (see §5.2).

---

## 4. Commands

Per `CLAUDE.md`. Run the relevant subset for the layer you touch; run the full
gate before declaring done.

```powershell
# Full release gate (run before "done")
npm run release:verify

# Backend (draft validation, publish round-trip) — no schema migration needed
cd backend
npm ci
npm run prisma:generate
npm test

# Frontend (marker, camera engine, editor UI)
cd frontend
npm ci
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci
```

Every phase must leave `npm run release:verify` green.

---

## 5. Detailed Feature Spec

### 5.0 Phase 0 — Foundation & schema

**5.0.1** Add `normalizeHotspot` (frontend, `frontend/src/canvas/hotspotSchema.js`)
returning schema-v2 objects from any legacy shape. Pure, unit-tested.

**5.0.2** Extend backend draft validators
([`productDraftService.js`](backend/src/lib/productDraftService.js)) to accept
and default `marker.style`, `focus.easingId`, `action.media`, `action.richBody`,
`layerId`, object `visibilityRule`. Invalid values are coerced to defaults with
a non-fatal warning, never a hard error that blocks save.

**5.0.3** No storage migration. Rich hotspot data already round-trips through
`publishedConfig.configSnapshot` (verified — see §3.1). Leave the relational
`Hotspot` table and `syncHotspotsAndTourSteps` unchanged.

**5.0.4** Add a publish round-trip test: create a hotspot with
`marker.style` + `focus.easingId` → publish → fetch published config → assert
the new fields survive verbatim in `configSnapshot.hotspots`.

**Acceptance (Phase 0)**
- Legacy products load with zero visible change; `normalizeHotspot` covered by
  unit tests for each legacy variant (top-level `markerPosition`, string
  `visibilityRule`, `actionType`, missing `focus`).
- Saving a hotspot with new fields persists and republishes losslessly
  (integration test).
- `npm run release:verify` green.

**Shipped as specified.** No deviations.

### 5.1 Phase 1 — Correctness & parity

**5.1.1 Placement no longer passes through walls.**
In `handleSurfaceClick`, reject a raycast hit whose face normal points **away**
from the camera (`dot(worldNormal, cameraToPoint) >= 0` ⇒ back-face). When the
nearest hit is a back-face, use the nearest **front-facing** intersection
instead; if none, ignore the click (no hotspot created). Offset the marker
toward the camera side, not blindly along a possibly-inward normal.

- Acceptance: On a hollow box model, clicking the visible outer top/side always
  places the hotspot on that outer surface; clicking through an opening never
  lands a hotspot on an interior wall. Covered by a unit test over the
  hit-selection helper (front-facing filter) with synthetic intersections, and
  an e2e placement check.

**5.1.2 HTML pulse-pin marker.**
Replace `HotspotPin3D` with `HotspotPin` (drei `<Html occlude>`) using the
existing pulse CSS. Default marker = small blinking dot; hover enlarges
(`scale(1.14)`, existing CSS); `is-active` state on select. Remove `isOccluded`
raycast.

- Acceptance: Marker renders at a **consistent on-screen size** regardless of
  model scale; is hidden when behind geometry (drei occlude); hover/active
  states work; clicks register reliably (no false rejects). Screen-space size
  and blink verified via e2e/DOM assertions.

**5.1.3 Real transition presets + easing.**
Implement `resolveTransition(preset, easingId, ctx)`:
- `smooth_orbit`: interpolate camera position on a **spherical arc** around the
  target (slerp of the offset vector + lerp of radius), so it curves instead of
  cutting through the model.
- `dolly_in`: keep camera direction fixed, interpolate **radius only**.
- `fly_in`: position lerp with a mild **overshoot** (back-ease) on arrival.
- `cut`: instant (existing).
- Easing table: `linear`, `smooth` (cubic-out, current default), `ease_out`,
  `back`. `focus.easingId` is now read.

- Acceptance: The three non-cut presets produce **visibly different** camera
  paths (unit test asserts distinct intermediate camera positions at t=0.5 for
  the same start/end); `easingId` changes the timing curve; `cut` unchanged.

**5.1.4 Tab UX cleanup.**
- Placement mode shows a canvas overlay hint + crosshair cursor while active;
  `Esc` cancels. (`hotspotPlacementMode` state already exists.)
- Split the mislabeled `<details>`: a **"Camera transition"** group (preset +
  duration + easing) separate from an **"Anchor"** group (read-only anchor data).
- List items gain: inline rename, duplicate, per-hotspot visibility toggle,
  "fly camera to hotspot", and a visible drag handle.

- Acceptance: Manual + e2e coverage of placement-mode affordance, the regrouped
  form, and each new list action. No regression in existing
  `productEditor.e2e.spec.js` / `productEditorStore.test.js`.

**Shipped with one scope note:** 5.1.4's "per-hotspot visibility toggle"
became the Phase 3 `visibilityRule` UI instead of a separate simple
show/hide flag — a dedicated toggle would have been redundant once
`visibilityRule.mode` shipped. Everything else in Phase 1 is as specified.
Browser-verified at Checkpoint A (blink/hover/occlusion, all four transition
presets visibly distinct, placement never lands inside hollow geometry).

### 5.2 Phase 2 — Customization & expressiveness

- `marker.style` editor UI: shape (dot/numbered/icon/label), color picker,
  size S/M/L, idle animation (pulse/breathe/ring/none), optional always-on
  label. Live preview in canvas.
- Post-placement **drag-to-reposition**: drag the marker across the model
  surface; re-resolves the anchor (reuse `createMeshSurfaceAnchor`). Snap to
  surface; back-face rule from 5.1.1 applies.
- Acceptance: Style changes reflect immediately on the marker and survive
  save/publish; repositioning updates the anchor and persists; unit tests for
  style→CSS-var mapping and anchor re-resolution.

**Shipped with one deliberate deviation:** repositioning is a **move-mode
toggle** (click "Move," then click the new spot on the model) instead of
click-and-drag. The marker is an HTML overlay (`<Html>`), which makes
DOM-drag-vs-3D-raycast fragile and — more importantly — unverifiable without
driving the authenticated editor with real admin credentials. Move-mode is
click-driven, so it is both simpler to implement correctly and directly
browser-verifiable. `marker.style` (color/size/idle-animation) shipped;
shape/icon/always-on-label variants did not — nothing in the four original
customer complaints needed them, and the schema (`marker.style.shape`)
already has room for them later. Both browser-verified at Checkpoint B.

### 5.3 Phase 3 — Rich content

- Panel/callout support `action.media` (image/video via **asset key**, never a
  public URL) and sanitized `action.richBody`.
- Hotspot **layers/groups** (`layerId`): editor manages layers; viewer toggles
  groups on/off.
- Advanced `visibilityRule`: `variant` (show when a color/material is active),
  `tour_step`, `distance` (fade beyond `maxDistance`).
- Acceptance: Media renders in viewer panels; asset keys resolved through the
  existing asset-proxy path (validated relative paths only); rich body is
  sanitized (no script/iframe); layer toggles and each visibility mode covered
  by tests.

**Shipped with three deliberate deviations, all browser-verified at
Checkpoint C:**
- **Image only, not video.** The only spare `AssetKind` (`OTHER`) skips
  extension/content-type/header validation entirely; routing video uploads
  through it would be a real validation regression, not a shortcut. Adding a
  proper `VIDEO` kind is a schema decision left for a future task —
  `action.media.type: "video"` still round-trips losslessly if it ever shows
  up.
- **Rich body is safe by construction, not "sanitized."** `richBody.js` never
  parses the input as HTML at all — it recognizes a closed set of
  inline-marker regexes and treats everything else (including a literal
  `<script>`) as inert text. This is a stronger guarantee than a sanitizer
  (there is no HTML-parsing step to have a bug in), so no allowlist-HTML
  sanitizer exists in this codebase for hotspot content.
- **Layers have no registry.** A layer exists exactly as long as some
  hotspot references its id — there is no `HotspotLayer` table or config
  array to keep in sync, matching the "no schema change" decision in §3.1.
  "Editor manages layers" is a free-text field with autocomplete, not
  create/rename/delete CRUD on a separate entity.

### 5.4 Phase 4 — Guided experience

- Sequential guided tour across hotspots (next/prev, keyboard arrows), building
  on `play_tour_step`.
- Distance/occlusion fade for markers (opacity by camera distance + occlude).
- Per-hotspot click analytics event (counts only; no PII), surfaced in admin.
- Acceptance: Tour advances/reverses through the ordered set with correct camera
  transitions; fade respects `maxDistance`; analytics event fires once per
  click and is aggregated; tests for sequencing and event emission.

**Shipped as specified**, with one implementation note: sequential
next/prev/start/stop and correct camera transitions already existed in the
codebase before this task (built on `play_tour_step` and the Phase 1
transition engine) — keyboard arrows were the actual gap and are what this
task added. Occlusion shipped in Phase 1 (drei `<Html occlude>`); this phase
added the distance-based opacity fade on top of it. Click analytics is a
count-only aggregate table (`HotspotClickCount`) with no IP, user agent, or
per-click timestamp — the endpoint always returns 204 (even for an unknown or
unpublished product) so it can never be used to probe which products exist.
All three sub-features browser-verified end-to-end at Checkpoint D, including
a real bug found and fixed in the process: the public API response
validator's hotspot field whitelist had silently dropped `layerId` and
`visibilityRule` since Phase 3, so both features were inert for real visitors
despite passing every editor and unit test (see `docs/03_CURRENT_STATE.md`
§ Current Risks).

---

## 6. Project Structure

Files expected to change or be added (indicative, not exhaustive):

```
backend/
  prisma/schema.prisma                         # Hotspot rich storage (Phase 0)
  prisma/migrations/…_hotspot_schema_v2/       # Phase 0
  src/lib/productDraftService.js               # extend validators
  src/lib/productLifecycle.js                  # publish carries rich fields
  test/productEditor.integration.test.js       # round-trip fidelity

frontend/src/
  canvas/HotspotPin.jsx           # NEW — drei <Html> pulse pin (shared)
  canvas/hotspotSchema.js         # NEW — normalizeHotspot (v2)
  canvas/hotspotTransitions.js    # NEW — resolveTransition + easing table
  canvas/HotspotPin3D.jsx         # REMOVED (replaced)
  canvas/hotspotAnchors.js        # reuse; back-face-aware helpers
  admin/editor/EditorScene.jsx    # front-facing hit selection on placement
  admin/editor/HotspotMarker.jsx  # use HotspotPin
  admin/editor/HotspotPanel.jsx   # UX cleanup, list actions
  admin/editor/HotspotForm.jsx    # regrouped transition/anchor, style editor
  viewer/ViewerHotspots.jsx       # use HotspotPin
  viewer/ViewerCameraControllers.jsx  # resolveTransition integration
  viewer/viewerConfig.js          # normalize v2 focus/transition
  api/responseValidation.js       # accept style/media/richBody
  index.css                       # reuse .pe-hotspot-pin; add shape/anim variants
  i18n/locales/{en,vi}/editor.json  # new labels
```

---

## 7. Code Style

- Match surrounding code: React 19 function components, Zustand selectors one
  value per `useProductEditorStore((s) => …)`, R3F idioms, ESM.
- No new dependencies unless justified; `@react-three/drei` `<Html>` is already
  a dependency (used in `ShowroomV2Scene.jsx`).
- Keep pure geometry/schema helpers framework-free and unit-testable
  (`hotspotSchema.js`, `hotspotTransitions.js`, hit-selection helper).
- i18n: all user-facing strings via `react-i18next`, both `en` and `vi`.
- Asset references are **safe relative keys**, never public URLs (project rule).
- Follow `skills/frontend-review.md`, `skills/r3f-review.md`,
  `skills/backend-review.md`, `skills/security-review.md`.

---

## 8. Testing Strategy

- **TDD** for pure logic: `normalizeHotspot`, `resolveTransition`/easing,
  front-facing hit selection, style→CSS-var mapping. Write failing tests first.
- **Store tests** (`productEditorStore.test.js`): add/update/reorder/duplicate,
  placement-mode transitions, schema-v2 defaults.
- **Backend**: draft validation of new fields (accept + default), publish
  round-trip fidelity (`productEditor.integration.test.js`).
- **E2E** (`productEditor.e2e.spec.js`): placement on a hollow model, marker
  interaction (hover/click/occlusion), transition-preset selection, new list
  actions.
- **Browser verification** (chrome-devtools MCP / `/verify`): drive the real
  editor to confirm placement accuracy, blink animation, hover-grow, and each
  transition preset visibly differs — behavior the unit tests cannot observe.
- **Performance**: measure marker overhead with the max realistic count (~12
  hotspots) — see §9.

Definition of done per phase: new tests green, existing suites green,
`npm run release:verify` green, and a browser-verified demo of the phase's
user-visible behavior.

---

## 9. Performance Budget

- Marker DOM: HTML overlay is acceptable given typical 1–3 (max ~12) hotspots.
  Guardrail: at 12 hotspots, editor canvas maintains ≥ the current FPS readout
  (the "60 FPS" HUD must not regress by more than a few FPS).
- Removing the per-click/hover full-scene `isOccluded` raycast is a net
  **reduction** in interaction cost; drei `<Html occlude>` uses a lightweight
  occlusion test.
- No per-frame allocations in `resolveTransition`/`useFrame` (reuse `Vector3`
  scratch refs, as the current controller does).
- Bundle: `npm run check:bundle` must stay within budget; `<Html>` is already
  bundled. Rich-content media (Phase 3) lazy-loads via asset proxy.

---

## 10. Boundaries

**Always**
- Keep legacy hotspots working via `normalizeHotspot`; default all new fields.
- Keep `Product.modelUrl` / `Environment.hdrUrl` columns (project rule).
- Use asset keys (safe relative paths), not public URLs, for hotspot media.
- Update `docs/` when architecture/behavior changes; keep this SPEC in sync.
- Run `npm run release:verify` before declaring any phase done.
- Both `en` and `vi` i18n strings for every new label.

**Ask first**
- Hard-resetting/deleting existing hotspot data for any product (authorization
  exists, but surface the specific product + what will be lost before doing it).
- Any new runtime dependency.
- Changing the public viewer's published-config contract in a way that affects
  already-published products.
- Removing the `.pe-hotspot-pin` orphan CSS vs. adopting it (spec adopts it;
  confirm before deleting anything referenced elsewhere).

**Never**
- Commit secrets; use placeholders / Windows env vars.
- Reintroduce the `x-admin-api-key` path outside tests.
- Reintroduce duplicate historical docs or generic agent prompts.
- Ship a phase with a red release gate or broken existing tests.
- Change unrelated application code for this feature.

---

## 11. Decisions (resolved)

1. **Publish storage — RESOLVED: no schema change.** Rich hotspot data
   round-trips through `publishedConfig.configSnapshot` (verified, §3.1). No new
   columns, no data migration; add a round-trip test only (task 0.4).
2. **Rich-body markup — RESOLVED: no raw HTML.** Phase 1–2 use plain text +
   line breaks. Phase 3 adds a **minimal Markdown subset** (bold/italic/link/
   line-break/list) rendered through a small allowlist sanitizer
   (`strong/em/a/br/p/ul/li`); links restricted to `http/https` via the existing
   `isSafeUrl`. No `dangerouslySetInnerHTML` on unsanitized content; prefer a
   tiny allowlist over a heavy dependency.
3. **Idle-animation set — RESOLVED: keep it small.** `pulse` (default) and
   `none`, with `ring` as an optional third. Drop `breathe` (visually redundant
   with `pulse`). Enum stays extensible. Rationale: the "too few animations"
   complaint was about camera transitions (fixed in 5.1.3), not marker idle
   styles; 2–3 *distinct* styles beat 4 near-identical ones.

---

## 12. Rollout

Ship Phase 0 → 1 first (fixes all four customer complaints), verify in the pilot
deployment, then 2 → 3 → 4 incrementally. Each phase is behind normal
publish/preview flows; no feature flag required given the small hotspot counts,
but Phase 3/4 viewer changes should be preview-verified before publish.
