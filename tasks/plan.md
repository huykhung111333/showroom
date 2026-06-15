# Showroom Editor UX — Implementation Plan

**Created:** 2026-06-15  
**Branch:** codex/admin-walk-speed (current)  
**Spec:** docs/SHOWROOM_EDITOR_UX_IMPLEMENTATION_SPEC.md  
**Prior work complete:** Admin UX Phase 1-3, Stabilisation & Hardening, walk speed config

---

## Overview

The Showroom Editor has a sound command/snapshot core but several critical UX gaps
identified in `SHOWROOM_EDITOR_UX_IMPLEMENTATION_SPEC.md`. This plan delivers work in
five phases ordered by risk and dependency:

- **Phase 0** — Bugs and interaction foundation (native dialogs, selection, errors, grid, publish)
- **Phase 1** — Placement safety and inspector UX (zoom, defaults, remove-all, lock, reset, sort)
- **Phase 2** — Floor safety (snap-to-floor, below-floor clamp)
- **Phase 3** — Imported files foundation (IndexedDB, drop zone, local placements, recovery)
- **Phase 4** — Promotion and save orchestration (upload saga, save preflight, partial success)
- **Phase 5** — Performance hardening (command coalescing, history cap, profiling)

Phases 3-5 require Product Owner decisions (open questions §11 of spec). Phase 0 and
Phase 1 can proceed immediately.

---

## Architecture Decisions

- **Selection:** Replace dual `selectedPlacementId`/`selectedSpawn` booleans with an explicit
  discriminated union `{ type: "room" | "spawn" | "placement", id?: string }` in the editor store.
- **Notifications:** Mount `ToastProvider` (already in `AdminCommon.jsx`) around the editor
  route in `AdminApp.jsx`. Add a separate `EditorErrorBanner` component for persistent
  save/upload errors — these must not auto-dismiss.
- **Session-only state:** Lock, baselines, sort preference, and "skip confirm" live in Zustand
  session memory — not persisted to DB or localStorage.
- **Imported files:** IndexedDB only; no automatic server upload on drop. Object URLs created
  in-memory and revoked on unmount/delete.
- **Grid:** In bounded/template editor mode, suppress the `BlankRoom` decorative Grid —
  only the `EditorHelpers` grid renders. Viewer mode retains both (or neither per viewer spec).

---

## Dependency Graph

```
Phase 0 — all tasks independent of each other, run in order to keep tests green
    │
    ├─ Task 0.1  Grid fix (D1)
    ├─ Task 0.2  Thumbnail capability message (F2)
    ├─ Task 0.3  Explicit selection state machine (B1)
    ├─ Task 0.4  Working-copy Publish Changes action (W1)
    ├─ Task 0.5  Editor notification banner — dismissible errors (F1)
    ├─ Task 0.6  Replace native window.confirm in ShowroomEditorPage (B5)
    └─ Task 0.7  Button states — focus-visible, active, loading (B9)

Phase 1 — depends on Phase 0 selection + dialog foundation
    │
    ├─ Task 1.1  Orbit zoom limits (D2)
    ├─ Task 1.2  Infinite Studio fallback defaults 50/25 (D3)
    ├─ Task 1.3  Remove-all command + ConfirmDialog (B3)  ← needs 0.3 (selection cleared on remove)
    ├─ Task 1.4  Interactive placement styling — icon + badge (B4)
    ├─ Task 1.5  Session-only placement lock (E1)           ← needs 0.3 selection
    ├─ Task 1.6  Reset to session baseline (B6)             ← needs 0.3 selection
    ├─ Task 1.7  Editor sort display (B8)
    └─ Task 1.8  Compact/collapsible inspector + sticky title (E2-E3)

Phase 2 — depends on Phase 1 (relies on reliable selection + transform command)
    └─ Task 2.1  Snap-to-floor + transform-end below-floor clamp (D4)

Phase 3 — depends on Phase 2 + PO confirmation
    ├─ Task 3.1  GLB validation (type/size/header)
    ├─ Task 3.2  IndexedDB local product repository
    ├─ Task 3.3  Drag/drop drop zone in Products tab
    ├─ Task 3.4  Object URL lifecycle (create/revoke/reload)
    ├─ Task 3.5  Local product placement in scene
    └─ Task 3.6  Reload recovery UX

Phase 4 — depends on Phase 3
    ├─ Task 4.1  Backend: directUploadReason in capabilities response
    ├─ Task 4.2  Upload saga: resumable promote local product
    ├─ Task 4.3  Save preflight: promote before PUT snapshot
    └─ Task 4.4  Partial success handling + retry

Phase 5 — depends on Phase 4
    ├─ Task 5.1  Command coalescing for high-frequency edits
    ├─ Task 5.2  Undo history cap at 50 commands
    └─ Task 5.3  Profiling gate — memoize sorted/filtered placement rows
```

