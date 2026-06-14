# Phase 6 Final — Task List

**Branch:** codex/showroom-v2-three-editor  
**Plan:** tasks/plan.md  
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 0 — CSS foundations for V2 viewer HUD (PREREQUISITE)
- [ ] Append `/* Showroom V2 Viewer */` section to `frontend/src/index.css`
- [ ] Define `.v2-viewer-shell` (full viewport, position relative)
- [ ] Define `.v2-viewer-status` and `.v2-viewer-status--error` (centered loading/error)
- [ ] Define `.v2-crosshair` and `.v2-crosshair--active` (center-screen FPS sight)
- [ ] Define `.v2-hover-label` and `.v2-hover-hint` (product label above crosshair)
- [ ] Define `.v2-enter-hint` and `.v2-hint-keys` (first-time entry overlay)
- [ ] Define `.v2-collision-btn` and `.v2-collision-btn--on` (bottom-right toggle)
- [ ] Define `.v2-mobile-guard` and `.v2-mobile-back` (full-screen mobile fallback)
- [ ] Define `.v2-modal-overlay`, `.v2-modal-content`, `.v2-modal-close`, `.v2-modal-loading`
- [ ] Define `.v2-draft-actions` (missing from editor draft banner)
- [ ] Define `.v2-panel-warning`, `.v2-scene`, `.v2-spawn-actions`, `.v2-spawn-select-btn`
- [ ] Define `.v2-color-field`, `.v2-color-wrap`, `.v2-thumbnail-preview`
- [ ] Verify: `npm run lint` passes, `npm run build` passes
- [ ] Commit: `style(viewer): add missing CSS for V2 viewer HUD and modal overlay`

---

## Task 1 — BUG-012: Pointer lock re-acquisition prompt (P0)
- [ ] `showroomV2ViewerStore.js`: add `needsRelockPrompt: false` to initial state
- [ ] `showroomV2ViewerStore.js`: `init()` resets `needsRelockPrompt: false`
- [ ] `showroomV2ViewerStore.js`: `closeProductModal()` sets `needsRelockPrompt: true`
- [ ] `showroomV2ViewerStore.js`: add `setRelockPrompt(v)` action
- [ ] `ShowroomV2Viewer.jsx`: pass `needsRelockPrompt` from store to `ViewerHud`
- [ ] `ShowroomV2Viewer.jsx`: `onLock` callback calls `setRelockPrompt(false)`
- [ ] `ShowroomV2Viewer.jsx`: `ViewerHud` renders `.v2-relock-hint` when `needsRelockPrompt && !isLocked`
- [ ] `ShowroomV2Viewer.jsx`: `.v2-enter-hint` only shown when `!needsRelockPrompt && !isLocked`
- [ ] `frontend/src/index.css`: add `.v2-relock-hint` style (distinct from enter hint)
- [ ] Create `frontend/tests/viewerStore.test.js`: unit test store transitions
  - [ ] `closeProductModal` sets `needsRelockPrompt: true`
  - [ ] `init()` resets `needsRelockPrompt: false`
  - [ ] `setRelockPrompt(false)` clears flag
- [ ] Verify: `npm run lint`, `npm run build`, `node --test tests/viewerStore.test.js`
- [ ] Commit: `fix(viewer): BUG-012 re-lock prompt after product modal close`

---

## Task 2 — Share button in HUD (P1)
- [ ] `ShowroomV2Viewer.jsx`: add `ShareButton` component with `useState(copied)`
- [ ] `ShareButton`: `navigator.clipboard.writeText(window.location.href)` on click
- [ ] `ShareButton`: show `.v2-copy-toast` for 2s on success
- [ ] `ShareButton`: try/catch for clipboard API unavailability
- [ ] `ShowroomV2Viewer.jsx`: render `<ShareButton />` inside `v2-viewer-shell` (not gated on isLocked)
- [ ] `frontend/src/index.css`: add `.v2-share-btn` (top-right corner)
- [ ] `frontend/src/index.css`: add `.v2-copy-toast` (toast notification)
- [ ] Verify: `npm run lint`, `npm run build`
- [ ] Commit: `feat(viewer): share button in HUD copies showroom URL to clipboard`

---

## Task 3 — Dynamic OG/social metadata (P1)
- [ ] `ShowroomV2Viewer.jsx`: add `useEffect` that runs when `showroom` is set
- [ ] Effect sets `document.title` to `${showroom.name} — FORM / SPACE Showroom`
- [ ] Effect injects `og:title`, `og:description`, `og:type`, `og:url` meta tags
- [ ] Effect injects `og:image` only when `showroom.thumbnailUrl` is non-null
- [ ] Effect cleanup: restores `document.title` and removes injected meta elements
- [ ] Guard against duplicate meta tags (check before createElement)
- [ ] Verify: `npm run lint`, `npm run build`
- [ ] Manual verify: open `/showrooms/:id` in browser, check `document.title` and `document.querySelector('meta[property="og:image"]').content`
- [ ] Commit: `feat(viewer): inject dynamic OG/social metadata from showroom data`

---

## Checkpoint A
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass (960KB warning acceptable)
- [ ] Proceed to Task 4 only if both pass

---

## Task 4 — Public viewer Playwright E2E smoke spec (P1)
- [ ] Create `frontend/tests/showroom-v2-viewer.spec.js`
- [ ] `beforeAll`: POST + PATCH publish a test showroom, record ID
- [ ] `afterAll`: DELETE test showroom
- [ ] Test 1: published showroom loads → enter hint visible, collision btn visible, share btn visible, no errors
- [ ] Test 2: nonexistent showroom → error state visible
- [ ] Test 3: empty showroom (no placements) → `.v2-empty-hint` visible
- [ ] Add comment: pointer lock not testable in headless (acknowledged)
- [ ] `frontend/package.json`: add `showroom-v2-viewer.spec.js` to `test:e2e:ci`
- [ ] Verify: `cd frontend && npm run test:e2e:ci` — all tests pass
- [ ] Commit: `test(viewer): Playwright E2E smoke spec for public /showrooms/:id route`

---

## Task 5 — Empty showroom state BUG-021 (P2)
- [ ] `ShowroomV2Viewer.jsx`: add `.v2-empty-hint` overlay when `!isLocked && placements.length === 0 && !activePlacement`
- [ ] Overlay text: "This showroom is currently empty."
- [ ] Overlay includes back link to `/showrooms`
- [ ] `frontend/src/index.css`: add `.v2-empty-hint`
- [ ] Verify: Task 4 Test 3 covers this behavior
- [ ] Verify: `npm run lint`, `npm run build`
- [ ] Commit: `fix(viewer): BUG-021 empty showroom state with back link`

---

## Final Checkpoint
- [ ] `npm run release:verify` from repo root — all steps pass
- [ ] Update `docs/AI_TODO.md`:
  - Mark BUG-012 as done
  - Mark BUG-021 as done
  - Mark Share button as done
  - Mark OG metadata as done
  - Update Phase 6 remaining section
- [ ] Update `docs/SHOWROOM_V2_IMPLEMENTATION_STATUS.md` with Phase 6 Final completion table
