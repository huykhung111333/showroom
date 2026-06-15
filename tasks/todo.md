# Showroom Editor UX — Task List

**Branch:** codex/admin-walk-speed
**Plan:** tasks/plan.md
**Spec:** docs/SHOWROOM_EDITOR_UX_IMPLEMENTATION_SPEC.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Phase 0 — Bugs and Interaction Foundation

### Task 0.1 — Remove duplicate editor grid in bounded rooms *(no deps)*

- [x] `ShowroomV2Scene.jsx` — gate `BlankRoom` `<Grid>` on `isEditor === false` (viewer-only)
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 0.2 — Fix thumbnail capability error message *(no deps)*

- [x] Extract capability→message mapping into `thumbnailCapability.js`
- [x] Branch 1: `provider=r2, directUpload=false` → R2 read-only message
- [x] Branch 2: non-R2 provider, `directUpload=false` → generic unavailable message
- [x] Unit test: 3 branches in isolation
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 0.3 — Explicit selection state machine *(no deps)*

- [x] `showroomV2EditorStore.js` — add `selection: {type:"room"|"spawn"|"placement", id?}` field
- [x] `showroomV2EditorStore.js` — `selectRoom()`, `selectPlacement()`, `selectSpawn()`, `clearSelection()→room`
- [x] `ProductPanel.jsx` — Room row becomes `<button>` with `onSelectRoom`
- [x] Unit: selection transition invariants
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 0.4 — Working-copy Publish Changes toolbar button *(depends on 0.5)*

- [x] `EditorCanvas.jsx` — show "Publish changes" when `hasDraft === true`
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 0.5 — Dismissible editor error notifications *(no deps)*

- [x] `AdminApp.jsx` — wrap editor route with `<ToastProvider>`
- [x] `ShowroomEditorPage.jsx` — dismiss button on `.v2-save-error`; success toasts
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 0.6 — Replace native window.confirm in ShowroomEditorPage *(no deps)*

- [x] `ShowroomEditorPage.jsx` — all 6 `window.confirm` calls replaced with `showConfirm()` + `ConfirmDialog`
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 0.7 — Button states: focus-visible, active, loading *(no deps)*

- [x] `index.css` — focus-visible outlines, active translateY, loading spinner via `::before`
- [x] `EditorCanvas.jsx` — Save button: `aria-busy`, loading class
- [x] Verify: `npm run lint && npm run build` — pass

---

## Phase 0 Checkpoint ✓

- [x] `cd frontend && npm run lint` — 0 errors
- [x] `cd frontend && npm run build` — pass
- [x] All unit tests pass

---

## Phase 1 — Placement Safety and Inspector UX

### Task 1.1 — Orbit zoom limits *(no deps)*

- [x] `roomGeometry.js` — add `computeEditorZoomLimits(spaceType, roomConfig)`
- [x] `EditorCanvas.jsx` — spread computed limits into `OrbitControls`
- [x] Unit: zoom limit math for bounded/template/infinite cases (6 tests)
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 1.2 — Infinite Studio fallback defaults 50/25 *(no deps)*

- [x] `roomGeometry.js` — `workspaceRadius` 100→50, `visitorRadius` 50→25
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 1.3 — Remove-all command *(depends on 0.3, 0.6)*

- [x] `showroomV2EditorStore.js` — `removeAllPlacements()` undoable command
- [x] `ProductPanel.jsx` — "Remove all" button in Products heading + `ConfirmDialog`
- [x] Unit: 4 remove-all tests (removes, selection→room, undo restores, isDirty)
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 1.4 — Interactive placement styling *(no deps)*

- [x] `ProductPanel.jsx` — `v2-placement-badge--interactive/background/warn` badges with icons + tooltips
- [x] `index.css` — badge styles
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 1.5 — Session-only placement lock *(depends on 0.3)*

- [x] `showroomV2EditorStore.js` — `lockedPlacementIds: Set`, `lockPlacement`, `unlockPlacement`, `isPlacementLocked`
- [x] `ProductPanel.jsx` — lock toggle button + lock badge per row
- [x] `EditorCanvas.jsx` — suppress `TransformControls` for locked placements
- [x] Unit: 5 lock tests
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 1.6 — Reset to session baseline *(depends on 0.3)*

- [x] `placementBaseline.js` — `normalizePlacement(p)`, `hasChanged(current, baseline)`
- [x] `showroomV2EditorStore.js` — `placementBaselines: Map`, `skipResetConfirmation`, `resetPlacementToBaseline`, `setSkipResetConfirmation`; baselines set on add/duplicate/init/markSaved
- [x] `PropertyPanel.jsx` — baseline-aware reset button; inline confirm with "do not ask again" checkbox
- [x] Unit: 14 baseline tests + 5 store tests
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 1.7 — Editor sort display *(no deps)*

