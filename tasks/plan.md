# Guided Waypoints — Implementation Plan

Generated from `SPEC.md`. Created 2026-06-29.

This is a detailed implementation record. Canonical project status and roadmap
live in `docs/03_CURRENT_STATE.md` and `docs/04_ROADMAP.md`.

Legend: ✅ Done · 🔲 Remaining

---

## Architecture Decisions

- **No Prisma migration.** Waypoints/edges live entirely inside `roomConfig.navigation`
  (JSON) — `patchDraftSchema`'s `config: z.record(z.unknown())` already accepts it with
  zero schema changes, and draft→publish copying is already generic (`extractShowroomLiveFields`,
  `ShowroomPublishedConfig.configSnapshot`). See SPEC.md "Data Model" for the full
  rationale (supersedes the original idea-refine recommendation of dedicated tables).
- **Mode-branched, not merged.** `WaypointNavigation` is a new, separate viewer
  controller mounted instead of `FpsMovement`/`PointerLockControls`, not a modification
  of the free-roam controller.
- **Showroom-wide transition settings, not per-edge.** One speed/easing/sway config for
  the whole graph — keeps authoring effort flat regardless of graph size.
- **New component directory** `frontend/src/admin/showroom-editor/` for Waypoints-tab
  UI, instead of growing the already-large monolithic `ShowroomEditorPage.jsx` further.

---

## Phase 1 — Data defaults, Inspector mode switch, publish validation

| # | Task | Files | Status |
|---|---|---|---|
| P1-T1 | `defaultRoomConfig()`: add `navigation` block with all documented defaults | `backend/src/lib/showroomService.js` | ✅ |
| P1-T2 | Extend `validateShowroomDraftForPublish`: `MISSING_WAYPOINTS`, `INVALID_ENTRY_WAYPOINT`, `INVALID_WAYPOINT_POSITION` (bounds check ported from `roomGeometry.js`), `INVALID_WAYPOINT_EDGE`, `UNREACHABLE_WAYPOINT` warning (BFS from entry), `MANY_WAYPOINTS` warning (>20) | `backend/src/lib/showroomService.js` | ✅ |
| P1-T3 | Backend integration tests: all 6 new validation codes + regression test that existing `free_roam` showrooms with no `navigation` key still publish unaffected | `backend/test/showroomWaypoints.integration.test.js` | ✅ |
| P1-T4 | Inspector mode switch ("Free roam" / "Guided waypoints") in Visitor start section, writes `roomConfig.navigation.mode` via existing autosave | `frontend/src/admin/ShowroomEditorPage.jsx`, `frontend/src/showroom-v2/waypointNavigation.js` | ✅ |

### Checkpoint: Phase 1
- [x] `cd backend && npm test` passes, including new validation tests. (131/131)
- [x] Publishing `guided_waypoints` with 0 waypoints is blocked; a valid graph (2
      waypoints, one marked entry, in bounds) publishes successfully — covered by the
      "unreachable waypoint" integration test, which both validates and publishes.
- [x] Existing showrooms (no `navigation` key) publish exactly as before — covered by
      the explicit `free_roam` regression test plus the pre-existing multi-product
      integration test suite, both still green.
- [x] Mode switch persists across page reload (autosave round-trip) — exercised via the
      same `PATCH /draft` → `/validate` round trip the Inspector's autosave uses.

---

## Phase 2 — Admin "Waypoints" tab

