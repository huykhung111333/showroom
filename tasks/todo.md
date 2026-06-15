# Showroom Editor UX — Task List

**Branch:** codex/admin-walk-speed
**Plan:** tasks/plan.md
**Spec:** docs/SHOWROOM_EDITOR_UX_IMPLEMENTATION_SPEC.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Phase 0 — Bugs and Interaction Foundation

### Task 0.1 — Remove duplicate editor grid in bounded rooms *(no deps)*

- [ ] `ShowroomV2Scene.jsx` — gate `BlankRoom` `<Grid>` on `isEditor === false` (viewer-only)
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: bounded-room showroom in editor — no grid banding/flicker

---

### Task 0.2 — Fix thumbnail capability error message *(no deps)*

- [ ] Extract capability→message mapping into a testable function
- [ ] Branch 1: `provider=r2, directUpload=false` → "R2 is read-only. Enable write credentials or choose an existing image."
- [ ] Branch 2: non-R2 provider, `directUpload=false` → "Direct upload unavailable for current storage provider."
- [ ] Branch 3: `directUpload=true` → no error
- [ ] Unit test: 3 branches in isolation
- [ ] Verify: `npm run lint && npm run build` — pass

---

### Task 0.3 — Explicit selection state machine *(no deps)*

- [ ] `showroomV2EditorStore.js` — add `selection: {type:"room"|"spawn"|"placement", id?:string}` field
- [ ] `showroomV2EditorStore.js` — add `setSelection(sel)`, `clearSelection()` → `{type:"room"}`, update `deleteSelectedPlacement` to clear to room
- [ ] `showroomV2EditorStore.js` — remove legacy `selectedSpawn` boolean if safe; keep `selectedPlacementId` as derived getter for compatibility
- [ ] `ProductPanel.jsx` — Room row becomes a `<button>` (or role+Space/Enter); click → `setSelection({type:"room"})`; shows focus-visible
- [ ] `PropertyPanel.jsx` — branch on `selection.type` instead of dual fields
- [ ] `EditorCanvas.jsx` — empty-canvas click → `setSelection({type:"room"})`; Escape key → same
- [ ] Unit: selection transition invariants (room→spawn→placement→room, delete-selected→room)
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: tab to Room row, Enter → Showroom Inspector appears

---

### Task 0.4 — Working-copy Publish Changes toolbar button *(depends on 0.5)*

- [ ] `EditorToolbar.jsx` — show "Publish changes" button when `hasDraft === true` (regardless of live status)
- [ ] `EditorToolbar.jsx` — keep "Publish" for `status === "DRAFT"` and no draft
- [ ] `ShowroomEditorPage.jsx` `handlePublish` — route to `publishShowroomDraft()` when `hasDraft`
- [ ] Error from publish → EditorErrorBanner (Task 0.5)
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: publish a DRAFT, make edit, confirm working copy exists → "Publish changes" appears

---

### Task 0.5 — Dismissible editor error notifications *(no deps)*

- [ ] `AdminApp.jsx` — wrap full-screen editor route (`/admin/showrooms/:id/edit`) with `<ToastProvider>`
- [ ] Create `EditorErrorBanner.jsx` (or inline in `ShowroomEditorPage`) — persistent banner: message + requestId + Dismiss + optional Retry
- [ ] `ShowroomEditorPage.jsx` — wire `saveError` / publish error / upload error → banner; dismiss clears error state
- [ ] `ShowroomEditorPage.jsx` — on successful save/publish: `toast("Saved.")`
- [ ] `index.css` — add `.editor-error-banner` styles (distinct from toast stack)
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: inject 500 on save → banner with dismiss appears; dismiss clears it

---

### Task 0.6 — Replace native window.confirm in ShowroomEditorPage *(no deps)*

- [ ] `ShowroomEditorPage.jsx` — find all `window.confirm` calls (duplicate, any others)
- [ ] Replace each with `ConfirmDialog` from `AdminCommon.jsx` via `showConfirm` state
- [ ] Verify no `window.confirm` remains in any editor component (`grep -r "window.confirm" frontend/src/showroom-v2/editor/`)
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: click Duplicate → styled dark modal appears (not browser prompt)

---

### Task 0.7 — Button states: focus-visible, active, loading *(no deps)*

