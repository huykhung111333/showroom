# SPEC: Guided Waypoints Navigation Mode

**Version:** 1.0
**Date:** 2026-06-29
**Status:** Draft — awaiting approval before `/plan`

---

## Objective

Add a second navigation mode to Showroom V2, **Guided Waypoints**, as an alternative to
the existing free-roam (WASD + pointer-lock) movement. Admin defines a directed graph of
floor positions ("waypoints") in the editor; when a showroom is published in this mode,
visitors navigate only by clicking lit markers that glide the camera to the next waypoint,
turning to face it along the way. This replaces ad-hoc free exploration with a curated,
professional "virtual tour" feel for showrooms where the admin wants to control the path.

**Core constraint:** A showroom cannot be published in `guided_waypoints` mode unless it
has at least one waypoint and exactly one of them is marked as the entry point. This is
enforced server-side in `validateShowroomDraftForPublish` (same function and pattern that
already gates placements/spawn point) and reflected in the existing publish checklist UI.

**Target user:** The admin operator using the existing full-screen Showroom V2 editor at
`/admin/showrooms/:id/edit`. Mode is **optional and per-showroom** — existing published
showrooms are unaffected and default to `free_roam`. The two modes are mutually exclusive;
admin locks one at publish time. (Hybrid free-roam-with-suggested-points is explicitly out
of scope — see Not Doing.)

**MVP success criterion:** a visitor on a `guided_waypoints` showroom can click a lit point
and watch the camera glide smoothly to it, ending facing the direction the admin configured
for that waypoint.

---

## Background: Existing Code That Must Be Reused

| Asset | Location | Used by |
|---|---|---|
| `roomConfig` draft patch (untyped passthrough) | `backend/src/routes/adminShowroomRoutes.js:30-33` (`patchDraftSchema`, `config: z.record(z.unknown())`) | Storing `roomConfig.navigation` with zero schema/migration changes |
| `validateShowroomDraftForPublish` | `backend/src/lib/showroomService.js:98` | New waypoint publish-validation rules (mirrors existing `spawnPoint`/`placements` checks in the same function) |
| `publishShowroomDraft` / `extractShowroomLiveFields` | `backend/src/lib/showroomService.js:214-266, ~413` | Confirms `roomConfig` (and our new `navigation` key) already copies draft → live `Showroom.roomConfig` column and into `ShowroomPublishedConfig.configSnapshot` with no extra wiring |
| `defaultRoomConfig()` | `backend/src/lib/showroomService.js:444` | Add `navigation` defaults alongside existing `spawnPoint`/`walkSpeed` defaults |
| `MANY_PLACEMENTS_WARNING` pattern | `backend/src/lib/showroomService.js:9,155` | Template for a `MANY_WAYPOINTS_WARNING` threshold/message |
| `getMovementBounds`, `clampSpawnToMovementBounds` | `frontend/src/showroom-v2/roomGeometry.js` | Validating/clamping waypoint positions to the walkable area (same bounds used for spawn point and free-roam clamping) |
| `INTRO_EASINGS` (`smooth`, `ease_in_out`, `cinematic`, `snappy`) | `frontend/src/canvas/introPresets.js:3-22` | Reused as the easing choices for waypoint camera transitions — no new easing math |
| `IntroAnimController` | `frontend/src/canvas/IntroAnimController.jsx` | Reference implementation for a `useFrame`-driven camera lerp with delay/duration — the waypoint glide controller follows the same shape |
| `FpsMovement` / `PointerLockControls` | `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` | The existing free-roam controller this feature runs *instead of* (mode-branched, not combined) |
| `SpawnPointGizmo` | `frontend/src/admin/ShowroomEditorPage.jsx:874-921` | Visual/interaction pattern for click-to-place-on-floor, reused for placing waypoints |
| `ScenePanel` / Placements list (search, filter, list rows, delete-with-warning) | `frontend/src/admin/ShowroomEditorPage.jsx:1131-1420` | UI pattern for the new Waypoints tab list (minus search/filter — not needed per decision below) |
| `normalizeEditorDisplay` / `EDITOR_VIEW_MODES` | `frontend/src/showroom-v2/scenePerformance.js` | Pattern reference for normalizing a small enum-like mode setting with a safe fallback |