---

## Phase 0 — Bugs and Interaction Foundation

### Task 0.1 — Remove duplicate editor grid in bounded rooms

**Description:** `BlankRoom` renders a `<Grid>` at `y=0.001` and `EditorHelpers` renders a
second `<Grid>` at the same position. In editor mode this causes z-fighting banding. Fix:
gate the `BlankRoom` Grid on `isEditor === false` (viewer only).

**Acceptance criteria:**
- [ ] Bounded room in editor mode renders exactly one visible grid layer
- [ ] Grid remains visible during orbit, pan, zoom, and selection changes
- [ ] Infinite Studio and template rooms unaffected

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Manual: open a bounded-room showroom in editor; no grid banding/flicker

**Dependencies:** None

**Files likely touched:**
- `frontend/src/showroom-v2/ShowroomV2Scene.jsx`

**Estimated scope:** XS

---

### Task 0.2 — Fix thumbnail capability error message

**Description:** When `provider=r2` and `directUpload=false`, the error reads "upload requires
R2 storage (current: r2)" — internally contradictory. Branch on `provider` + `directUpload` +
optional `directUploadReason` to produce three distinct messages.

**Acceptance criteria:**
- [ ] `{provider:"r2", directUpload:false, directUploadReason:"R2_READ_ONLY"}` → message says R2 is read-only, recommends enabling write credentials or choosing an existing image
- [ ] non-R2 provider, `directUpload:false` → message says direct upload unavailable for current provider
- [ ] `directUpload:true` → no error (normal path)
- [ ] Message never contradicts itself

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Unit: test the capability→message mapping function

**Dependencies:** None

**Files likely touched:**
- `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx` (thumbnail capture block ~line 309-377)

**Estimated scope:** S

---

### Task 0.3 — Explicit selection state machine

**Description:** Replace the dual `selectedPlacementId`/`selectedSpawn` booleans with a
discriminated union `selection: {type:"room"} | {type:"spawn"} | {type:"placement", id:string}`.
Initial load, empty-canvas click, Escape, Room-row click, and delete-selected all transition to
`{type:"room"}`. `PropertyPanel` reads the new field. The Room row becomes a clickable/focusable
element.

**Acceptance criteria:**
- [ ] Editor opens with `selection.type === "room"` and Showroom Inspector visible
- [ ] Clicking a placement row/model → `type:"placement"`; clicking empty canvas or Escape → `type:"room"`
- [ ] Clicking spawn row/marker → `type:"spawn"`; Escape → `type:"room"`
- [ ] Deleting the selected placement → selection becomes `type:"room"`
- [ ] Room row is keyboard-reachable (button or full Space/Enter semantics + focus-visible)

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Unit: selection transition invariants in `showroomV2EditorStore`
- [ ] Manual: tab to Room row, press Enter → Showroom Inspector appears

**Dependencies:** None

**Files likely touched:**
- `frontend/src/stores/showroomV2EditorStore.js`
- `frontend/src/showroom-v2/editor/PropertyPanel.jsx`
- `frontend/src/showroom-v2/editor/ProductPanel.jsx` (Room row)
- `frontend/src/showroom-v2/editor/EditorCanvas.jsx` (empty-canvas click)

**Estimated scope:** M

---

### Task 0.4 — Working-copy Publish Changes toolbar button

