# Guided Waypoints — Todo

Last updated: 2026-06-29

This is a detailed working list. Canonical project status and roadmap live in
`docs/03_CURRENT_STATE.md` and `docs/04_ROADMAP.md`. Full design rationale lives in
`SPEC.md`; phase-level file/status table lives in `tasks/plan.md`.

---

## Phase 1 — Data defaults, Inspector mode switch, publish validation

- [x] **P1-T1** — `defaultRoomConfig()`: add `navigation` block (mode, waypoints: [],
  transitionSpeed, min/maxTransitionMs, easingId, headSway*, marker*, introMode) with
  the documented defaults
  `backend/src/lib/showroomService.js`
  _Commit 486d5e2_

- [x] **P1-T2** — Extend `validateShowroomDraftForPublish` with the 6 new waypoint
  rules (`MISSING_WAYPOINTS`, `INVALID_ENTRY_WAYPOINT`, `INVALID_WAYPOINT_POSITION`,
  `INVALID_WAYPOINT_EDGE`, `UNREACHABLE_WAYPOINT` warning, `MANY_WAYPOINTS` warning).
  Bounds-check ported from `roomGeometry.js` `getMovementBounds` (duplicated, not
  cross-imported — backend/frontend are separate packages).
  `backend/src/lib/showroomService.js`
  _Depends on P1-T1 — Commit df96676_