**Explicitly NOT reused:** Hotspot/Tour system (`Hotspot`, `TourStep` Prisma models, `CameraFocusController`). Those are V1 product-viewer features scoped to a single product's local camera views; Guided Waypoints is a room-level navigation layer independent of any one placement/product. No code sharing between the two beyond the easing constants.

---

## Data Model

**No Prisma migration.** Unlike `ShowroomPlacement` (which needs FK relations to `Asset`/
`Product` and is queried independently by the public API), waypoints only ever reference
*each other*, and counts are expected to stay small (per decision, no search/filter needed
in the admin list). This matches the existing precedent of `roomConfig.spawnPoint` —
small, self-contained, JSON. Storing waypoints as a relational table was the original
idea-refine recommendation, but is unnecessary once the draft→publish flow above is
confirmed: `roomConfig` already free-flows through draft autosave, publish snapshotting,
and live-field copying with no schema involved.

New shape inside `roomConfig.navigation` (all fields optional with the defaults below;
absent `navigation` ⇒ `mode: "free_roam"`, unchanged current behavior):

```js
roomConfig.navigation = {
  mode: "free_roam" | "guided_waypoints",      // default "free_roam"

  waypoints: [
    {
      id: string,            // crypto.randomUUID(), assigned client-side like placement localId
      position: [x, y, z],
      facingYaw: number,     // degrees, facing when a visitor arrives here
      label: string,
      isEntry: boolean,      // exactly one waypoint must be true when mode is guided_waypoints
      connectsTo: string[],  // ids of other waypoints in this array (outgoing edges)
    },
  ],

  // Transition behavior (showroom-wide, not per-edge — keeps authoring to a few sliders)
  transitionSpeed: number,        // m/s, default 2.5
  minTransitionMs: number,        // default 600
  maxTransitionMs: number,        // default 4000
  easingId: "smooth" | "ease_in_out" | "cinematic" | "snappy",  // default "cinematic"
  headSwayIntensityDeg: number,   // default 8, range 0-30, 0 disables the look-around sway
  headSwayFrequency: number,      // default 1 (oscillation cycles over one transition)

  // Marker / viewer display options (Phase 4)
  markerDistanceFadeEnabled: boolean,    // default false
  markerDistanceFadeRadius: number,      // meters, default 15
  markerLabelsEnabled: boolean,          // default true
  markerOcclusionBehavior: "always_visible" | "hide_when_occluded",  // default "always_visible"
  introMode: "play_intro" | "start_at_entry",  // default "start_at_entry"
}
```

Edges are directed (`connectsTo` = outgoing). The admin UI authors connections in pairs by
default (selecting "connect A ↔ B" writes both `A.connectsTo += B` and `B.connectsTo += A`)
with an explicit "one-way" toggle to skip the reciprocal write.

`transitionSpeed`/duration are showroom-wide, not per-edge: `durationMs = clamp(distance /
transitionSpeed * 1000, minTransitionMs, maxTransitionMs)`. One slider per showroom, not one
per edge — keeps authoring effort flat regardless of graph size.

---

## Phases

### Phase 1 — Data defaults, Inspector mode switch, publish validation

**Scope**

- `roomConfig.navigation` defaults wired into `defaultRoomConfig()`.
- Showroom Inspector: a mode switch ("Free roam" / "Guided waypoints") in the same
  group as Visitor start.
- Publish blocked with a clear checklist message when `mode: "guided_waypoints"` and
  requirements aren't met. No viewport UI yet — this phase is data + gating only.

**Backend tasks**