**Description:** `EditorToolbar` renders Publish only when `showroom.status === "DRAFT"`.
Published/unlisted showrooms with a working copy have no visible publish action even though
`publishShowroomDraft()` works. Fix: show "Publish changes" when `hasDraft === true`
regardless of live status.

**Acceptance criteria:**
- [ ] Toolbar shows "Publish changes" when `hasDraft === true` and status is not `DRAFT`
- [ ] Toolbar shows "Publish" when status is `DRAFT` (existing behavior)
- [ ] Publish handler routes correctly: `publishShowroomDraft()` when `hasDraft`, else existing path
- [ ] Backend validation errors surface via the notification mechanism (Task 0.5)

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Manual: publish a DRAFT, edit it, confirm working copy → "Publish changes" button appears

**Dependencies:** Task 0.5 (errors need dismissible banner)

**Files likely touched:**
- `frontend/src/showroom-v2/editor/EditorToolbar.jsx`
- `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx` (handlePublish)

**Estimated scope:** S

---

### Task 0.5 — Dismissible editor error notifications

**Description:** `saveError` persists until the next operation; the editor is outside
`ToastProvider`. Fix: (1) Wrap the full-screen editor route in `AdminApp.jsx` with
`ToastProvider`. (2) Add an `EditorErrorBanner` component for persistent save/publish/upload
errors with explicit Dismiss, optional Retry, and Request ID display. Toasts cover successes
and short-lived recoverable feedback.

**Acceptance criteria:**
- [ ] Save error banner persists until explicitly dismissed
- [ ] Banner shows the backend message and `requestId` if present
- [ ] Retry button is visible when the operation is safely retryable
- [ ] Toast appears on successful save/publish (auto-dismisses ~4 s)
- [ ] No error silently clears on the next unrelated operation

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Manual: inject a 500 error on save → banner appears with dismiss button

**Dependencies:** None (ToastProvider already exists in AdminCommon.jsx)

**Files likely touched:**
- `frontend/src/admin/AdminApp.jsx` (wrap editor route with ToastProvider)
- `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx` (wire banner to errors)
- `frontend/src/showroom-v2/editor/EditorToolbar.jsx` or new `EditorErrorBanner.jsx`
- `frontend/src/index.css` (banner styles)

**Estimated scope:** M

---

### Task 0.6 — Replace native window.confirm in ShowroomEditorPage

**Description:** Duplicate handler and any other `window.confirm` calls in
`ShowroomEditorPage.jsx` use the browser native dialog — not styleable, not accessible. Replace
with the existing `ConfirmDialog` pattern from `AdminCommon.jsx`.

**Acceptance criteria:**
- [ ] No `window.confirm` calls remain in any Showroom Editor component
- [ ] Duplicate action (button/menu) shows styled ConfirmDialog
- [ ] Escape key / Cancel button closes without action
- [ ] Focus traps inside dialog and restores on close

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Manual: click Duplicate on a placement → styled dark modal (not browser prompt)

**Dependencies:** None (ConfirmDialog already exists in AdminCommon.jsx)

**Files likely touched:**
- `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx`

**Estimated scope:** S

---

### Task 0.7 — Button states: focus-visible, active, loading

**Description:** Shared editor buttons have hover and disabled states but lack `focus-visible`
outlines, `active` press feedback, and loading semantics (spinner + `aria-busy` / `disabled`
during async operations). Define shared CSS tokens and apply them to primary editor actions
(Save, Publish, Discard Draft, thumbnail capture).

**Acceptance criteria:**
- [ ] Tab focus on any editor button shows a visible outline (not suppressed by `outline:none`)
- [ ] Buttons in loading state show a visible spinner or text change and are `disabled`
- [ ] `aria-busy="true"` set on loading button
- [ ] Active (`:active`) shows press-down visual

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Manual: keyboard-only tab through toolbar — all buttons visibly focusable

**Dependencies:** None

**Files likely touched:**
- `frontend/src/index.css` (editor button token additions)
- `frontend/src/showroom-v2/editor/EditorToolbar.jsx`

**Estimated scope:** S

---