- [x] **P1-T3** — Backend integration tests for all 6 new validation codes, plus a
  regression test confirming existing `free_roam` showrooms with no `navigation` key
  still publish unaffected
  `backend/test/showroomWaypoints.integration.test.js`
  _Depends on P1-T2 — Commit df96676 (folded into P1-T2's commit, same test file)_

- [x] **P1-T4** — Inspector mode switch ("Free roam" / "Guided waypoints") in the
  Visitor start section, writes `roomConfig.navigation.mode` via existing autosave.
  Added `frontend/src/showroom-v2/waypointNavigation.js` (defaults +
  normalizeNavigationConfig + setNavigationMode) for testability.
  `frontend/src/admin/ShowroomEditorPage.jsx`, `frontend/src/showroom-v2/waypointNavigation.js`
  _Depends on P1-T1 — Commit 7b41ab9_

---

## Phase 2 — Admin "Waypoints" tab

- [x] **P2-T1** — Click-floor-to-place via an invisible catcher plane (R3F pointer
  events carry world-space `.point`, no manual raycasting needed) + `EditorWaypointMarker`
  for in-viewport rendering. (Spec assumed a draggable `WaypointGizmo`/`SpawnPointGizmo`
  clone; actual spawn point is repositioned via `TransformControls` drag, not click —
  numeric fields cover fine-tuning instead, matching "click sàn và có thể tinh chỉnh".)
  `frontend/src/admin/ShowroomEditorPage.jsx`
  _Depends on P1-T1 — Commit 64d3a8b_

- [x] **P2-T2** — `WaypointsPanel`: list view — label, outgoing-connection count,
  Entry star toggle (exactly one true at a time)
  `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`
  _Depends on P2-T1 — Commit 64d3a8b_

- [x] **P2-T3** — Connection editor: checkbox-per-waypoint connect, bidirectional by
  default, one-way/two-way toggle per connection
  `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`
  _Depends on P2-T2 — Commit 64d3a8b_

- [x] **P2-T4** — Delete waypoint: `ConfirmDialog` names referencing waypoints, prunes
  those edges on confirm
  `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`
  _Depends on P2-T3 — Commit 64d3a8b_

- [x] **P2-T5** — "Preview from waypoint" button. Turned out simpler than spec assumed:
  mirrors "Preview from spawn" (jumps the editor's own orbit camera to that vantage
  point) rather than a public preview-token URL — that's what the existing spawn
  button actually does.
  `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` · `frontend/src/admin/ShowroomEditorPage.jsx`
  _Depends on P2-T2 — Commit 64d3a8b_

- [x] **P2-T6** — Wire "Waypoints" tab into `ScenePanel`'s tab bar. Tab is always
  visible (so admins can author ahead of switching modes) with a hint banner when not
  in `guided_waypoints` mode, rather than disabled outright.
  `frontend/src/admin/ShowroomEditorPage.jsx`
  _Depends on P1-T4, P2-T1 — Commit 64d3a8b_

- [x] **P2-T7** — Pure-logic unit tests (create/add/setEntry/connect/disconnect/
  findReferencing/remove/update) plus a regression test for the no-auto-promote-entry
  behavior. UI itself is not unit-tested (no React Testing Library in this repo's
  conventions — consistent with how the rest of ShowroomEditorPage.jsx is tested).
  **Manual click-through in a running browser was NOT performed in this session** (no
  browser-automation tool available) — please verify interactively before relying on
  this tab.
  `frontend/tests/waypointNavigation.test.js`
  _Depends on P2-T1 through P2-T6 — Commits f69bf5e, b7059c0_

---

## Phase 3 — Runtime viewer: click-to-glide navigation

- [x] **P3-T1** — `WaypointNavigation` mode-branch in the V2 viewer (mounted instead
  of `FpsMovement`/`PointerLockControls`); camera starts at the entry waypoint's
  position/facingYaw. `introMode` field exists in the data model but the
  play-intro-then-snap-to-entry wiring itself was not implemented — out of scope
  creep avoided; flagging as a P4 follow-up if wanted, not silently done.
  `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` · `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`
  _Depends on P1-T1 — Commit 6c2477f_

- [x] **P3-T2** — `WaypointMarker`: billboard pin (ring + sphere + point light +
  label), renders only for the current waypoint's `connectsTo` neighbors, plain
  click (no pointer-lock)
  `frontend/src/showroom-v2/viewer/WaypointMarker.jsx`
  _Depends on P3-T1 — Commit 6c2477f_

- [x] **P3-T3** — Camera position tween: `useFrame` lerp,
  `durationMs = clamp(distance/transitionSpeed*1000, min, max)`, easing from
  `INTRO_EASINGS` (via `resolveEasing`)
  `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`
  _Depends on P3-T2 — Commit 6c2477f_

- [x] **P3-T4** — Facing interpolation: start-yaw → end-yaw + optional sine sway
  (tapered to zero at both ends), exact snap to destination `facingYaw` on arrival
  `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`
  _Depends on P3-T3 — Commit 6c2477f_

- [x] **P3-T5** — Input lock during transit: markers unmount entirely while
  transitioning (real state, re-renders correctly — caught and fixed a bug during
  build where this was tracked only via a ref and wouldn't have hidden markers);
  placement click still opens product modal when stationary (free, via
  ShowroomV2Scene's existing onPlacementClick — no pointer-lock dependency)
  `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`
  _Depends on P3-T4 — Commit 6c2477f_

- [x] **P3-T6** — Frontend unit tests: duration-clamp math, easing resolution +
  fallback, angle-wrap-aware yaw delta, facing interpolation exact-snap at t=0/t=1,
  zero-sway-is-pure-easing
  `frontend/tests/waypointNavigation.test.js`
  _Depends on P3-T1 through P3-T5 — Commit bf8fb74_

- [x] **P3-T7** — Manual full-loop check, confirmed satisfactory by human review.
  One bug found and fixed: editor waypoint markers were invisible while the
  showroom was still in `free_roam` mode (mode-gated rendering contradicted the
  "author ahead of switching modes" design).
  Manual / Commit d3dbcd1
  _Depends on P3-T1 through P3-T6, Phase 2 checkpoint_

---

## Phase 4 — Marker display options, decision record, QA

- [x] **P4-T1** — `markerDistanceFadeEnabled`/`markerDistanceFadeRadius`: fade/hide
  markers beyond the configured radius (full opacity inside 70% of radius, linear
  fade to 0 by the radius)
  `frontend/src/showroom-v2/viewer/WaypointMarker.jsx`
  _Depends on P3-T2 — Commit 9be74f7_

- [x] **P4-T2** — `markerLabelsEnabled`: label only renders at full marker opacity
  (simpler than fading a DOM-portaled Html element's CSS opacity in sync)
  `frontend/src/showroom-v2/viewer/WaypointMarker.jsx`
  _Depends on P3-T2 — Commit 9be74f7_

- [x] **P4-T3** — `markerOcclusionBehavior`: `always_visible` (default, no raycast
  cost) vs `hide_when_occluded` (camera→marker raycast against the scene)
  `frontend/src/showroom-v2/viewer/WaypointMarker.jsx`
  _Depends on P3-T2 — Commit 9be74f7_

- [x] **P4-T4** — "Display" section in `WaypointsPanel` exposing labels/fade/occlusion.
  Deliberately excludes `introMode` — that behavior was never wired in the viewer
  (see P3-T1 note), so a dropdown for it would be a dead control.
  `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`
  _Depends on P4-T1, P4-T2, P4-T3 — Commit fce71c6_

- [x] **P4-T5** — Frontend unit tests: `computeMarkerOpacity` boundary values (inner
  band, linear fade, clamp to 0), `shouldHideForOcclusion` decision logic (no-hit,
  blocking hit, self-occlusion epsilon, behavior gate)
  `frontend/tests/waypointNavigation.test.js`
  _Depends on P4-T1, P4-T2, P4-T3 — Commit 15de86c_

- [ ] **P4-T6** — `docs/05_DECISIONS.md` entry: mode exclusivity, no-migration
  rationale, facing-interpolation-over-keyframes rationale
  `docs/05_DECISIONS.md`
  _Depends on Phase 3 checkpoint_

- [ ] **P4-T7** — Full `npm run release:verify` pass. **BLOCKED** by a pre-existing,
  unrelated migration data-loss bug (`20260619200000_remove_showroom_environment_roomtemplate`
  drops the `Environment` table; `20260627130000_restore_environment_catalog`
  recreates it empty, losing data — `verify-migrations.js` correctly fails on this).
  Guided Waypoints adds zero migrations and is not the cause. Independently
  verified unaffected: backend tests 131/131, frontend unit tests 223/223, lint
  clean, build clean, Worker tests 12/12. Needs a decision on the migration issue
  before the full gate (bundle-size check, Playwright E2E) can run.
  — (repo root)
  _Depends on P4-T1 through P4-T6_

---

## Checkpoints (see `tasks/plan.md` for full detail)

- **After Phase 1:** backend tests pass; publish gating verified for both blocked and
  valid minimal graphs; existing `free_roam` showrooms unaffected.
- **After Phase 2:** full authoring loop verified manually (place → connect → entry →
  delete-with-warning → preview).
- **After Phase 3:** full click-to-glide loop verified manually; **explicit human
  review of the head-sway feel** before starting Phase 4 polish.
- **After Phase 4 (final):** `npm run release:verify` clean; all SPEC.md acceptance
  criteria checked off; ready for sign-off.
