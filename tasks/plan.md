# Phase 6 Final — Visitor Experience Closure

**Created:** 2026-06-14  
**Branch:** codex/showroom-v2-three-editor  
**Baseline:** Phase 5 complete, release gate 28/28 pass  
**Scope:** Frontend-only. No backend changes. No new npm packages. No DB migrations.

---

## Dependency Graph

```
Task 0 (CSS foundations)
  └─► Task 1 (BUG-012 re-lock prompt)  — uses .v2-relock-hint
  └─► Task 2 (Share button)            — uses .v2-share-btn, .v2-copy-toast
  └─► Task 5 (Empty state)             — uses .v2-empty-hint
        └─► Task 3 (OG metadata)       — no CSS dependency, no code dependency
        └─► Task 4 (E2E public viewer) — depends on Tasks 0+1+2+5 being complete
                                         so E2E can assert all visual elements
Checkpoint after Task 4 → npm run release:verify
```

All tasks are **vertical slices**: each delivers one complete, testable behavior
from store/logic → component → CSS → test. No horizontal layers (e.g. "all CSS
first" separately from all logic).

---

## Task 0 — Add missing CSS for V2 viewer HUD and editor components

**Why first:** 26 CSS classes are referenced in JSX but not defined in
`frontend/src/index.css`. The viewer HUD (crosshair, hover label, enter hint,
collision button, mobile guard, modal overlay) renders as unstyled HTML on a
3D canvas background. This is a pre-existing visual regression that blocks
meaningful verification of all subsequent tasks.

**Audit of missing classes** (confirmed via `node` scan of all JSX vs index.css):
```
v2-collision, v2-collision-btn, v2-collision-btn--on,
v2-color-field, v2-color-wrap,
v2-crosshair, v2-crosshair--active,
v2-draft-actions,
v2-enter-hint, v2-hint-keys,
v2-hover-hint, v2-hover-label,
v2-mobile-back, v2-mobile-guard,
v2-modal-close, v2-modal-content, v2-modal-loading, v2-modal-overlay,
v2-panel-warning,
v2-scene,
v2-spawn-actions, v2-spawn-select-btn,
v2-thumbnail-preview,
v2-viewer-shell, v2-viewer-status, v2-viewer-status--error
```

**Files to change:**
- `frontend/src/index.css` — append a new `/* Showroom V2 Viewer */` section

**Design constraints:**
- All viewer HUD elements must render over the full-screen Canvas (position:fixed or absolute with high z-index)
- Dark semi-transparent backgrounds for readability over 3D scene
- Consistent with existing `--v2-*` tokens already defined in index.css
- Modal overlay must be full-screen, above canvas
- Mobile guard must be full-screen with centered content

**Acceptance criteria:**
- [ ] `v2-viewer-shell` fills viewport, position relative, clips overflow
- [ ] `v2-viewer-status` (loading/error) centers text in viewport
- [ ] `v2-crosshair` renders as 2 perpendicular lines at center screen, pointer-events none
- [ ] `v2-crosshair--active` changes color to accent to indicate interactive product
- [ ] `v2-hover-label` positioned above crosshair, dark bg, readable text
- [ ] `v2-enter-hint` centered in lower half, semi-transparent
- [ ] `v2-collision-btn` positioned bottom-right, clearly readable
- [ ] `v2-mobile-guard` full-screen, centered content, readable
- [ ] `v2-modal-overlay` full-screen dark backdrop above canvas
- [ ] `v2-modal-content` centered card, max-width 960px, scrollable
- [ ] `v2-modal-close` positioned top-right inside modal

**Verification:**
```powershell
cd frontend && npm run lint   # 0 errors
cd frontend && npm run build  # pass
```
No E2E required for this task (CSS-only, visual regression requires GPU).

**Commit message:** `style(viewer): add missing CSS for V2 viewer HUD and modal overlay`

---

## Task 1 — BUG-012: Pointer lock re-acquisition prompt after modal close

**Gap:** `closeProductModal()` in `showroomV2ViewerStore.js:53` only sets
`activePlacementId: null`. `ViewerHud` has no state to distinguish "initial
enter" vs "just closed a modal" — the user sees the generic enter hint with
no indication they were already inside the showroom. Browser security prevents
programmatic re-lock without a fresh user gesture.

**Files to change:**
- `frontend/src/stores/showroomV2ViewerStore.js`
- `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`
- `frontend/src/index.css` (`.v2-relock-hint` class)

**Logic:**
```
Store:
  + needsRelockPrompt: false (initial state)
  + init(): reset needsRelockPrompt = false
  + closeProductModal(): set { activePlacementId: null, needsRelockPrompt: true }
  
ViewerScene:
  + onLock callback: clear needsRelockPrompt via store action setRelockPrompt(false)
  
Store:
  + setRelockPrompt(v): set { needsRelockPrompt: v }

ViewerHud (receives needsRelockPrompt + isLocked):
  Render priority:
    if !isLocked && needsRelockPrompt  → .v2-relock-hint  (NEW, distinct style)
    elif !isLocked && !needsRelockPrompt → .v2-enter-hint  (existing, first-time)
    (when isLocked: show crosshair + hover label)
```

**ViewerHud signature change:**
`ViewerHud({ isLocked, hoveredPlacement, collisionEnabled, onToggleCollision,
             needsRelockPrompt })`

**Relock hint text:** `"Click to continue exploring"` with smaller sub-text
`"You closed a product — click the viewport to re-enter first-person mode"`

**CSS:** `.v2-relock-hint` — same position as `.v2-enter-hint` but distinct
border/accent color to communicate "return" vs "first entry".

**Acceptance criteria:**
- [ ] Visitor opens product modal → modal overlays canvas
- [ ] Visitor closes modal (X button or Escape) → canvas visible, `.v2-relock-hint` overlay appears
- [ ] `.v2-enter-hint` is NOT shown (needsRelockPrompt distinguishes the two states)
- [ ] Visitor clicks viewport → pointer lock acquired → relock hint disappears → crosshair visible
- [ ] On fresh page load (needsRelockPrompt=false, !isLocked) → only `.v2-enter-hint` shown
- [ ] `init()` resets needsRelockPrompt so refreshing the page shows enter hint, not relock hint
- [ ] Store transitions testable without browser: unit test in `frontend/tests/`

**Verification:**
```powershell
cd frontend && npm run lint
cd frontend && npm run build
cd frontend && node --test tests/viewerStore.test.js  # new unit test
```

**Commit message:** `fix(viewer): BUG-012 re-lock prompt after product modal close`

---

## Task 2 — Share button in HUD

**Gap:** `ViewerHud` has no share button. `SHOWROOM_V2_REQUIREMENTS.md` specifies:
"Nút Share trong HUD → copy URL vào clipboard. URL không lưu camera position."

**Files to change:**
- `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`
- `frontend/src/index.css` (`.v2-share-btn`, `.v2-copy-toast`)

**Logic:**
```jsx
// Inside ViewerHud (or sibling component)
function ShareButton() {
  const [copied, setCopied] = useState(false);
  function handleShare() {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }
  return (
    <>
      <button type="button" className="v2-share-btn" onClick={handleShare}
              title="Copy link to clipboard">
        Share
      </button>
      {copied && <div className="v2-copy-toast" role="status">Link copied!</div>}
    </>
  );
}
```

**Placement:** top-right corner of the viewer shell, always visible (not gated
on `isLocked`). Does NOT disappear when pointer lock is active.

**URL:** `window.location.href` — canonical showroom URL without camera state.

**CSS:** `.v2-share-btn` — small button, top-right, semi-transparent dark bg.
`.v2-copy-toast` — appears above/below button, auto-dismiss after 2s.

**Acceptance criteria:**
- [ ] Share button visible on page load (before pointer lock)
- [ ] Share button visible while pointer-locked (stays in corner)
- [ ] Click copies `window.location.href` to clipboard
- [ ] Toast "Link copied!" appears for ~2 seconds then disappears
- [ ] No crash if `navigator.clipboard` unavailable (wrap in try/catch)
- [ ] Button does NOT acquire pointer lock (click must not trigger canvas pointer lock)

**Verification:**
```powershell
cd frontend && npm run lint
cd frontend && npm run build
```

**Commit message:** `feat(viewer): share button in HUD copies showroom URL to clipboard`

---

## Task 3 — Dynamic OG/social metadata injection

**Gap:** `frontend/index.html` has only `<title>FORM / SPACE Showroom</title>`.
`thumbnailUrl` is available in the API response but never injected into `<head>`.
Social link previews (Slack, Discord, iMessage) fail to show the showroom thumbnail.

**Files to change:**
- `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`

**Logic:** Inject after `init()` succeeds, cleanup on unmount.

```jsx
// In ShowroomV2Viewer, after loadState.loading becomes false:
useEffect(() => {
  if (!showroom) return;
  const prev = document.title;
  document.title = showroom.name
    ? `${showroom.name} — FORM / SPACE Showroom`
    : "FORM / SPACE Showroom";

  function setMeta(property, content) {
    let el = document.querySelector(`meta[property="${property}"]`);
    if (!el) {
      el = document.createElement("meta");
      el.setAttribute("property", property);
      document.head.appendChild(el);
    }
    el.setAttribute("content", content ?? "");
    return el;
  }
  const els = [
    setMeta("og:title", showroom.name ?? "FORM / SPACE Showroom"),
    setMeta("og:description", showroom.description ?? "Walk through a 3D product showroom"),
    setMeta("og:type", "website"),
    setMeta("og:url", window.location.href),
    ...(showroom.thumbnailUrl ? [setMeta("og:image", showroom.thumbnailUrl)] : []),
  ];

  return () => {
    document.title = prev;
    els.forEach((el) => el.remove());
  };
}, [showroom]);
```

**Placement:** In `ShowroomV2Viewer` component body, after `init` effect.
The existing `loadState` effect already sets `showroom` via store; this new
effect reads from the same store selector.

**Known limitation:** SPA-only — crawlers (Googlebot) executing JS will see
tags; link preview bots that do NOT execute JS (older Slack, some messengers)
will not. Document this in the commit message.

**Acceptance criteria:**
- [ ] After showroom loads, `document.title` contains the showroom name
- [ ] `meta[property="og:title"]` content = showroom name
- [ ] `meta[property="og:description"]` content is non-empty
- [ ] `meta[property="og:image"]` content = `showroom.thumbnailUrl` when present
- [ ] `meta[property="og:image"]` does NOT exist when `thumbnailUrl` is null
- [ ] On unmount/navigation away, `document.title` is restored and meta tags removed
- [ ] No duplicate meta tags if viewer remounts

**Verification:**
```powershell
cd frontend && npm run lint
cd frontend && npm run build
```
Meta injection confirmed via `document.querySelector` in browser devtools or
Playwright `page.evaluate`.

**Commit message:** `feat(viewer): inject dynamic OG/social metadata from showroom data`

---

## Checkpoint A — After Task 3

Before writing E2E, verify the three completed items build and lint cleanly:

```powershell
cd frontend && npm run lint   # 0 errors
cd frontend && npm run build  # pass (existing 960KB chunk warning acceptable)
```

If lint or build fails, stop and fix before Task 4.

---

## Task 4 — Public viewer Playwright E2E smoke spec

**Gap:** Zero E2E coverage for the `/showrooms/:id` public viewer route. Any
regression in `ShowroomV2Viewer.jsx`, `showroomV2ViewerStore.js`, or routing
is invisible to CI.

**Files to change:**
- `frontend/tests/showroom-v2-viewer.spec.js` (new file)
- `frontend/package.json` — add spec to `test:e2e:ci` pattern (mirrors how
  `showroom-v2-editor.spec.js` was added in release gate stabilization)

**Test structure:**
```
beforeAll:
  - publish a showroom via API (POST + PATCH publish)
  - record showroom.id for navigation and cleanup

Test 1: "published showroom loads and shows enter hint"
  - navigate to /showrooms/:id
  - assert: showroom name visible somewhere in document (title or heading)
  - assert: .v2-enter-hint visible (pointer not locked on page load)
  - assert: .v2-collision-btn visible
  - assert: .v2-share-btn visible (new Task 2)
  - assert: no console errors, no HTTP ≥ 400 responses

Test 2: "unpublished showroom returns 404 state"
  - navigate to /showrooms/nonexistent-id-00000
  - assert: error message visible (v2-viewer-status--error or text "not available")

Test 3: "viewer with no placements shows empty state"
  - the beforeAll showroom has no placements by default
  - assert: .v2-empty-hint visible OR assert text "empty" / "no products"

afterAll:
  - DELETE showroom via API
```

**Pointer lock note:** Playwright headless cannot acquire pointer lock — do NOT
attempt to test `v2-crosshair` appearing (requires lock). Comment this in spec.

**Acceptance criteria:**
- [ ] All 3 tests pass in `npm run test:e2e:ci`
- [ ] No pointer lock assertions (acknowledged headless limitation)
- [ ] Spec cleans up its test showroom in afterAll
- [ ] Console errors and failed HTTP responses tracked and asserted empty

**Verification:**
```powershell
cd frontend && npm run test:e2e:ci
```

**Commit message:** `test(viewer): Playwright E2E smoke spec for public /showrooms/:id route`

---

## Task 5 — Empty showroom state (BUG-021)

**Gap:** When `placements.length === 0`, `ShowroomV2Viewer.jsx` renders only the
Canvas with an empty room. No feedback to the visitor. Listed in implementation
status as BUG-021.

**Files to change:**
- `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`
- `frontend/src/index.css` (`.v2-empty-hint`)

**Logic:** Render inside `v2-viewer-shell` when `!isLocked && placements.length === 0`
and `!loadState.loading`. Distinct from enter hint and relock hint.

```jsx
{/* Empty showroom state */}
{!isLocked && !activePlacement && placements.length === 0 && (
  <div className="v2-empty-hint">
    <p>This showroom is currently empty.</p>
    <a href="/showrooms" className="v2-mobile-back">← Back to showrooms</a>
  </div>
)}
```

Placement: inside `ShowroomV2Viewer` return, alongside `ViewerHud`.

**Note:** The Canvas and room geometry still render behind the overlay — visitors
who click can still enter and explore the empty room. The hint does not block
interaction.

**CSS:** `.v2-empty-hint` — centered, semi-transparent, similar to `.v2-enter-hint`
but with muted styling to communicate "nothing here" vs "enter here".

**Acceptance criteria:**
- [ ] Empty showroom shows `.v2-empty-hint` with "currently empty" message
- [ ] Back link navigates to `/showrooms`
- [ ] Non-empty showroom does NOT show the empty hint
- [ ] Visitor can still click to enter even with empty hint visible (hint is not a blocker)
- [ ] E2E Test 3 in Task 4 passes (covers this)

**Verification:**
```powershell
cd frontend && npm run lint
cd frontend && npm run build
cd frontend && npm run test:e2e:ci   # Task 4 test 3 covers this
```

**Commit message:** `fix(viewer): BUG-021 empty showroom state with back link`

---

## Final Checkpoint — Release Gate

After all 6 tasks committed, run the full release gate from the repo root:

```powershell
npm run release:verify
```

Expected: all 28+ steps pass. The new E2E spec (Task 4) will be included in
`test:e2e:ci` and run as part of the gate.

If any step fails, fix before marking Phase 6 Final complete.

---

## Out of Scope for This Plan

- Admin authentication upgrade (session/roles) — product owner decision required
- Rate limiting — requires deployment topology decision
- R2 asset optimization — requires production R2 credentials
- Existing READY IMAGE asset picker — admin workflow, separate scope
- Legacy column cleanup (`modelUrl`, `hdrUrl`) — after production R2 verify
- SSR/server-side OG meta rendering — framework decision required
- Visual regression tests (WebGL) — GPU instability in headless CI

---

## Commit Sequence Summary

```
commit 0: style(viewer): add missing CSS for V2 viewer HUD and modal overlay
commit 1: fix(viewer): BUG-012 re-lock prompt after product modal close
commit 2: feat(viewer): share button in HUD copies showroom URL to clipboard
commit 3: feat(viewer): inject dynamic OG/social metadata from showroom data
commit 4: test(viewer): Playwright E2E smoke spec for public /showrooms/:id route
commit 5: fix(viewer): BUG-021 empty showroom state with back link
```