### Checkpoint: After Phase 0

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] `cd frontend && node --test tests/viewerStore.test.js` — all pass
- [ ] `cd frontend && node --test tests/viewerStyles.test.js` — all pass
- [ ] Playwright: existing E2E smoke suite passes
- [ ] Manual: no native browser dialogs remain in the editor
- [ ] Human review before proceeding to Phase 1

---

## Phase 1 — Placement Safety and Inspector UX

### Task 1.1 — Orbit zoom limits

**Description:** `OrbitControls` has no `minDistance`/`maxDistance`. Compute limits from room
geometry and apply them. Bounded/template rooms: min `0.25 m`, max `max(width, depth, height) * 4`.
Infinite Studio: min `0.25 m`, max `workspaceRadius * 2`. Frame-selected and frame-all clamp
computed distance to the same limits.

**Acceptance criteria:**
- [ ] Scrolling in past max distance stops at the limit without getting stuck
- [ ] Scrolling out past min distance stops at the limit
- [ ] Frame-all button never places camera outside the computed limits

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Unit: camera limit helpers in `roomGeometry.js`

**Dependencies:** None

**Files likely touched:**
- `frontend/src/showroom-v2/editor/EditorCanvas.jsx`
- `frontend/src/lib/roomGeometry.js`

**Estimated scope:** S

---

### Task 1.2 — Infinite Studio fallback defaults 50/25

**Description:** Change `INFINITE_STUDIO_DEFAULTS.workspaceRadius` from 100 to 50 and
`visitorRadius` from 50 to 25. No DB migration — existing showrooms with explicit stored
values are unaffected; only showrooms that never stored these values get the new fallback.

**Acceptance criteria:**
- [ ] New showroom with Infinite Studio space type defaults to `workspaceRadius: 50`, `visitorRadius: 25`
- [ ] Existing showrooms with explicit values retain their stored values
- [ ] Unit: roomGeometry defaults updated; existing tests updated to expect new values

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] `cd frontend && node --test tests/roomGeometry.test.js` (or equivalent) — all pass

**Dependencies:** None

**Files likely touched:**
- `frontend/src/lib/roomGeometry.js` (or wherever `INFINITE_STUDIO_DEFAULTS` is defined)

**Estimated scope:** XS

---

### Task 1.3 — Remove-all command

**Description:** Add a "Remove all products" action in the Products heading overflow/action
button. Opens `ConfirmDialog` stating the exact placement count and noting Undo remains
available until save. Confirmed action runs one undoable `runCommand` that removes all
placements. Selection becomes `{type:"room"}`.

**Acceptance criteria:**
- [ ] Modal states exact count: "Remove all 7 products?"
- [ ] Modal notes undo availability: "You can undo this before saving."
- [ ] Confirmed: all placements removed in one undo command; selection → room
- [ ] Undo restores all removed placements and prior selection-compatible state
- [ ] Save clears undo history as today

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Unit: remove-all command in editor store
- [ ] Manual: add 3 placements → Remove all → Undo → all 3 restored

**Dependencies:** Task 0.3 (selection cleared to room), Task 0.6 (ConfirmDialog pattern)

**Files likely touched:**
- `frontend/src/stores/showroomV2EditorStore.js`
- `frontend/src/showroom-v2/editor/ProductPanel.jsx`

**Estimated scope:** M

---

### Task 1.4 — Interactive placement styling

**Description:** The scene tree shows plain "Interactive"/"Background" text with low salience.
Replace with: an icon (pointer/click) + `Interactive` badge + tooltip. Never color-only.
Locked placements (after Task 1.5) show a lock icon. Both states must be keyboard-accessible.

**Acceptance criteria:**
- [ ] Interactive placement shows icon + "Interactive" badge; tooltip explains click behavior
- [ ] Non-interactive shows icon in muted style + "Background" text or no badge
- [ ] States never communicated by color alone
- [ ] Tooltip not the only source of information

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass

**Dependencies:** None (visual-only, no store changes)

**Files likely touched:**
- `frontend/src/showroom-v2/editor/ProductPanel.jsx`
- `frontend/src/index.css`

**Estimated scope:** S

---

### Task 1.5 — Session-only placement lock

