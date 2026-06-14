# Spec: Showroom V2 Viewer UX Improvements

**Created:** 2026-06-14
**Branch:** codex/showroom-v2-three-editor

## Background

User testing of the V2 FPS viewer revealed four usability issues:

1. Movement speed is too fast (5 units/s hardcoded, no admin control).
2. Crosshair dot is too small (4 px) and there is no 3D highlight when aiming at a product.
3. The product detail modal is too narrow, triggers a vertical scrollbar, and the cursor
   does not become freely usable immediately after the modal opens (pointer-lock
   residue causes body scroll to stay locked).
4. The full-screen loading overlay (`ShowroomLoadingOverlay`) renders inside the modal,
   taking over the entire viewport during asset load — wrong visual context.

This spec covers Issues 2–4. Issue 1 (admin-configurable walk speed) requires a DB
migration and is deferred to the next sprint.

---

## Tasks

### Task 1 — Crosshair visibility upgrade

**Files:** `frontend/src/index.css`

**Requirements:**
- Default state: center dot is **8 × 8 px** (was 4 × 4 px), white, 0.85 opacity.
- Active state (aiming at a product, `.v2-crosshair--active`):
  - Dot fades out (as before).
  - Crosshair lines appear (as before).
  - A pulsing outer ring (12 px diameter, blue accent, `@keyframes v2-crosshair-ring-pulse`)
    fades in around the dot area to reinforce "interactive target found."
- Container size stays at 32 × 32 px (was 20 × 20 px) to accommodate the ring.
- All existing viewerStyles tests must still pass:
  - `.v2-crosshair::before` pseudo-element must exist.
  - `.v2-crosshair span` must have `opacity: 0` in default state.

**Acceptance criteria:**
- `cd frontend && npm run lint` — 0 errors.
- `cd frontend && npm run build` — pass.
- `cd frontend && node --test tests/viewerStyles.test.js` — all pass.

---

### Task 2 — Product 3D hover highlight (viewer mode)

**Files:** `frontend/src/showroom-v2/ShowroomV2Scene.jsx`

**Requirements:**
- In **editor mode** (`isEditor === true`): keep the existing flat floor ring for `isSelected`
  (unchanged — editor UX must not regress).
- In **editor mode**: hovering a product shows no additional ring (editor hover is
  indicated by cursor change only, which is already handled elsewhere).
- In **viewer mode** (`isEditor === false`): when a product is hovered (`isHovered === true`),
  render a **3D wireframe box outline** around the placement position instead of the flat ring.
  - Box dimensions: `1.2 m × 1.8 m × 1.2 m` (W × H × D), centred at `[0, 0.9, 0]` relative
    to the placement group origin (0.9 m = half height above floor).
  - Use drei `<Edges>` component on an invisible `<mesh>` with `<boxGeometry>` to render
    the outline cleanly.
  - Outline color: `#3b82f6` (blue accent), opacity `0.85`.
  - The flat floor ring is suppressed in viewer hover (only used for editor selection).

**Acceptance criteria:**
- `cd frontend && npm run lint` — 0 errors.
- `cd frontend && npm run build` — pass.

---

### Task 3 — Modal layout, cursor, and scrollbar fix

**Files:** `frontend/src/index.css`, `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`

**Requirements:**
- `.v2-modal-content` layout:
  - `max-width: min(1200px, 95vw)` (was 960 px).
  - `max-height: 92vh` (was 90 vh).
  - `display: flex; flex-direction: column; overflow: hidden` (was `overflow-y: auto`).
  - Inner content (`ShowroomBootstrap`) should stretch to fill the remaining height.
- Body scroll lock: `ProductModalOverlay` adds `document.body.style.overflow = 'hidden'`
  when mounted and restores it (`''`) on unmount — prevents page scroll bleeding while
  the modal is open.
- Cursor: `.v2-modal-overlay` gets `cursor: default` so the cursor is immediately
  visible and usable regardless of pointer-lock state at the moment of modal open.

**Acceptance criteria:**
- `cd frontend && npm run lint` — 0 errors.
- `cd frontend && npm run build` — pass.

---

### Task 4 — Compact loading indicator inside modal

**Files:**
- `frontend/src/ui/ShowroomLoadingOverlay.jsx`
- `frontend/src/App.jsx`
- `frontend/src/ShowroomBootstrap.jsx`
- `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`
- `frontend/src/index.css`

**Requirements:**
- `ShowroomLoadingOverlay` accepts a new `compact` boolean prop (default `false`).
  - `compact === false` (default): existing full-screen overlay — unchanged.
  - `compact === true`: renders as `position: absolute; inset: 0` dark overlay
    (contained within the nearest positioned ancestor = `.v2-modal-content`) with a
    3 px progress bar at the very top of the content area. No large title text.
    Fades out after load completes (same `HIDE_DELAY_MS = 300` logic).