1. `defaultRoomConfig()` in `showroomService.js` — add `navigation: { mode: "free_roam",
   waypoints: [], transitionSpeed: 2.5, minTransitionMs: 600, maxTransitionMs: 4000,
   easingId: "cinematic", headSwayIntensityDeg: 8, headSwayFrequency: 1,
   markerDistanceFadeEnabled: false, markerDistanceFadeRadius: 15,
   markerLabelsEnabled: true, markerOcclusionBehavior: "always_visible",
   introMode: "start_at_entry" }`.
2. Extend `validateShowroomDraftForPublish` (same function, new block guarded by
   `roomConfig.navigation?.mode === "guided_waypoints"`):
   - `waypoints.length === 0` → error `MISSING_WAYPOINTS`.
   - `waypoints.filter(w => w.isEntry).length !== 1` → error `INVALID_ENTRY_WAYPOINT`
     (covers both zero and more-than-one cases; message states which).
   - Each waypoint's `position` fails the existing movement-bounds check (reuse/port the
     same bounds logic used for `spawnPoint`) → error `INVALID_WAYPOINT_POSITION`,
     field `roomConfig.navigation.waypoints[i].position`.
   - Any `connectsTo` id not present among `waypoints` → error `INVALID_WAYPOINT_EDGE`
     (defensive; should not occur if the editor manages edges correctly).
   - BFS/DFS from the entry waypoint over `connectsTo`; any unvisited waypoint → warning
     `UNREACHABLE_WAYPOINT` (not blocking — admin may be mid-authoring or want isolated
     waypoints deliberately).
   - `waypoints.length > 20` → warning `MANY_WAYPOINTS` (mirrors `MANY_PLACEMENTS_WARNING`
     threshold and message style).
3. No route/schema changes — `patchDraftSchema`'s `z.record(z.unknown())` already accepts
   the new key.

**Frontend tasks**

1. `roomConfig.navigation.mode` read/write in `ShowroomEditorPage.jsx` Inspector,
   "Visitor start" section — segmented control or select, default `free_roam`.
2. Checklist panel already renders `errors`/`warnings` generically — confirm new issue
   codes render with readable messages (likely already true; verify, no new component
   needed).

**Validation / tests**

- Backend integration: publishing with `mode: "guided_waypoints"` and 0 waypoints → 400
  with `MISSING_WAYPOINTS`.
- Backend integration: 2 waypoints, 0 marked `isEntry` → `INVALID_ENTRY_WAYPOINT`.
- Backend integration: waypoint position outside bounds → `INVALID_WAYPOINT_POSITION`.
- Backend integration: waypoint with no path from entry → publish succeeds with
  `UNREACHABLE_WAYPOINT` warning (not blocking).
- Backend integration: existing `free_roam` showrooms with no `navigation` key publish
  unaffected (regression guard).

**Acceptance criteria**

- [ ] Mode switch in Inspector persists to draft via existing autosave.
- [ ] Publishing `guided_waypoints` with no waypoints is blocked with a specific error.
- [ ] Publishing `guided_waypoints` with a valid graph (≥1 waypoint, 1 entry, in bounds)
      succeeds.
- [ ] Existing `free_roam` showrooms are unaffected (no migration, no behavior change).

---

### Phase 2 — Admin "Waypoints" tab

**Scope**

A new tab, "Waypoints", alongside Scene/Assets in the left panel. Active authoring only
makes sense in `guided_waypoints` mode; show a hint and disable authoring when the
showroom is in `free_roam` (don't hide the tab outright — admin should be able to author
ahead of switching modes).

**Frontend tasks**

1. New tab "Waypoints" in `ScenePanel`'s tab bar (`ShowroomEditorPage.jsx`), alongside
   existing Scene/Assets tabs.
2. Click-floor-to-place, reusing the `SpawnPointGizmo` interaction pattern: click in the
   3D viewport places a new waypoint at that point; numeric fields (position x/y/z,
   facing yaw, label) for fine-tuning afterward.