**Description:** Add `lockedPlacementIds: Set<string>` to editor Zustand store (session-only,
not persisted). Lock/unlock toggle on each placement row and inspector. Locked placement:
selectable, deletable; transform controls hidden; editable inspector fields disabled until
unlocked. Lock icon appears in the scene tree row.

**Acceptance criteria:**
- [ ] Locked placement can be selected and inspected
- [ ] Locked placement cannot be moved, rotated, or scaled via TransformControls
- [ ] Locked placement can be deleted
- [ ] Lock icon appears in the scene tree row (and in inspector header)
- [ ] Lock state resets on page reload (session-only)

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Unit: lock guard logic in store
- [ ] Manual: lock a placement → try dragging in 3D → no movement

**Dependencies:** Task 0.3 (selection state)

**Files likely touched:**
- `frontend/src/stores/showroomV2EditorStore.js`
- `frontend/src/showroom-v2/editor/ProductPanel.jsx`
- `frontend/src/showroom-v2/editor/PropertyPanel.jsx`
- `frontend/src/showroom-v2/editor/EditorCanvas.jsx` (suppress TransformControls for locked)

**Estimated scope:** M

---

### Task 1.6 — Reset to session baseline

**Description:** Each placement has a "baseline" — its state at add/load/hydrate/save time,
stored in `placementBaselines: Map<id, PlacementSnapshot>` in Zustand (session-only).
Reset icon appears in the inspector only when a placement differs from its baseline.
Confirmed reset runs one undoable command restoring all comparable fields (label, position,
rotation, scale, isInteractive, overrides). "Do not ask again this session" skips the confirm.

**Acceptance criteria:**
- [ ] Reset icon not emphasized when placement matches baseline
- [ ] Reset icon active/visible when any comparable field differs
- [ ] Confirmed reset restores all comparable fields in one undoable command
- [ ] "Do not ask again" checked → later resets skip confirmation; page reload restores the prompt
- [ ] Lock and visibility excluded from baseline comparison

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Unit: baseline normalization and diff logic in `editor/placementBaseline.js`

**Dependencies:** Task 0.3 (selection), Task 0.6 (ConfirmDialog)

**Files likely touched:**
- `frontend/src/stores/showroomV2EditorStore.js`
- `frontend/src/showroom-v2/editor/PropertyPanel.jsx`
- `frontend/src/showroom-v2/editor/placementBaseline.js` (new)

**Estimated scope:** M

---

### Task 1.7 — Editor sort display

**Description:** Add an editor-only display sort for the placement list: Added (default),
Name A-Z, Interactive first, Locked first. This is a UI preference stored in Zustand
session memory — no backend change. The sort control lives in the Products heading area.

**Acceptance criteria:**
- [ ] Sort control shows current sort mode
- [ ] Switching sort re-orders the visible list (not the underlying store array)
- [ ] Sort preference resets on page reload
- [ ] Persisted placement order (database `createdAt asc`) is unchanged on save

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass

**Dependencies:** None

**Files likely touched:**
- `frontend/src/showroom-v2/editor/ProductPanel.jsx`
- `frontend/src/stores/showroomV2EditorStore.js` (sort preference field)

**Estimated scope:** S

---

### Task 1.8 — Compact/collapsible inspector + sticky title

**Description:** Inspector title (`PropertyPanel` header) is sticky during scroll. Sections
(Transform, Behavior, Overrides, Danger zone) use existing or new collapsible-section pattern.
Default open: Transform and Behavior. Default collapsed: Overrides and Danger zone. Short
numeric fields render two-per-row where touch targets stay ≥ 32 px and labels remain explicit.

**Acceptance criteria:**
- [ ] Inspector title stays visible when content scrolls
- [ ] Overrides and Danger zone sections are collapsed by default; clickable to expand
- [ ] Collapsed state survives re-renders (Zustand or `useState` per section — session-only is fine)
- [ ] Two-column layout for position/rotation/scale numeric triplets; each input ≥ 32 px tall

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Manual: open placement inspector on a 900 px tall viewport → title stays sticky

**Dependencies:** Task 0.3 (selection determines which inspector renders)

