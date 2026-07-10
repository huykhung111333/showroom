# TODO — Hotspot Feature Rework

Working checklist for `tasks/plan-hotspot-rework.md` (spec: `SPEC.md`).
Mark `[x]` only when the task's acceptance criteria pass **and** its verify
commands are green. Stop at each checkpoint for human review.

## Phase 0 — Foundation & schema
- [x] **T0.1** `normalizeHotspot` pure helper + `hotspotSchema.test.js` (legacy + idempotent, exact defaults)
- [x] **T0.2** Backend validators accept/default `marker.style`, `focus.easingId`, `action.media`, `action.richBody`, `layerId`, object `visibilityRule` (non-fatal coercion) + `media.assetKey` safe-relative guard
- [x] **T0.3** Publish round-trip test: style + easingId survive `configSnapshot` (no Prisma diff)
- [ ] **Exit 0:** legacy products unchanged · `release:verify` green

## Phase 1 — Correctness & parity
- [x] **T1.1** Front-facing placement — `selectFrontFacingHit` + EditorScene wiring (fixes wall bug; camera-side offset deferred — front-facing normals already offset correctly, and T1.2 rewrites the marker)
- [x] **T1.2** `HotspotPin` HTML `<Html occlude>` marker in editor + viewer; delete `HotspotPin3D`; remove `isOccluded` (browser-verify blink/hover/occlusion at Checkpoint A)
- [x] **T1.3** `resolveTransition` + easing engine; unify `CameraFocusController` + `HotspotPreviewCamera`; 4 distinct paths (easingId threaded via viewerConfig + preview normalizeFocus)
- [x] **T1.4a** Regroup mislabeled form: dedicated "Camera transition" group (preset + easing + duration) split from read-only "Anchor"; easing control wired to `focus.easingId`
- [x] **T1.4b** List actions: duplicate + fly-to + drag-handle (+ `duplicateHotspot` store action). Drag-reorder itself already shipped in the WIP checkpoint.
- [x] **T1.4c** Placement affordance: crosshair cursor + overlay hint + Esc-cancel (+ index.css)
- [x] **✅ CHECKPOINT A** — browser-verified on public viewer: pins render as 26px blinking dots (hotspot-pulse), hover→scale(1.14)+#facc15, click runs camera transition + opens detail panel, console clean. Editor-only items (T1.1/T1.4) covered by unit tests (login would expose the admin password).

## Phase 2 — Customization
- [x] **T2.1** `marker.style` → CSS vars/classes in `HotspotPin` (+ `idleAnimation: pulse|none|ring`)
- [x] **T2.2** Style editor UI (color/size/idle animation) + live preview in `HotspotForm` (shape/icon content deferred)
- [x] **T2.3** Move-mode re-anchor (re-raycast with front-facing rule, snap to surface, preserve identity/style; Esc cancels). Chosen over direct pointer-drag because the HTML-overlay marker makes drag unreliable and unverifiable without editor auth.
- [x] **✅ CHECKPOINT B** — Frontend gates green (unit 449 · lint · build · i18n parity · bundle). **Browser-verified in the real editor** (product "ssa", admin login): Move button renders on every hotspot; clicking Move enters move-mode (button→"Cancel move", crosshair + hint overlay, style form opens); clicking the model re-anchors hotspot 1 (`FALLBACK`→`SURFACE`), count stays 3, identity + marker style preserved, autosaved; hotspot undo reverts it (confirmed FALLBACK again after reload); console clean. Product left in original state. Backend/worker untouched (frontend-only change). **Awaiting review before Phase 3.**

