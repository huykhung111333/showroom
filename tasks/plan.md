# Viewer UX Improvements — Sprint Plan

**Created:** 2026-06-14
**Branch:** codex/showroom-v2-three-editor
**Spec:** SPEC.md

---

## Scope

Four independent UI improvements to the V2 FPS viewer.
No DB migrations. No API changes. No new npm packages.

## Dependency Graph

```
Task 1 (crosshair)          — independent
Task 2 (3D hover outline)   — independent
Task 3 (modal layout/cursor)— independent
Task 4 (compact loading)    — depends on Task 3 (modal layout must be correct first)
```

Execute in order 1 → 2 → 3 → 4.

---

## Task 1 — Crosshair visibility upgrade

### Problem
Default crosshair dot is 4 × 4 px — invisible at typical monitor distances.
No strong visual feedback when aiming at an interactive product.

### Design
- `frontend/src/index.css` — `.v2-crosshair` section (line ~3718)
  - Container: `20px × 20px` → `32px × 32px`
  - `.v2-crosshair::before` dot: `4px` → `8px`
  - Add `.v2-crosshair--active::after` ring: `12px` diameter, blue `#3b82f6`,
    pulsing animation `v2-crosshair-ring-pulse` (0 → 1 → 0 opacity, scale 1 → 1.4)
  - Keep existing: `.v2-crosshair::before` (dot fades out on active),
    `.v2-crosshair span` (lines appear on active), `opacity: 0` default on spans

### Acceptance criteria
- `npm run lint` — 0 errors
- `npm run build` — pass
- `node --test tests/viewerStyles.test.js` — all pass

### Commit
```
feat(viewer): larger crosshair dot and active ring pulse (Task UX-1)
```

---

## Task 2 — Product 3D hover highlight

### Problem
When the crosshair aims at a product, only a flat floor ring appears (barely visible,
no depth perception). No 3D visual that "frames" the product.

### Design
- `frontend/src/showroom-v2/ShowroomV2Scene.jsx`
  - Add `Edges` to the `@react-three/drei` import
  - In `PlacedProduct`, split the current combined ring condition:
    - Keep ring for **editor + selected**: `isEditor && isSelected`
    - Add **3D box outline** for **viewer + hovered**: `!isEditor && isHovered`
    - Box: invisible `<mesh>` with `<boxGeometry args={[1.2, 1.8, 1.2]} />` at
      `position={[0, 0.9, 0]}`, plus `<Edges color="#3b82f6" opacity={0.85} transparent />`
    - Remove ring for viewer hover (replaced by box)

### Acceptance criteria
- `npm run lint` — 0 errors
- `npm run build` — pass

### Commit
```
feat(viewer): 3D wireframe outline on product hover in viewer mode (Task UX-2)
```

---

## Task 3 — Modal layout, cursor, and scrollbar fix

### Problem
- `.v2-modal-content` max-width 960 px is narrow; `overflow-y: auto` shows a scrollbar.
- After pointer lock releases, the cursor may not be usable (no explicit cursor reset).
- Body scroll is not locked while modal is open — page can scroll behind overlay.

### Design
**`frontend/src/index.css`** (line ~4157):
```css
.v2-modal-content {
  max-width: min(1200px, 95vw);
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;        /* was overflow-y: auto */
  margin: 0 auto;
}

.v2-modal-overlay {
  cursor: default;         /* add — ensures cursor is visible */
}
```

**`frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`**:
- Add `useEffect` that on mount sets `document.body.style.overflow = 'hidden'`
  and on unmount restores `document.body.style.overflow = ''`.

### Acceptance criteria
- `npm run lint` — 0 errors
- `npm run build` — pass

### Commit
```
fix(viewer): widen modal, remove scrollbar, lock body scroll, reset cursor (Task UX-3)
```

---

## Task 4 — Compact loading indicator inside modal

### Problem
`ShowroomLoadingOverlay` uses `position: fixed; inset: 0` and covers the entire viewport
while the V1 product viewer loads inside the modal. The full-screen dark loading animation
is jarring and contextually wrong for an in-modal experience.

### Design
**`frontend/src/ui/ShowroomLoadingOverlay.jsx`**:
- Accept `compact` boolean prop (default `false`).
- When `compact === true`:
  - Return `<div className="showroom-loading-overlay showroom-loading-overlay--compact">` with only a thin 3 px progress bar at the top edge.
  - Fades out after load via same `HIDE_DELAY_MS` logic.

**`frontend/src/App.jsx`**:
- Accept `inModal` prop.
- Pass `compact={!!inModal}` to `<ShowroomLoadingOverlay>`.

**`frontend/src/ShowroomBootstrap.jsx`**:
- Accept `inModal` prop.
- Pass `inModal={inModal}` to `<App>`.

**`frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`**:
- Pass `inModal={true}` to `<ShowroomBootstrap>`.

**`frontend/src/index.css`**:
```css
.showroom-loading-overlay--compact {
  position: absolute;
  inset: 0;
  z-index: 10;
  background: rgba(13, 17, 23, 0.88);
  /* No flex/grid center — progress bar is at top */
}

.showroom-loading-overlay--compact .showroom-loading-bar-compact {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  background: #22d3ee;
  transform-origin: left center;
  transition: transform 220ms ease-out;
}
```
- `.showroom-app` inside modal context needs `position: relative; height: 100%` so the
  `position: absolute` compact overlay is scoped to the modal content area.
  Add a `.v2-modal-content .showroom-app` override rule.

### Acceptance criteria
- `npm run lint` — 0 errors
- `npm run build` — pass
- `node --test tests/viewerStyles.test.js` — all pass (`.showroom-loading-overlay` still exists)

### Commit
```
feat(viewer): compact progress bar in modal instead of full-screen loading overlay (Task UX-4)
```

---

## Task 5 — Floor grid overlay

### Problem
The bounded-room floor and wall bottoms share the same depth value, causing visible
z-fighting, and the flat floor provides little visual scale reference.

### Design
- Add a subtle bounded `<Grid>` 1 mm above the floor in `BlankRoom`.
- Use 1 m cells, 5 m sections, and fade near room edges.
- Keep infinite studio behavior unchanged.

### Commit
```
feat(viewer): subtle floor grid overlay to fix z-fighting and aid depth perception (Task UX-5)
```

---

## Task 6 — Disable movement while product modal is open

### Problem
Pointer lock can be reacquired from modal interactions and held WASD state can cause
camera drift while the modal is open.

### Design
- Add an `enabled` option to `useKeyboardMovement` and reset movement when disabled.
- Disable movement and unmount `PointerLockControls` while a product modal is open.

### Commit
```
fix(viewer): disable WASD and pointer lock while product modal is open (Task UX-6)
```

---

## Final Checkpoint

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] `cd frontend && node --test tests/viewerStyles.test.js` — all pass
- [ ] `cd frontend && node --test tests/viewerStore.test.js` — all pass

---

## Files Changed Summary

| Task | New files | Modified files |
|---|---|---|
| 1 | — | `frontend/src/index.css` |
| 2 | — | `frontend/src/showroom-v2/ShowroomV2Scene.jsx` |
| 3 | — | `frontend/src/index.css`, `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx` |
| 4 | — | `frontend/src/ui/ShowroomLoadingOverlay.jsx`, `frontend/src/App.jsx`, `frontend/src/ShowroomBootstrap.jsx`, `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`, `frontend/src/index.css` |
| 5 | — | `frontend/src/showroom-v2/ShowroomV2Scene.jsx` |
| 6 | — | `frontend/src/hooks/useKeyboardMovement.js`, `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx` |