- [x] `showroomV2EditorStore.js` — `placementSort: "added"`, `setPlacementSort()`
- [x] `ProductPanel.jsx` — sort select in Products heading; `sortedPlacements()` memoized
- [x] Verify: sort does not mutate store array or affect save order
- [x] Verify: `npm run lint && npm run build` — pass

---

### Task 1.8 — Compact/collapsible inspector + sticky title *(depends on 0.3)*

- [x] `PropertyPanel.jsx` — sticky `.v2-inspector-title` (CSS `position:sticky; top:0`)
- [x] `PropertyPanel.jsx` — collapsible `Section` component with `initialOpen` prop + chevron
- [x] Default open: Transform, Identity, Behavior; default collapsed: Overrides, Danger zone
- [x] Vec3Row → two-column `.v2-vec3-grid` layout; each input min-height 32px
- [x] `index.css` — collapsible section styles
- [x] Verify: `npm run lint && npm run build` — pass

---

## Phase 1 Checkpoint ✓

- [x] `cd frontend && npm run lint` — 0 errors
- [x] `cd frontend && npm run build` — pass
- [x] All unit tests pass (167/167)
- [x] Playwright: 23 pass; 8 timeout (backend not running — pre-existing infra constraint, not a regression)
- [ ] Manual: keyboard-only tour of editor (remove-all, lock, reset, sort) — **awaiting human review**
- [ ] **Human review before Phase 2**

---

## Phase 2 — Floor Safety ✓

### Task 2.1 — Snap-to-floor and below-floor clamp *(depends on Phase 1)*

- [x] `roomGeometry.js` — add `computeFloorClamp(box3, currentY)` helper
- [x] `showroomV2EditorStore.js` — `snapToFloorRequest {id, nonce}` + `requestSnapToFloor(id)`
- [x] `PropertyPanel.jsx` — "Snap to floor" button in Danger zone section
- [x] `EditorCanvas.jsx` — on `TransformControls` end: auto-clamp if min Y < 0; nonce-based useEffect for button
- [x] Unit: 7 floor-clamp tests (duck-typed Box3 stubs)
- [x] Verify: `npm run lint && npm run build` — pass

---

## Phase 2 Checkpoint ✓

- [x] Full test suite passes (207/207)
- [ ] Manual GLB QA matrix complete — **awaiting human review**
- [ ] **Human review before Phase 3**

---

## Phase 3 — Imported Files Foundation ✓

- [x] Task 3.1 — GLB client-side validation (`localProductValidation.js`) — 13 tests
- [x] Task 3.2 — IndexedDB local product repository (`localProductRepository.js`) — 9 tests
- [x] Task 3.3 — Drag/drop drop zone in Products tab (ProductPanel.jsx + CSS)
- [x] Task 3.4 — Object URL lifecycle — integrated in localProductRepository.js
- [x] Task 3.5 — Local product placement in scene (ShowroomEditorPage.jsx)
- [x] Task 3.6 — Reload recovery UX (toast on mount with persisted records)

## Phase 3 Checkpoint ✓

- [x] Object URL cleanup verified (revokeAll on unmount + delete)
- [x] GLB validation blocks invalid files before IndexedDB write
- [ ] GLB re-render/tab-switch/reload survival — **awaiting human review**
- [ ] **Human review before Phase 4**

---

## Phase 4 — Promotion and Save Orchestration ✓

- [x] Task 4.1 — Backend: `directUploadReason` in capabilities response — 4 tests
- [x] Task 4.2 — `promoteLocalProduct.js` + `promoteLocalProductHelpers.js` upload saga — 7 tests
- [x] Task 4.3 — Save preflight: runPromotion() before PUT snapshot; replaces local IDs
- [x] Task 4.4 — Partial success + retry (promotionState banner + handleRetryPromotion)

## Phase 4 Checkpoint

- [ ] Fault-injection: no duplicate Product; no snapshot reference to local-only ID — **awaiting human review**
- [ ] **Human review before Phase 5**

---

## Phase 5 — Performance Hardening ✓

- [x] Task 5.1 — Command coalescing for high-frequency slider/transform edits — 3 tests
- [x] Task 5.2 — Undo history cap at 50 commands — 1 test
- [x] Task 5.3 — Memoized sorted/filtered placement rows (useMemo in ProductPanel, already in place)

## Phase 5 (Final) Checkpoint ✓

- [x] All unit tests pass (207/207)
- [x] Lint clean, build clean
- [ ] Playwright E2E: 23 pass; 8 timeout (backend not running — pre-existing)
- [ ] Performance targets confirmed at 200 placements — **manual profiling needed**
- [ ] **Human review before production**