- [ ] `index.css` — add `.editor-btn--loading` class: spinner + `cursor:not-allowed`; define `focus-visible` outline token for editor buttons
- [ ] `EditorToolbar.jsx` — Save/Publish/Discard buttons: add `aria-busy`, `disabled`, and loading class during async operations
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: tab through toolbar — all buttons show outline on focus; Save shows spinner while saving

---

## Phase 0 Checkpoint

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] `cd frontend && node --test tests/viewerStore.test.js` — all pass
- [ ] `cd frontend && node --test tests/viewerStyles.test.js` — all pass
- [ ] `cd frontend && npx playwright test --project=chromium` — all pass
- [ ] Manual: no native browser dialogs remain in editor
- [ ] **Human review before Phase 1**

---

## Phase 1 — Placement Safety and Inspector UX

### Task 1.1 — Orbit zoom limits *(no deps)*

- [ ] `roomGeometry.js` — add `computeEditorZoomLimits(spaceType, roomConfig)` → `{minDistance, maxDistance}`
- [ ] `EditorCanvas.jsx` — pass computed limits to `OrbitControls` `minDistance`/`maxDistance`
- [ ] `EditorCanvas.jsx` — frame-all/frame-selected: clamp computed distance to limits
- [ ] Unit: camera limit math for bounded/template/infinite cases
- [ ] Verify: `npm run lint && npm run build` — pass

---

### Task 1.2 — Infinite Studio fallback defaults 50/25 *(no deps)*

- [ ] `roomGeometry.js` — change `INFINITE_STUDIO_DEFAULTS.workspaceRadius` 100 → 50, `visitorRadius` 50 → 25
- [ ] Update any unit tests that assert the old default values
- [ ] Verify: `npm run lint && npm run build` — pass

---

### Task 1.3 — Remove-all command *(depends on 0.3, 0.6)*

- [ ] `showroomV2EditorStore.js` — add `removeAllPlacements()` undoable command; after: `setSelection({type:"room"})`
- [ ] `ProductPanel.jsx` — add overflow/action button on Products heading
- [ ] `ProductPanel.jsx` — "Remove all" item: show `ConfirmDialog` with count and undo note
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Unit: remove-all command stores correct before/after snapshots; undo restores placements
- [ ] Manual: add 3 placements → Remove all → Undo → all 3 back

---

### Task 1.4 — Interactive placement styling *(no deps)*

- [ ] `ProductPanel.jsx` — interactive row: add pointer icon + "Interactive" badge + tooltip
- [ ] `ProductPanel.jsx` — non-interactive row: muted icon + "Background" text or no badge
- [ ] `index.css` — `.placement-badge`, `.placement-badge--interactive` styles
- [ ] Verify: `npm run lint && npm run build` — pass

---

### Task 1.5 — Session-only placement lock *(depends on 0.3)*

- [ ] `showroomV2EditorStore.js` — add `lockedPlacementIds: Set<string>`; `lockPlacement(id)`, `unlockPlacement(id)`
- [ ] `ProductPanel.jsx` — lock toggle button per row; lock icon when locked
- [ ] `PropertyPanel.jsx` — inspector header lock icon; all editable fields `disabled` when locked
- [ ] `EditorCanvas.jsx` — suppress `TransformControls` for locked placements
- [ ] Unit: lock guard logic (select OK, transform blocked, delete OK)
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: lock a placement → drag in 3D → no movement

---

### Task 1.6 — Reset to session baseline *(depends on 0.3, 0.6)*

- [ ] Create `frontend/src/showroom-v2/editor/placementBaseline.js` — `normalizePlacement(p)`, `hasChanged(current, baseline)`
- [ ] `showroomV2EditorStore.js` — add `placementBaselines: Map<id, PlacementSnapshot>`; set baseline on add/hydrate/save
- [ ] `showroomV2EditorStore.js` — add `resetPlacementToBaseline(id)` undoable command
- [ ] `showroomV2EditorStore.js` — `skipResetConfirmation: false` (session-only flag); `setSkipResetConfirmation(bool)`
- [ ] `PropertyPanel.jsx` — show reset icon/button when `hasChanged`; grey/hidden when at baseline
- [ ] `PropertyPanel.jsx` — reset flow: if `!skipResetConfirmation` → ConfirmDialog with "do not ask again" checkbox
- [ ] Unit: baseline diff logic with each comparable field; skip-confirm flag behavior
- [ ] Verify: `npm run lint && npm run build` — pass

---

### Task 1.7 — Editor sort display *(no deps)*