## Phase 3 — Rich content
- [x] **T3.1** `action.media` image via asset key — backend `resolveHotspotMediaUrls` resolves the safe assetKey to a public URL at serve time (published + draft/preview); frontend picker in `HotspotForm` reuses the existing IMAGE asset library (never a free-typed URL); `ProductViewerExperience` renders it. Video deferred: no `AssetKind.VIDEO` exists yet (only MODEL/HDR/IMAGE/OTHER), and `OTHER` has no extension/content-type/header validation — using it for video would be a validation regression, so the UI only offers image for now; `action.media.type` still round-trips `"video"` from any future data untouched.
- [x] **T3.2** `richBody` minimal Markdown, safe by construction — `richBody.js` never parses input as HTML (closed set of inline-marker regexes only; unsafe-scheme links never produce a link token), `RichBodyText.jsx` renders the AST as plain React elements (no `dangerouslySetInnerHTML` anywhere). Editor "Rich content" group + live preview; viewer prefers richBody over plain body when present.
- [x] **T3.3** Layers/groups (`layerId`) + viewer group toggles — no separate layer registry (a layer exists exactly as long as some hotspot references its id); editor gets a "Layer" text field with a datalist of existing names; viewer gets a "Layers" section in the left panel with a per-layer visibility toggle, filtering hotspots before render.
- [x] **T3.4** Advanced `visibilityRule` (variant / tour_step / distance) — `isHotspotVisible` pure evaluator; editor "Visibility" group (mode + matching sub-control); viewer filters live via activeColorId/activeMaterialId/activeTourStepId. `distance` mode's actual camera-distance cutoff/fade is deferred to T4.2 (same per-frame camera access HotspotPin needs there; building it twice would be wasted work) — data model + editor UI (`maxDistance`) are complete and round-trip today.
- [x] **✅ CHECKPOINT C** — Frontend gates green (unit 518 · lint · build · i18n parity · bundle). **Browser-verified in the real editor** (product "ssa"): found and fixed a real bug (infinite render loop crashing hotspot selection — a `listHotspotLayers()` call returning a fresh array inside a Zustand selector; fixed with `useMemo`, not caught by the unit suite since the pure function was correct in isolation). After the fix: Media/richBody/Layer/Visibility groups all render on a real hotspot; richBody live preview renders bold/link correctly; layer datalist autocompletes across hotspots; visibility mode switch reveals the right sub-controls; autosave fires; console clean; product confirmed back to its original state after reload. Backend untouched since T3.1.

## Phase 4 — Guided experience
- [x] **T4.1** Sequential guided tour (next/prev, keyboard) — start/next/prev/stop with correct camera transitions already existed (built on `play_tour_step` + the unified T1.3 transition engine); added the only real gap, keyboard nav: ArrowRight/ArrowLeft advance/reverse, Escape stops, only while a tour is active, ignores keystrokes in form fields.
- [x] **T4.2** Distance/occlusion fade (respects `maxDistance`) — `computeHotspotFadeOpacity` (pure, 70% inner band then linear to 0); `HotspotPin` writes opacity straight to the DOM via `useFrame` + a ref (no React re-render per frame, no per-frame allocation); wired in the viewer only (editor markers stay fully visible for editing). **Found + fixed a real production bug while verifying this live**: `frontend/src/api/responseValidation.js`'s hotspot whitelist silently dropped `layerId` and `visibilityRule` before they ever reached the viewer — meaning T3.3's layer toggle AND every non-"always" visibilityRule mode were completely inert in the actually-served viewer despite full editor + unit-test coverage passing. Fixed with a lenient passthrough (never throws on the legacy string form or the object form); both T3.3 and T4.2 re-verified working end-to-end after the fix (layer toggle correctly hides/shows a pin; distance fade correctly animates opacity 0→1 while zooming in). Occlusion itself already shipped in T1.2 (drei `<Html occlude>`).
- [x] **T4.3** Per-hotspot click analytics (count-only, no PII) — new `HotspotClickCount` aggregate table (no IP/user-agent/per-click timestamp); public `POST /api/products/:id/hotspots/:hotspotId/click`, registered ahead of this router's admin-auth gate rather than special-casing the shared middleware; always 204 (never reveals product existence/publish state to an anonymous prober); rejects oversized ids with 400 before touching the DB. Admin `GET /:id/editor` now returns `hotspotClickCounts`; `HotspotPanel` shows a badge per hotspot. Viewer fires a fire-and-forget, `keepalive` click on real visitor clicks only (skipped for the admin's own preview clicks). Migration applied directly via `prisma db execute` + `migrate resolve --applied` to avoid bundling unrelated in-progress schema changes already on disk. **Browser-verified end-to-end**: clicked a hotspot 3× in the live public viewer (three 204 responses observed on the network panel), reloaded the editor, and the badge correctly showed "3" on that hotspot.
- [ ] **✅ CHECKPOINT D** — `release:verify` green (backend 316/316, frontend unit 544/544, lint/build/i18n/bundle clean) · **update `docs/` + keep `SPEC.md` in sync still pending** · **await review**

---

### Recommended first working set (Phase 0 → 1)
Order: T0.1 ∥ T0.2 → T0.3 → T1.1 ∥ (T1.2 ∥ T1.3) → T1.4 → Checkpoint A.
This closes all four customer complaints before any review gate.