3. List of waypoints (no search/filter — counts expected to stay small per decision):
   each row shows label, outgoing-connection count (surfaces isolated waypoints before
   publish), and an "Entry" star toggle. Setting a new entry point unsets the previous
   one (exactly one `isEntry: true` at all times — mirrors how `Environment.isDefault`
   is a single-flag-among-many pattern elsewhere in this codebase).
4. Connection editor: select a waypoint, then multi-select target waypoints to connect;
   bidirectional by default, one-way toggle per connection.
5. Delete waypoint: if any other waypoint's `connectsTo` references it, show a
   confirmation warning naming which waypoints would lose that edge before deleting (and
   prune those `connectsTo` entries on confirm).
6. "Preview from waypoint" button per row (same `previewToken` URL pattern as the
   existing "Preview from spawn" button, with `?fromWaypoint=<id>` or equivalent param
   for the viewer to consume in Phase 3).

**Validation / tests**

- Frontend unit: placing a waypoint generates a unique id and appends to
  `roomConfig.navigation.waypoints`.
- Frontend unit: connecting A↔B writes both directions; one-way connect writes only one.
- Frontend unit: deleting a waypoint referenced elsewhere prompts the warning and, on
  confirm, removes it from other waypoints' `connectsTo`.
- Frontend unit: setting a new entry unsets the previous one (invariant: exactly one).

**Acceptance criteria**

- [ ] Admin can place, label, and fine-tune a waypoint entirely from the Waypoints tab.
- [ ] Admin can connect/disconnect waypoints and see live connection counts per row.
- [ ] Exactly one waypoint can be marked Entry at any time.
- [ ] Deleting a referenced waypoint warns before removing it.
- [ ] "Preview from waypoint" opens the public preview starting at that waypoint.

---

### Phase 3 — Runtime viewer: click-to-glide navigation

**Scope**

The actual visitor-facing mechanic. New controller, mode-branched against the existing
free-roam controller (not merged into it).

**Frontend tasks**

1. New `WaypointNavigation` component in `frontend/src/showroom-v2/viewer/` (parallel
   file to where `FpsMovement` lives), mounted instead of `FpsMovement`/
   `PointerLockControls` when `roomConfig.navigation?.mode === "guided_waypoints"`.
2. On load: camera starts at the entry waypoint's `position`/`facingYaw`. If
   `introMode === "play_intro"`, the existing intro animation plays first and ends at
   the entry waypoint instead of at `spawnPoint` (spawn point is unused in this mode,
   per decision).
3. Render a lit marker for every waypoint reachable from the current waypoint (i.e. in
   `currentWaypoint.connectsTo`) — not the full graph, only the next hop. Markers use a
   billboard-style 3D pin (new lightweight component; `HotspotPin3D` is V1-viewer-coupled
   and not reused directly, but its billboard/raycast-click approach is the reference).
4. Click marker → lock all camera input; tween position via `useFrame` lerp over
   `clamp(distance / transitionSpeed * 1000, minTransitionMs, maxTransitionMs)` ms,
   using the selected `easingId` from `INTRO_EASINGS`; facing yaw interpolates from the
   current waypoint's facing to the destination's facing over the same duration, with an
   optional sine-wave sway (`headSwayIntensityDeg`/`headSwayFrequency`) layered on top —
   exact sway curve to be tuned visually during implementation (flagged in Open
   Questions/Assumptions below; this is the most novel, least-proven part of the spec).
   No user input (mouse-look, click) is accepted while a transition is in flight; clicks
   on other markers during transit are ignored, matching the decided behavior (no
   mid-transit interruption).
5. On arrival: facing snaps exactly to the destination waypoint's declared `facingYaw`
   (removing any sway residual), input unlocks, markers for the new waypoint's
   `connectsTo` render.