**Files likely touched:**
- `frontend/src/showroom-v2/editor/PropertyPanel.jsx`
- `frontend/src/index.css`

**Estimated scope:** M

---

### Checkpoint: After Phase 1

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] All existing unit tests pass
- [ ] Playwright E2E smoke suite passes
- [ ] Manual: keyboard-only tour of all editor actions succeeds
- [ ] Human review before proceeding to Phase 2

---

## Phase 2 — Floor Safety

### Task 2.1 — Snap-to-floor and below-floor clamp

**Description:** Add explicit **Snap to floor** button in the inspector placement actions.
On transform end, if the model's world-space `Box3` minimum Y < 0, clamp to floor in one
undoable transform command. If `Box3` is empty/non-finite, warn and skip the clamp.

**Acceptance criteria:**
- [ ] Snap to floor sets `position.y` so bounding-box min Y = 0
- [ ] Models dragged below the floor auto-clamp on transform end
- [ ] Malformed/empty bounding box: warning shown, model not moved unexpectedly
- [ ] Auto-clamp is one undo command (not silent)
- [ ] Above-floor placement preserved when valid

**Verification:**
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] Unit: floor-clamp math with centered, offset, and empty Box3 fixtures
- [ ] Manual QA: real GLBs with centered, offset, and negative origins

**Dependencies:** Phase 1 complete (selection + transform command pattern)

**Files likely touched:**
- `frontend/src/showroom-v2/editor/EditorCanvas.jsx`
- `frontend/src/showroom-v2/editor/PropertyPanel.jsx` (snap button)
- `frontend/src/stores/showroomV2EditorStore.js` (snap-to-floor command)
- `frontend/src/lib/roomGeometry.js` (floor-clamp math helper)

**Estimated scope:** M

---

### Checkpoint: After Phase 2

- [ ] Full test suite passes
- [ ] Manual QA matrix: real GLBs with centered/offset/negative/empty bounds
- [ ] Human review before proceeding to Phase 3

---

## Phase 3 — Imported Files Foundation

*Requires PO confirmation on: same-browser-only reload recovery, no cross-device recovery.*

### Task 3.1 — GLB client-side validation

**Description:** Validate dropped files before loading into the scene: `.glb` extension only,
size ≤ `maxBytesByKind.MODEL` (from capabilities), GLB magic bytes (`0x46546C67` at offset 0)
and version check. Show actionable error if invalid.

**Estimated scope:** S — `frontend/src/showroom-v2/editor/localProductValidation.js` (new)

### Task 3.2 — IndexedDB local product repository

**Description:** `localProductRepository.js` — CRUD for local product records including Blob
persistence. On editor mount, recover persisted records and recreate Object URLs. Revoke URLs
on delete/unmount.

**Estimated scope:** M — `frontend/src/showroom-v2/editor/localProductRepository.js` (new)

### Task 3.3 — Drag/drop drop zone

**Description:** Drop zone in the Products tab "Imported files" section. Accepts `.glb` files,
runs Task 3.1 validation, adds to repository, shows in the list.

**Estimated scope:** S — `frontend/src/showroom-v2/editor/ProductPanel.jsx`

### Task 3.4 — Object URL lifecycle

**Description:** Create Object URLs only while the record is active in memory. Revoke on
record deletion, replacement, editor teardown. On reload, recreate from IndexedDB Blobs.

**Estimated scope:** S — part of `localProductRepository.js`

### Task 3.5 — Local product placement in scene

**Description:** Local products can be placed in the scene using their Object URL as `modelUrl`.
The placement uses a temporary `local-*` ID. The snapshot serializer must reject any
placement with a `local-*` ID (client-side guard).

**Estimated scope:** M — `frontend/src/stores/showroomV2EditorStore.js`, `EditorCanvas.jsx`

### Task 3.6 — Reload recovery UX

**Description:** On editor mount, if IndexedDB has unresolved local products, offer recovery:
"N imported files found from a previous session. Restore them?" Keep/discard prompt.

**Estimated scope:** S — `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx`

---

### Checkpoint: After Phase 3

