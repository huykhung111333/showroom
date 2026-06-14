# Viewer UX Improvements — Task List

**Branch:** codex/showroom-v2-three-editor
**Plan:** tasks/plan.md
**Spec:** SPEC.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1 — Crosshair visibility upgrade

- [x] `frontend/src/index.css`: resize `.v2-crosshair` container 20→32 px
- [x] `frontend/src/index.css`: resize `.v2-crosshair::before` dot 4→8 px
- [x] `frontend/src/index.css`: add `.v2-crosshair--active::after` ring (12 px, blue, `v2-crosshair-ring-pulse` animation)
- [x] `frontend/src/index.css`: add `@keyframes v2-crosshair-ring-pulse`
- [x] Verify: `node --test tests/viewerStyles.test.js` — all pass
- [x] Verify: `npm run lint && npm run build` — pass
- [x] Commit: `feat(viewer): larger crosshair dot and active ring pulse (Task UX-1)`

---

## Task 2 — Product 3D hover highlight

- [x] `frontend/src/showroom-v2/ShowroomV2Scene.jsx`: add `Edges` to drei imports
- [x] `frontend/src/showroom-v2/ShowroomV2Scene.jsx`: change ring condition to `isEditor && isSelected` only
- [x] `frontend/src/showroom-v2/ShowroomV2Scene.jsx`: add `!isEditor && isHovered` 3D box wireframe using `<Edges>`
- [x] Verify: `npm run lint && npm run build` — pass
- [x] Commit: `feat(viewer): 3D wireframe outline on product hover in viewer mode (Task UX-2)`

---

## Task 3 — Modal layout, cursor, and scrollbar fix

- [x] `frontend/src/index.css`: `.v2-modal-content` — `max-width: min(1200px, 95vw)`, `max-height: 92vh`, `display: flex; flex-direction: column; overflow: hidden`
- [x] `frontend/src/index.css`: `.v2-modal-overlay` — add `cursor: default`
- [x] `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`: `useEffect` to lock body scroll on mount / restore on unmount
- [x] `frontend/src/index.css`: scoped `.v2-modal-content .showroom-app` fill rule
- [x] Verify: `npm run lint && npm run build` — pass
- [x] Commit: `fix(viewer): widen modal, remove scrollbar, lock body scroll, reset cursor (Task UX-3)`

---

## Task 4 — Compact loading indicator inside modal

- [x] `frontend/src/ui/ShowroomLoadingOverlay.jsx`: add `compact` prop; render thin progress bar when compact
- [x] `frontend/src/App.jsx`: accept `inModal` prop; pass `compact={inModal}` to ShowroomLoadingOverlay
- [x] `frontend/src/ShowroomBootstrap.jsx`: accept `inModal` prop; pass to `<App>`
- [x] `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx`: pass `inModal={true}` to `<ShowroomBootstrap>`
- [x] `frontend/src/index.css`: add `.showroom-loading-overlay--compact` + `.showroom-loading-bar-compact` styles
- [x] `frontend/src/index.css`: add `.v2-modal-content .showroom-app` scoping rule
- [x] Verify: `node --test tests/viewerStyles.test.js` — all pass
- [x] Verify: `npm run lint && npm run build` — pass
- [x] Commit: `feat(viewer): compact progress bar in modal instead of full-screen loading overlay (Task UX-4)`

---

## Task 5 — Floor grid overlay

- [x] `frontend/src/showroom-v2/ShowroomV2Scene.jsx`: add subtle bounded-room floor grid above the floor
- [x] Verify: `npm run lint && npm run build` — pass
- [x] Commit: `feat(viewer): subtle floor grid overlay to fix z-fighting and aid depth perception (Task UX-5)`

---

## Task 6 — Disable movement while product modal is open

- [x] `frontend/src/hooks/useKeyboardMovement.js`: add `enabled` option and reset movement when disabled
- [x] `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`: disable WASD and unmount pointer lock controls while modal is open
- [x] Verify: `npm run lint && npm run build` — pass
- [x] Verify: `node --test tests/viewerStore.test.js` — all pass
- [x] Commit: `fix(viewer): disable WASD and pointer lock while product modal is open (Task UX-6)`

---

## Final Checkpoint

- [x] `cd frontend && npm run lint` — 0 errors
- [x] `cd frontend && npm run build` — pass
- [x] `cd frontend && node --test tests/viewerStyles.test.js` — 11/11 pass
- [x] `cd frontend && node --test tests/viewerStore.test.js` — 8/8 pass