6. Movement bounds/collision stay active conceptually (waypoints are pre-validated
   in-bounds at publish time; no live re-clamping needed during the tween itself since
   it's a scripted path between two already-validated points, not free movement).
7. Clicking a placement (product) while stationary at a waypoint still opens its modal
   exactly as in free-roam — Guided Waypoints only replaces *locomotion*, not placement
   interaction.
8. No pointer-lock in this mode — plain click handling (per decision; this also sidesteps
   the free-roam mode's existing mobile/pointer-lock limitations, though mobile support
   for this mode is explicitly out of scope for v1 — see Not Doing).
9. **Free-look while stationary** (added after the original build pass, per explicit
   correction): the visitor can drag-to-look (yaw + full pitch, clamped to ±85°) at any
   waypoint, not just the entry one. `facingYaw` is *only* ever the value the admin set
   on that waypoint — used as (a) the initial entry-mode facing and (b) the arrival
   facing after a transition. It is never auto-computed from waypoint geometry; an
   earlier implementation pass that auto-faced the first connected waypoint on entry was
   explicitly rejected and reverted. Free-look is disabled during transitions (same
   input-lock as point 4) and resumes from the arrival `facingYaw` once a transition
   completes.

**Validation / tests**

- Frontend unit: duration-clamp math (`clamp(distance/speed*1000, min, max)`) for a range
  of distances.
- Frontend unit: facing interpolation reaches exactly the destination's `facingYaw` at
  t=1 regardless of sway parameters.
- Frontend unit: only `connectsTo` neighbors of the current waypoint render as clickable
  markers (not the full graph).
- Frontend unit: yaw/pitch-to-direction math for free-look matches the existing
  yaw-only convention at pitch=0; pitch clamps to ±85°.
- E2E/manual: full click-to-glide loop in the public preview — load at entry, click a
  marker, observe smooth camera glide, arrive facing the configured direction, click a
  placement to open its modal.

**Acceptance criteria**

- [x] Visitor starts at the entry waypoint. **`introMode` is NOT wired** — the
      `play_intro` branch described above was not implemented during the build; the
      field exists in the data model and defaults to `start_at_entry` (the only path
      that actually works), but selecting `play_intro` currently has no effect. The
      Display section in `WaypointsPanel` deliberately omits a toggle for it rather
      than ship a dead control. Revisit if this is wanted.
- [x] Only directly-connected waypoints show as clickable markers.
- [x] Clicking a marker glides the camera smoothly and ends facing the configured yaw.
- [x] Input is locked during transit; clicks on other markers mid-transit are ignored.
- [x] Clicking a placement at a waypoint opens its product modal as in free-roam.
- [x] Visitor can drag-to-look freely (yaw + pitch) while stationary at any waypoint,
      not just the entry one. Added after initial human review surfaced that the first
      build had no way to rotate the view at all while stationary — see Open Questions.
- Confirmed via human manual review (no browser-automation tool was available to the
  building agent) — see `tasks/plan.md` Phase 3 checkpoint.

---

### Phase 4 — Marker display options, decision record, QA

**Scope**

The remaining viewer-polish toggles already decided in the data model, plus the
project's decision-log convention and final test/QA pass.

**Frontend tasks**

1. `markerDistanceFadeEnabled`/`markerDistanceFadeRadius` — fade/hide markers beyond
   the configured radius.
2. `markerLabelsEnabled` — show/hide the small label near a marker on hover/proximity.
3. `markerOcclusionBehavior` — `always_visible` (current Phase 3 default, renders
   through geometry) vs `hide_when_occluded` (raycast/depth check against scene
   geometry before rendering the marker).
4. Expose these four toggles in the Waypoints tab as a small "Display" section (showroom-
   wide, not per-waypoint).
5. Write `docs/05_DECISIONS.md` entry recording: mode is exclusive (no hybrid), no
   migration (JSON-only), facing-interpolation instead of per-edge authored keyframes,
   and why (see Background + Not Doing).

**Validation / tests**

- Frontend unit: distance-fade opacity calculation at boundary values (just inside/
  outside radius).
- Frontend unit: occlusion check returns expected visible/hidden state for a trivial
  blocked/unblocked raycast mock.
- Full `npm run release:verify` pass.

**Acceptance criteria**

- [ ] All four display toggles work independently and combine correctly.
- [ ] Decision recorded in `docs/05_DECISIONS.md`.
- [ ] `npm run release:verify` passes.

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
```

No `prisma migrate` step — this feature introduces no schema migration (see Data Model).

---

## Project Structure

New files introduced by this spec:

```text
backend/src/lib/
  showroomService.js          (modified — defaultRoomConfig, validateShowroomDraftForPublish)

frontend/src/admin/
  ShowroomEditorPage.jsx       (modified — Inspector mode switch, Waypoints tab entry point)
  showroom-editor/
    WaypointsPanel.jsx         (Phase 2 — list, connection editor, display-options section)
    WaypointGizmo.jsx          (Phase 2 — click-to-place + drag, mirrors SpawnPointGizmo)

frontend/src/showroom-v2/viewer/
  WaypointNavigation.jsx       (Phase 3 — controller: marker rendering, click, camera tween)
  WaypointMarker.jsx           (Phase 3 — billboard pin, click target)
```

`ShowroomEditorPage.jsx` is already a large, monolithic file (Inspector, ScenePanel, and
their sub-components all defined inline). Rather than growing it further, Waypoints-tab
components go in a new `frontend/src/admin/showroom-editor/` directory — mirroring the
`frontend/src/admin/editor/` pattern already used for the (separate, unrelated) Product
Visual Editor. This is a deliberate deviation from "keep it inline" for this one feature,
not a repo-wide refactor of the existing file.

---

## Code Style

- Backend: Node.js ESM, same as existing routes/lib files. New validation issues use the
  existing `issue(code, field, message)` helper already used throughout
  `validateShowroomDraftForPublish` — same shape, same array-push pattern.
- Frontend: React 19 function components/hooks, Zustand store
  (`useShowroomEditorStore.js`) for state — no new store; waypoints live under
  `config.roomConfig.navigation` in the existing store shape.
- No TypeScript. No new npm dependencies — camera tweening uses the existing `useFrame` +
  `Vector3.lerpVectors` approach already established in `IntroAnimController.jsx`, not a
  new animation library.
- CSS: follow existing `v2-*` class naming convention used throughout
  `ShowroomEditorPage.jsx`/`index.css` (e.g. `v2-tree-row`, `v2-panel-search-row`) for the
  new Waypoints tab UI.

---

## Testing Strategy

| Layer | Tool | Scope |
|---|---|---|
| Backend integration | `node:test` | `validateShowroomDraftForPublish` new waypoint rules, publish/draft round-trip with `navigation` key |
| Frontend unit | existing `node:test`-based runner | Connection-graph helpers (BFS reachability, entry invariant), duration-clamp math, facing-interpolation math, Waypoints tab CRUD actions |
| Manual/E2E | Playwright (existing `test:e2e:ci`) or manual preview check | Full click-to-glide loop in public preview (Phase 3 acceptance) |

No new test infrastructure — reuses the same backend integration test harness
(`backend/test/`) and frontend unit runner already configured.

---

## Boundaries

### Always do

- Extend `validateShowroomDraftForPublish` in place — do not create a parallel
  validation path for waypoints.
- Keep `roomConfig.navigation` additive and optional; absence must mean unchanged
  `free_roam` behavior (no migration, no backfill needed for existing showrooms).
- Reuse `INTRO_EASINGS` for transition easing; do not introduce a second easing library.
- Keep free-roam (`FpsMovement`) and Guided Waypoints (`WaypointNavigation`) as separate,
  mode-branched components — do not merge their logic.
- Run `npm run release:verify` after each phase before committing.

### Ask first about

- Any change to `patchDraftSchema`/`createShowroomSchema` (currently untyped passthrough
  for `config`; tightening it would be a deliberate, separate decision).
- Adding a new npm dependency for camera animation (default assumption is none needed).
- Reusing/touching `Hotspot`/`TourStep` models or `CameraFocusController` — this spec
  assumes zero shared code with the V1 hotspot/tour system; if implementation reveals a
  reason to share code, confirm first.
- Any change to the existing free-roam `FpsMovement` controller's behavior or props.

### Never do

- Add a Prisma migration for this feature without first re-confirming the JSON-only
  design is insufficient (see Data Model rationale).
- Make Guided Waypoints mode the default for new or existing showrooms — it must stay
  opt-in (`free_roam` is and remains the default).
- Re-introduce `spawnPoint` as the entry point for `guided_waypoints` mode — the decision
  is a dedicated `isEntry` waypoint, independent of spawn point.
- Build the "hybrid" free-roam-with-suggested-points mode as part of this spec.

---

## Not Doing (and why)

- **Hybrid mode (free-roam + suggested waypoints).** Deferred indefinitely past v1 —
  would double the design/test surface before the core mechanic has shipped or been
  validated with real usage.
- **Per-edge authored look-around keyframes.** MVP uses automatic facing interpolation
  (start-yaw → end-yaw + sway) instead, reusing data already required (`facingYaw` per
  waypoint) rather than asking the admin to hand-author a keyframe per edge.
- **Per-edge transition duration/speed.** One showroom-wide speed setting instead —
  keeps authoring effort flat regardless of graph size.
- **Waypoint thumbnail previews in the admin list.** Rendering a real preview image from
  a waypoint's camera angle needs render-to-texture infrastructure this codebase doesn't
  have (asset preview images are pre-rendered offline, not runtime scene renders) —
  disproportionate cost for the stated benefit.
- **Search/filter in the Waypoints tab.** Expected waypoint counts are small per
  decision; the connection-count-per-row already surfaces problems without it.
- **Mobile/touch-specific handling for this mode.** Out of scope for v1.
- **Auto-inferred connections (line-of-sight/distance).** All edges are admin-authored;
  no path-inference logic, consistent with how every other admin-facing feature in this
  codebase (hotspots, tour steps, spawn point) is manually placed, not inferred.
- **Relational `ShowroomWaypoint`/`ShowroomWaypointEdge` Prisma tables.** This was the
  original idea-refine-stage recommendation; superseded once the draft→publish flow was
  confirmed (see Data Model) — JSON inside `roomConfig` is simpler and sufficient at the
  expected scale.

---

## Open Questions / Assumptions to Validate

1. **Facing-sway formula.** The spec commits to "interpolate facing yaw start→end, plus
   an optional sine sway" but not an exact curve. **Recommendation:** implement the
   simplest version first (linear or eased yaw interpolation, sway as
   `sin(headSwayFrequency * π * t) * headSwayIntensityDeg * windowFn(t)` where
   `windowFn` tapers the sway to zero at both ends so the snap-to-final-yaw is seamless)
   and tune by feel during Phase 3 implementation rather than over-specifying now.
2. **Exact UI copy** for the mode switch ("Free roam" / "Guided waypoints") — confirmed
   in the prior ideation round; flagging here only as the final naming checkpoint before
   Phase 1 ships.
3. **`docs/05_DECISIONS.md` timing** — write the decision entry in Phase 4 (after the
   design has proven out in implementation) rather than Phase 1, since a couple of
   Phase 3 specifics (sway formula) may still shift slightly during build.
4. **Resolved during human review:** the original Phase 3 build left camera orientation
   entirely system-controlled, with no way to look around while stationary. Confirmed
   wrong — free-look (drag-to-rotate, yaw + pitch) is now available at every waypoint,
   disabled only during transitions. A related implementation pass that auto-computed
   the entry-waypoint facing toward the first connected waypoint (to work around markers
   being out of view) was explicitly rejected: `facingYaw` must always be exactly what
   the admin set, never derived from geometry.

---

*Approve this spec to proceed to `/plan`.*
