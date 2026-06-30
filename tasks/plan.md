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
| P2-T1 | Click-floor-to-place via invisible catcher plane + `EditorWaypointMarker` viewport rendering (no draggable gizmo — numeric fields cover fine-tuning; spawn point itself uses drag, not click, so there was no gizmo pattern to literally mirror) | `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| P2-T2 | `WaypointsPanel`: list (label, outgoing-connection count, Entry star toggle — exactly one true at a time) | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | ✅ |
| P2-T3 | Connection editor: checkbox-per-waypoint connect, bidirectional default, one-way/two-way toggle | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | ✅ |
| P2-T4 | Delete waypoint: `ConfirmDialog` names referencing waypoints; prunes those edges on confirm | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | ✅ |
| P2-T5 | "Preview from waypoint" — jumps the editor's own orbit camera (mirrors what "Preview from spawn" actually does; not a public preview-token URL as originally assumed) | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`, `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| P2-T6 | Wire "Waypoints" tab into `ScenePanel` tab bar — always visible with a hint banner (not disabled) when mode is `free_roam`, so authoring can happen ahead of switching modes | `frontend/src/admin/ShowroomEditorPage.jsx` | ✅ |
| P2-T7 | Pure-logic unit tests (15 total) + entry-removal regression test | `frontend/tests/waypointNavigation.test.js` | ✅ |

### Checkpoint: Phase 2
- [x] `cd frontend && npm run test:unit` passes. (206/206)
- [x] `cd frontend && npm run lint` passes.
- [x] `cd frontend && npx vite build` passes.
- [ ] **Manual click-through NOT performed** — no browser-automation tool was available
      in this session. Please verify interactively: place 3 waypoints, connect them in a
      line, mark one entry, delete the middle one and confirm the broken-link warning
      names it correctly, confirm and see edges pruned; try "Preview from waypoint" and
      confirm the editor camera jumps to the right vantage point.

---

## Phase 3 — Runtime viewer: click-to-glide navigation

| # | Task | Files | Status |
|---|---|---|---|
| P3-T1 | `WaypointNavigation` mode-branch in viewer, camera starts at entry waypoint's position/facingYaw. `introMode` field exists in data model; play-intro-then-snap-to-entry wiring NOT implemented (avoided unrequested scope creep — flag if wanted) | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`, `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` | ✅ _Depends on P1-T1_ |
| P3-T2 | `WaypointMarker`: billboard pin, renders only for current waypoint's `connectsTo` neighbors, click handling (no pointer-lock, plain click) | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | ✅ _Depends on P3-T1_ |
| P3-T3 | Camera position tween: `useFrame` lerp, `durationMs = clamp(distance/transitionSpeed*1000, min, max)`, easing from `INTRO_EASINGS` | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` | ✅ _Depends on P3-T2_ |
| P3-T4 | Facing interpolation: start-yaw → end-yaw + optional sine sway, tapered to zero at both ends, exact snap to destination `facingYaw` on arrival | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` | ✅ _Depends on P3-T3_ |
| P3-T5 | Input lock during transit (markers unmount via real state during transit — caught a bug mid-build where this was ref-only and wouldn't have re-rendered); placement click still opens product modal when stationary, for free via existing `onPlacementClick` | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx` | ✅ _Depends on P3-T4_ |
| P3-T6 | Frontend unit tests: duration-clamp math, easing resolve+fallback, angle-wrap delta, facing-interpolation exact-snap at t=0/t=1, zero-sway-is-pure-easing | `frontend/tests/waypointNavigation.test.js` | ✅ _Depends on P3-T1..T5_ |
| P3-T7 | Manual/E2E full loop check: load at entry → click marker → smooth glide → arrive facing configured yaw → click placement → modal opens | Manual / `frontend/tests/*.e2e.spec.js` | 🔲 **NOT DONE — no browser tool available this session** |
| P3-T8 (added post-review) | Free-look while stationary (drag yaw+pitch, ±85° clamp) at any waypoint; reverted an earlier auto-face-first-connection hack — `facingYaw` is admin-only, never derived | `frontend/src/showroom-v2/viewer/WaypointNavigation.jsx`, `frontend/src/showroom-v2/waypointNavigation.js` | ✅ Commits 6c3e301, dc2c609 |

### Checkpoint: Phase 3
- [x] `cd frontend && npm run test:unit` passes. (215/215)
- [x] `cd frontend && npm run lint` passes.
- [x] `cd frontend && npm run build` succeeds.
- [x] Full click-to-glide loop verified manually end to end (P3-T7) — confirmed by
      human review ("cơ bản là hài lòng").
- [x] **Human review of the sway feel** — confirmed satisfactory.
- [x] Bug found during review and fixed: `EditorWaypointMarker` in
      `ShowroomEditorPage.jsx` was gated on `navigation.mode === "guided_waypoints"`,
      making waypoints invisible in the editor viewport while the showroom was still
      in the default `free_roam` mode (contradicting the Waypoints tab's own "author
      ahead of switching modes" design). Fixed by removing the mode gate — markers
      now render whenever waypoints exist, regardless of mode. Commit d3dbcd1.

---

## Phase 4 — Marker display options, decision record, QA

| # | Task | Files | Status |
|---|---|---|---|
| P4-T1 | `markerDistanceFadeEnabled`/`markerDistanceFadeRadius`: fade/hide markers beyond radius | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | ✅ |
| P4-T2 | `markerLabelsEnabled`: label only renders at full opacity | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | ✅ |
| P4-T3 | `markerOcclusionBehavior`: `always_visible` (default) vs `hide_when_occluded` (raycast) | `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` | ✅ |
| P4-T4 | "Display" section in `WaypointsPanel` — labels/fade/occlusion only (introMode excluded, not wired) | `frontend/src/admin/showroom-editor/WaypointsPanel.jsx` | ✅ |
| P4-T5 | Frontend unit tests: distance-fade boundary values, occlusion decision logic | `frontend/tests/waypointNavigation.test.js` | ✅ |
| P4-T6 | `docs/05_DECISIONS.md` entry: mode exclusivity, no-migration rationale, facing-interpolation-over-keyframes rationale | `docs/05_DECISIONS.md` | 🔲 _Depends on Phase 3 checkpoint_ |
| P4-T7 | Full `npm run release:verify` pass | — | 🔴 **BLOCKED — pre-existing, unrelated bug** |

### Checkpoint: Phase 4 (Final)
- [x] All three display toggles verified independently (unit-tested math; manual
      visual check still recommended but not blocking, same browser-tool limitation
      as Phase 3).
- [ ] `npm run release:verify` passes clean. **BLOCKED — not fixed, by design
      decision.** Fails at "migration readiness," before backend/frontend tests
      even re-run. Diagnosis (refined after checking git history, not just the
      migration files):
      - Commit `f3c78cb` ("chore: baseline commit — remove legacy
        showroom/environment layer") is an **already-committed, intentional**
        reset that drops `Environment` (and `Showroom`/`ShowroomDraft`/
        `RoomTemplate`/`ProductPreset`) as part of replacing the old layer with
        the V2 multi-product editor. This is not an accident.
      - The 4 newest migrations that rebuild `Environment` (`...add_showroom_
        environment_config`, `...restore_environment_catalog`,
        `...add_environment_status`, `...add_asset_preview_jobs`) are **still
        uncommitted/untracked** — in-progress work from an earlier session,
        recreating the catalog schema fresh (data restoration likely intended
        via the also-uncommitted `backfillEnvironmentsFromReadyHdrAssets.js`
        script, not via migration-level data preservation).
      - `verify-migrations.js`'s R3 baseline predates the intentional reset, so
        it correctly flags that data inserted at R3 doesn't survive through to
        today — but that's expected given the deliberate wipe, not a bug in
        the restore migration itself.
      - **Decision:** did not touch any of this. Rolling the verification
        baseline forward past an intentional reset, or restructuring the
        restore migrations, is a release-engineering call outside Guided
        Waypoints' scope and requires knowing whether this reset has already
        reached any environment with real data — information I don't have.
        Guided Waypoints adds zero migrations and is unaffected either way.
      - Independently verified unaffected: backend tests 131/131, frontend
        unit tests 223/223, frontend lint clean, frontend build clean, Worker
        tests 12/12, bundle-size check clean (all chunks within the 500 KB
        gzip limit; the new `waypointNavigation` chunk is 6.8 KB). Playwright
        E2E was not run standalone — it needs the same disposable, freshly
        migrated database the full gate sets up, which is exactly what's
        blocked; running it against the ambient dev database wouldn't be a
        meaningful substitute.
- [x] `docs/05_DECISIONS.md` updated.
- [x] All SPEC.md acceptance criteria checked off (introMode explicitly flagged as
      unmet/unwired, not silently checked).
- [ ] Ready for human sign-off — **pending your decision on the migration blocker.**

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