| # | Task | Files | Status |
|---|---|---|---|
| P2-T1 | `WaypointGizmo`: click-floor-to-place + drag, mirrors `SpawnPointGizmo`; numeric fields for position/facingYaw/label | `frontend/src/admin/showroom-editor/WaypointGizmo.jsx` | 🔲 |
| P2-T2 | `WaypointsPanel`: list (label, outgoing-connection count, Entry star toggle — exactly one true at a time) | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | 🔲 |
| P2-T3 | Connection editor: multi-select connect, bidirectional default, one-way toggle | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | 🔲 _Depends on P2-T2_ |
| P2-T4 | Delete waypoint: warn if referenced by other waypoints' `connectsTo`; prune those edges on confirm | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | 🔲 _Depends on P2-T3_ |
| P2-T5 | "Preview from waypoint" button per row, reusing existing preview-token URL pattern | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`, `frontend/src/admin/ShowroomEditorPage.jsx` | 🔲 _Depends on P2-T2_ |
| P2-T6 | Wire "Waypoints" tab into `ScenePanel` tab bar, with disabled/hint state when mode is `free_roam` | `frontend/src/admin/ShowroomEditorPage.jsx` | 🔲 _Depends on P1-T4, P2-T1_ |
| P2-T7 | Frontend unit tests: place/connect/disconnect/delete-with-warning/entry-invariant | `frontend/tests/` (new file) | 🔲 _Depends on P2-T1..T6_ |

### Checkpoint: Phase 2
- [ ] `cd frontend && npm run test:unit` passes.
- [ ] `cd frontend && npm run lint` passes.
- [ ] Manual: in the editor, place 3 waypoints, connect them in a line, mark one entry,
      delete the middle one and see the broken-link warning, confirm and see edges pruned.
- [ ] Manual: "Preview from waypoint" opens the public preview at the right position.

---

## Phase 3 — Runtime viewer: click-to-glide navigation

| # | Task | Files | Status |
|---|---|---|---|
| P3-T1 | `WaypointNavigation` skeleton: mode-branch in viewer, camera starts at entry waypoint's position/facingYaw; `introMode` integration (play intro then snap to entry, or start directly at entry) | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`, `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` | 🔲 _Depends on P1-T1_ |
| P3-T2 | `WaypointMarker`: billboard pin, renders only for current waypoint's `connectsTo` neighbors, click handling (no pointer-lock, plain click) | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | 🔲 _Depends on P3-T1_ |
| P3-T3 | Camera position tween: `useFrame` lerp, `durationMs = clamp(distance/transitionSpeed*1000, min, max)`, easing from `INTRO_EASINGS` | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` | 🔲 _Depends on P3-T2_ |
| P3-T4 | Facing interpolation: start-yaw → end-yaw + optional sine sway (`headSwayIntensityDeg`/`headSwayFrequency`), tapered to zero at both ends, exact snap to destination `facingYaw` on arrival | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` | 🔲 _Depends on P3-T3_ |
| P3-T5 | Input lock during transit (no mouse-look override, clicks on other markers ignored mid-transit); placement click still opens product modal when stationary | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` | 🔲 _Depends on P3-T4_ |
| P3-T6 | Frontend unit tests: duration-clamp math, facing-interpolation reaches exact destination yaw at t=1, only-neighbor-markers-render | `frontend/tests/` (new file) | 🔲 _Depends on P3-T1..T5_ |
| P3-T7 | Manual/E2E full loop check: load at entry → click marker → smooth glide → arrive facing configured yaw → click placement → modal opens | Manual / `frontend/tests/*.e2e.spec.js` | 🔲 _Depends on P3-T1..T6, P2 checkpoint_ |

### Checkpoint: Phase 3
- [ ] `cd frontend && npm run test:unit` passes.
- [ ] `cd frontend && npm run build` succeeds.
- [ ] Full click-to-glide loop verified manually end to end (P3-T7).
- [ ] **Human review of the sway feel** — this is the least-proven part of the spec
      (see SPEC.md Open Questions); confirm the look-around effect reads as intended
      before moving to Phase 4 polish.

---

## Phase 4 — Marker display options, decision record, QA

| # | Task | Files | Status |
|---|---|---|---|
| P4-T1 | `markerDistanceFadeEnabled`/`markerDistanceFadeRadius`: fade/hide markers beyond radius | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | 🔲 _Depends on P3-T2_ |
| P4-T2 | `markerLabelsEnabled`: show/hide label on hover/proximity | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | 🔲 _Depends on P3-T2_ |
| P4-T3 | `markerOcclusionBehavior`: `always_visible` (current default) vs `hide_when_occluded` (raycast/depth check) | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | 🔲 _Depends on P3-T2_ |
| P4-T4 | "Display" section in `WaypointsPanel` exposing the four toggles above (showroom-wide) | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | 🔲 _Depends on P4-T1..T3_ |
| P4-T5 | Frontend unit tests: distance-fade boundary values, occlusion mock visible/hidden | `frontend/tests/` (new file) | 🔲 _Depends on P4-T1..T3_ |
| P4-T6 | `docs/05_DECISIONS.md` entry: mode exclusivity, no-migration rationale, facing-interpolation-over-keyframes rationale | `docs/05_DECISIONS.md` | 🔲 _Depends on Phase 3 checkpoint_ |
| P4-T7 | Full `npm run release:verify` pass | — | 🔲 _Depends on P4-T1..T6_ |

### Checkpoint: Phase 4 (Final)
- [ ] All four display toggles verified independently and in combination.
- [ ] `npm run release:verify` passes clean.
- [ ] `docs/05_DECISIONS.md` updated.
- [ ] All SPEC.md acceptance criteria checked off.
- [ ] Ready for human sign-off.

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Facing-sway formula is unproven/may feel wrong | Medium — could need rework after Phase 3 | Build simplest version first (P3-T4), explicit human-review checkpoint before Phase 4 (not after) |
| Bounds-check logic duplicated between spawn point and waypoints | Low — drift risk over time | Extract a shared bounds-validation helper in P1-T2 rather than copy-pasting the spawn-point check |
| `ShowroomEditorPage.jsx` already large; easy to default back to inline additions | Low — maintainability | New Waypoints-tab files go in `frontend/src/admin/showroom-editor/` per architecture decision above, not inline |
| Manual-only verification for 3D/visual behavior (P3-T7) | Medium — regressions could slip through silently later | Keep the manual checklist explicit in this plan; consider a Playwright visual-regression screenshot in a future pass (not in this spec's scope) |

---

## Open Questions

See SPEC.md "Open Questions / Assumptions to Validate" — the sway formula and exact UI
copy are the two items carried into implementation; both have an explicit checkpoint
above (Phase 3 final checkpoint) rather than being decided in advance.