- [ ] GLB survives re-render, tab switch, and page reload in same browser/profile
- [ ] Invalid/oversized GLB rejected with actionable error
- [ ] Object URL cleanup verified (no memory leak on repeated add/remove)
- [ ] Human review before proceeding to Phase 4

---

## Phase 4 — Promotion and Save Orchestration

*Requires backend decision: Idempotency-Key support for `POST /api/products/with-config`.*

### Task 4.1 — Backend: directUploadReason in capabilities response

Extend `GET /api/admin/uploads/capabilities` to return `directUploadReason: "R2_READ_ONLY" | null`.

**Estimated scope:** S — `backend/src/routes/uploadRoutes.js`, `backend/src/lib/storageProviders/`

### Task 4.2 — Promote local product saga

`frontend/src/showroom-v2/editor/promoteLocalProduct.js` — resumable: upload Asset (reuse
existing `assetId` on retry), complete Asset, create Product. Concurrency limit: 2.

**Estimated scope:** M

### Task 4.3 — Save preflight

Before `PUT snapshot`: find all referenced local-product placements, promote each (Task 4.2),
replace `local-*` IDs with server `productId`. Block save until all succeed.

**Estimated scope:** M — `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx`

### Task 4.4 — Partial success and retry

On promotion failure: show summary (N of M succeeded), Retry button retries only failed
promotions. On snapshot save failure (all promoted): Retry only calls `PUT snapshot`.

**Estimated scope:** S — `ShowroomEditorPage.jsx`, `EditorErrorBanner`

---

### Checkpoint: After Phase 4

- [ ] Fault-injection tests: no duplicate Product on retry; no snapshot reference to local ID
- [ ] Human review before Phase 5

---

## Phase 5 — Performance Hardening

### Task 5.1 — Command coalescing for high-frequency edits

Slider/transform drag accumulates one undo entry per gesture, not per pixel. Detect
continuous edits by comparing `commandType` and placement ID; merge into the last command.

**Estimated scope:** S — `frontend/src/stores/showroomV2EditorStore.js`

### Task 5.2 — Undo history cap at 50 commands

After each `runCommand`, trim `undoStack` to the last 50 entries.

**Estimated scope:** XS — `showroomV2EditorStore.js`

### Task 5.3 — Performance profiling gate

Measure: editor render, search/sort, selection change, transform end, remove-all + undo at
50, 200, and 500 placements. Memoize sorted/filtered placement rows if the list is the
bottleneck. Do not virtualize until profiling confirms it is needed.

**Estimated scope:** M — `ProductPanel.jsx` (memoized selectors)

---

### Checkpoint: After Phase 5 (Final)

- [ ] All tests pass — unit, integration, Playwright
- [ ] Performance targets met at 200 placements: selection < 100 ms, sort/filter < 150 ms
- [ ] No unbounded memory growth after repeated local file add/remove
- [ ] Ready for production review

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Selection refactor breaks existing Playwright E2E | High | Run full E2E after Task 0.3 before merging |
| IndexedDB quota exceeded for large GLBs | Medium | Enforce `maxBytesByKind.MODEL` client-side before persisting |
| Promotion saga leaves orphaned Assets on failure | Medium | Partial success policy: keep successful promotions, block snapshot |
| Floor clamp incorrect for models with unusual origins | Medium | Unit-test matrix with centered/offset/negative/empty Box3; manual QA |
| Performance cap exceeded at 500 placements | Low | Gate added in Phase 5; virtualization deferred until profiling needed |

---

## Open Questions (requires PO confirmation before Phase 3+)

1. Infinite Studio fallback change: does `100→50` affect any live showroom that never explicitly stored a radius? (Recommendation: only affects showrooms without explicit values — proceed)
2. Can a showroom draft save while referencing a DRAFT Product? (Recommendation: yes; publish blocked)
3. Is same-browser reload recovery sufficient for imported files, or is cross-device required?
4. Should `Ctrl/Cmd+D` quick-duplicate bypass confirmation? (Recommendation: yes, show Undo toast)
5. Is camera look sensitivity a real visitor requirement? (If no, do not add `lookSensitivity`)
6. Do any supported use cases intentionally place products below the floor?