- Thread the prop:
  - `ProductModalOverlay` passes `inModal={true}` to `ShowroomBootstrap`.
  - `ShowroomBootstrap` accepts `inModal` and passes it to `<App inModal={inModal} />`.
  - `App` accepts `inModal` and passes `compact={inModal}` to `<ShowroomLoadingOverlay>`.
- CSS class `.showroom-loading-overlay--compact` added to index.css (separate from the
  default overlay styles so existing rules do not change).
- Existing `.showroom-loading-overlay` rule must still exist (viewerStyles test assertion).

**Acceptance criteria:**
- `cd frontend && npm run lint` — 0 errors.
- `cd frontend && npm run build` — pass.
- `cd frontend && node --test tests/viewerStyles.test.js` — all pass.

---

## Out of scope

- Admin-configurable walk speed (`walkSpeed` field on Showroom model) — requires DB
  migration, API changes, and editor UI. Deferred to next sprint.
- Auto-sizing the hover outline box from model bounds — deferred; fixed 1.2×1.8×1.2 m
  box is acceptable for the MVP.

---

## Sprint 2 — Follow-up fixes (2026-06-15)

Reported after sprint 1 shipped. Root causes identified before coding.

### Task 5 — Floor grid overlay

**Files:** `frontend/src/showroom-v2/ShowroomV2Scene.jsx`

**Root cause:** The floor `planeGeometry` at y=0 and the box wall bottom faces at y=0
share the same depth value → GPU z-fighting produces visible banding bands when the
camera tilts down. Additionally the large flat floor has no visual reference for scale
or depth.

**Requirements:**
- Add `<Grid>` (from `@react-three/drei`) to `BlankRoom` at `position={[0, 0.001, 0]}`
  (1 mm above floor, avoids z-fighting without moving floor geometry).
- Grid covers full floor area: `args={[width, depth]}`.
- Cell size: 1 m; section size: 5 m.
- Subtle colors: cells `#b0b0b0`, sections `#888888`; line thickness 0.3 / 0.6.
- `fadeDistance={18}` and `fadeStrength={1}` so the grid fades at room edges.
- `infiniteGrid={false}` (contained to room bounds).
- Only inside `BlankRoom` (BOUNDED_ROOM space type). Infinite studio keeps its fog.

**Acceptance criteria:**
- `npm run lint` — 0 errors.
- `npm run build` — pass.

---

### Task 6 — Disable pointer lock and WASD while modal is open

**Files:** `frontend/src/hooks/useKeyboardMovement.js`,
`frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`

**Root cause A — PointerLockControls re-locks:**
`PointerLockControls` is mounted unconditionally inside `ViewerScene`. When the modal
opens and the user clicks inside it (e.g. drag-then-release on a 3D orbit), the click
event bubbles to the canvas which re-requests pointer lock. Pointer lock then captures
the cursor again while the modal is still visible.

**Root cause B — WASD state gets stuck:**
`useKeyboardMovement` always listens for keydown/keyup on `window`. When the modal
opens, `openProductModal` calls `exitPointerLock()` synchronously, but a WASD key held
at that moment never fires its keyup event (the new focus state absorbs it). The
movement state remains `{ forward: true }` even after the modal is open, causing
invisible camera drift.

**Requirements:**
- `useKeyboardMovement.js`: Accept `{ enabled = true }` option (default true, backward
  compatible). When `enabled` flips to `false`: immediately reset movement state to all
  false, remove event listeners. When it flips back to `true`: re-add listeners.
- `ShowroomV2Viewer.jsx` — `FpsMovement`: Read `activePlacementId` from the viewer
  store (`useShowroomV2ViewerStore`). Pass `enabled={activePlacementId === null}` to
  `useKeyboardMovement`.
- `ShowroomV2Viewer.jsx` — `ViewerScene`: Read `activePlacementId` from the viewer
  store. Conditionally render `PointerLockControls` only when `activePlacementId === null`.

**Acceptance criteria:**
- `npm run lint` — 0 errors.
- `npm run build` — pass.
- `node --test tests/viewerStore.test.js` — all pass (store is unchanged).
- Manual: opening the product modal → cursor is immediately free, no re-lock on drag.
- Manual: WASD after modal close → no phantom movement until user re-clicks to lock.

---

## Dependency graph (sprint 2)

```
Task 5  — independent
Task 6  — independent
```

Execute in order: 5 → 6.

---

## Verification (full gate — sprint 2)

```powershell
cd frontend
npm run lint
npm run build
node --test tests/viewerStyles.test.js
node --test tests/viewerStore.test.js
```