- [ ] `showroomV2EditorStore.js` — add `placementSort: "added"|"name"|"interactive"|"locked"` (default "added")
- [ ] `ProductPanel.jsx` — sort control in Products heading; computed sorted list (memoized)
- [ ] Verify sort does not mutate the store array or affect save order
- [ ] Verify: `npm run lint && npm run build` — pass

---

### Task 1.8 — Compact/collapsible inspector + sticky title *(depends on 0.3)*

- [ ] `PropertyPanel.jsx` — title/header becomes sticky (CSS `position:sticky; top:0`)
- [ ] `PropertyPanel.jsx` — add collapsible section wrapper (useState per section, session-only)
- [ ] Default open: Transform, Behavior; default collapsed: Overrides, Danger zone
- [ ] Position/rotation/scale numeric inputs: two-per-row layout, each ≥ 32 px tall
- [ ] `index.css` — collapsible section styles
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual: scroll placement inspector on a small viewport — title stays visible

---

## Phase 1 Checkpoint

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] All unit tests pass
- [ ] `cd frontend && npx playwright test --project=chromium` — all pass
- [ ] Manual: keyboard-only tour of editor (remove-all, lock, reset, sort) succeeds
- [ ] **Human review before Phase 2**

---

## Phase 2 — Floor Safety

### Task 2.1 — Snap-to-floor and below-floor clamp *(depends on Phase 1)*

- [ ] `roomGeometry.js` — add `computeFloorClamp(box3, currentY)` helper
- [ ] `showroomV2EditorStore.js` — add `snapToFloor(id)` undoable command using computed clamp
- [ ] `PropertyPanel.jsx` — "Snap to floor" button in placement actions
- [ ] `EditorCanvas.jsx` — on `TransformControls` `objectChange` end: compute Box3; if min Y < 0 → auto-clamp as undo command; if empty/non-finite → warn, skip
- [ ] Unit: floor-clamp math — centered/offset/negative/empty Box3 fixtures
- [ ] Verify: `npm run lint && npm run build` — pass
- [ ] Manual QA: real GLBs with centered, offset, and negative origins

---

## Phase 2 Checkpoint

- [ ] Full test suite passes
- [ ] Manual GLB QA matrix complete
- [ ] **Human review before Phase 3**
- [ ] **PO confirmation: open questions 2, 3, 4, 6 answered before Phase 3**

---

## Phase 3 — Imported Files Foundation *(PO confirmation required)*

- [ ] Task 3.1 — GLB client-side validation (`localProductValidation.js`)
- [ ] Task 3.2 — IndexedDB local product repository (`localProductRepository.js`)
- [ ] Task 3.3 — Drag/drop drop zone in Products tab
- [ ] Task 3.4 — Object URL lifecycle (create/revoke/reload)
- [ ] Task 3.5 — Local product placement in scene (Object URL as modelUrl; snapshot guard)
- [ ] Task 3.6 — Reload recovery UX (recover/discard prompt on mount)

## Phase 3 Checkpoint

- [ ] GLB survives re-render, tab switch, page reload (same browser/profile)
- [ ] Object URL cleanup verified
- [ ] **Human review before Phase 4**

---

## Phase 4 — Promotion and Save Orchestration *(depends on Phase 3)*

- [ ] Task 4.1 — Backend: `directUploadReason` in capabilities response
- [ ] Task 4.2 — `promoteLocalProduct.js` upload saga (resumable, concurrency 2)
- [ ] Task 4.3 — Save preflight: promote referenced local products before PUT snapshot
- [ ] Task 4.4 — Partial success + retry: block snapshot on any failure; retry only failed stage

## Phase 4 Checkpoint

- [ ] Fault-injection: no duplicate Product; no snapshot reference to local-only ID
- [ ] **Human review before Phase 5**

---

## Phase 5 — Performance Hardening *(depends on Phase 4)*

- [ ] Task 5.1 — Command coalescing for high-frequency slider/transform edits
- [ ] Task 5.2 — Undo history cap at 50 commands
- [ ] Task 5.3 — Profile at 50/200/500 placements; memoize sorted/filtered rows if list is bottleneck

## Phase 5 (Final) Checkpoint

- [ ] All tests pass — unit, integration, Playwright
- [ ] Performance targets met at 200 placements (selection < 100 ms, sort/filter < 150 ms)
- [ ] No unbounded memory growth on repeated local file add/remove
- [ ] Ready for production review
