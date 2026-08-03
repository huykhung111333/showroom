# Implementation Plan: Showroom Viewer Interaction and Anti-aliasing

Last updated: 2026-08-03. Status: local implementation and verification complete;
production work excluded by instruction, performance budget remains open.

## Objective

Make product interaction in the Showroom V2 viewer intentional and visually
clear: dragging must never activate a product or waypoint, only real product
placements may receive focus, hover must visibly affect the model without two
competing labels, and the final render must reduce visible jagged edges without
breaking the existing quality tiers or frame budget.

This plan covers the public viewer and the target production Demo showroom. It
does not replace or re-author product models.

## Local execution result

- Phases 1-3 are implemented and covered by focused unit and headed browser
  tests. The final review added lost-pointer-capture cancellation and protected
  transparent/low-opacity materials from hover tinting.
- The deterministic browser fixture contains one linked product, one legacy
  unlinked interactive placement, one explicit decoration and two connected
  waypoints. Drag-return and normal-click behavior are tested for both products
  and waypoints.
- The required viewport matrix (1920x1080, 1440x900, 1366x768 and 390x844) and
  automated WCAG A/AA checks pass locally.
- Focused tests, the frontend unit suite, i18n check, lint, build, bundle gate,
  headed Viewer E2E and the root `npm run release:verify` gate pass. The clean
  root gate completed in 893.8 seconds.
- The headed RTX 3060/WebGL2 performance matrix completed all four cases, but
  measured active-frame p95 was approximately 71-112 ms. This exceeds the
  33 ms definition-of-done budget. There is no trustworthy pre-change trace for
  a regression comparison, so further tuning must be based on a new controlled
  baseline rather than speculative quality reduction.
- Existing runtime/toolchain warnings remain (`THREE.Clock` deprecation,
  unavailable `KHR_parallel_shader_compile` in some test contexts, Node
  `DEP0190`, and a `pg` query deprecation). No new warning was attributed to the
  Viewer changes during review.
- No production deployment, Demo draft mutation, publication or production
  smoke test was performed. Phase 4 remains intentionally pending.

## Verified findings

- Guided free-look records that a drag happened at least once, but exposes no
  per-gesture click-suppression contract. Placement hit proxies still call a raw
  R3F `onClick`, so releasing a look-drag over a hit proxy can activate it.
- Activation currently has two owners: the R3F placement handler and the outer
  viewer-shell click handler. They do not share a pointer-intent state machine.
- The viewer hover gate accepts `isInteractive !== false`; it does not require a
  linked published product. The final modal store is stricter, which creates a
  misleading hover/focus state that leads nowhere.
- The published Demo has 16 visible placements. Eight have
  `isInteractive=true` but no `linkedProductId` (lamps and plants), so they are
  effectively decoration while still participating in viewer hit testing.
- A hovered placement currently produces both a model-anchored `Html` label and
  a fixed corner hint. Neither materially changes the model itself.
- The production WebGL context reports antialiasing enabled with four samples.
  However, the showroom has post-processing enabled while AO and bloom are both
  disabled. The current `EffectComposer` still mounts, and its internally
  created render targets default to zero MSAA samples, bypassing the crisp native
  canvas resolve.

## Product and interaction decisions

1. A viewer product is activatable only when it is visible, not a room shell,
   `isInteractive !== false`, and has a `linkedProductId`. Decorations never
   hover, focus, change cursor, show a product hint, or open a modal.
2. Activation is a completed tap/click gesture, not a pointer-up event. Pointer
   down and up must belong to the same eligible target, use the primary button,
   stay within the movement threshold, and not be cancelled or consumed by
   camera look.
3. Track maximum displacement during the gesture, not only the distance between
   the start and end positions. A drag that returns near its starting point is
   still a drag.
4. Initial thresholds: 6 CSS px for mouse/pen and 10 CSS px for touch. Keep them
   in one pure policy module so tests can tune them from evidence.
5. Hover feedback uses three coordinated signals: pointer cursor where a cursor
   exists, a restrained highlight/tint on the actual product meshes, and one
   compact fixed hint. Remove the model-anchored duplicate label. Do not pulse,
   change geometry scale, or use color as the only signal.
6. Prefer a material state layer over a full-screen outline pass for the first
   implementation. It adds no full-screen render pass and is safer for this
   model-heavy scene. Materials must be cloned for interactive instances and
   restored on hover-out/unmount so one placement cannot tint another.
7. Preserve native MSAA when no real post effect is active. When AO or bloom is
   active, create an explicitly multisampled composer target using a separate
   tiered `composerSamples` policy capped by renderer capability. Do not reuse
   GTAO sample counts as MSAA counts.

## Definition of done

- Dragging in any direction and releasing over a product or waypoint performs
  only camera look; no modal opens and no waypoint transition starts.
- A normal primary click/tap with ordinary hand jitter opens exactly one modal.
  Pointer cancel, secondary button, multi-touch and down-on-empty/up-on-product
  never activate anything.
- Only linked product placements show hover/pressed feedback. All eight
  decoration placements in the Demo are inert after code and content repair.
- Desktop hover changes the real model surface within 100 ms, switches to a
  pointer cursor in guided mode, and shows exactly one compact hint. Free-roam
  pointer-lock mode uses the active crosshair plus the same model highlight.
- Touch provides pressed feedback and tap activation without depending on hover.
- Idle and restored materials are visually identical to the pre-hover state;
  transparent/glass materials are not flattened or made opaque.
- With AO/bloom disabled, no composer is mounted and native MSAA remains active.
  With an effect enabled, the composer target uses the quality/capability sample
  policy. The same camera screenshot shows materially cleaner ceiling, window,
  furniture and floor edges.
- No sustained p95 frame interval exceeds 33 ms and no relevant scene benchmark
  regresses more than 10%. Console has no new errors and all API/assets succeed.
- Targeted tests, lint, build, bundle gate and `npm run release:verify` pass
  before production publication.

## Dependency graph

```text
viewer product eligibility
        |
        +--> pointer gesture classifier --> product/waypoint activation
        |
        +--> hover target selection ------> mesh highlight + single hint

quality policy --> composer activation policy --> multisampled render target

all code slices --> browser matrix --> deploy --> Demo content repair/publish
```

## Phase 0: Reproducible baseline

### Task 0.1 - Add interaction fixtures and evidence

Capture deterministic scenes containing one linked product, one legacy
`isInteractive=true` decoration without a product, one explicit decoration and
one waypoint. Record screenshots, console/network, renderer samples, draw calls
and active-frame p95 before any change.

Acceptance criteria:

- The drag-release bug is reproduced by an automated headed browser test.
- The legacy decoration produces hover feedback before the fix.
- Baseline includes post-processing off, no-op enabled, and one real effect.

Verification:

- Run the focused Playwright test headed with one worker.
- Archive screenshots/traces outside Git; never store preview tokens.

Likely files: `frontend/tests/showroom-v2-viewer.spec.js`, reusable E2E fixture
helpers. Estimated scope: S.

## Phase 1: Define one viewer interaction contract

### Task 1.1 - Centralize viewer product eligibility

Add a pure predicate for viewer activation and use it consistently in center
raycasting, placement hit proxies, hover state, modal opening and hints. Editor
selection remains unaffected.

Acceptance criteria:

- A linked interactive product is eligible.
- Room shells, hidden placements, explicit decorations and unlinked legacy
  placements are ineligible.
- Stale hovered IDs are cleared when eligibility or scene generation changes.

Verification:

- Unit-test the complete role matrix.
- Extend viewer-store tests so an unlinked `isInteractive=true` placement cannot
  activate or release pointer lock.

Likely files: new `frontend/src/showroom-v2/viewerInteractionPolicy.js`,
`ShowroomV2Viewer.jsx`, `ShowroomV2Scene.jsx`, `showroomV2ViewerStore.js`, focused
unit tests. Estimated scope: M.

### Task 1.2 - Introduce a per-pointer gesture classifier

Implement a pure state machine plus a small Canvas hook/context. Record pointer
ID, type, primary button, down target and maximum squared displacement. End as
`activate`, `drag`, or `cancel`; clean up on pointercancel, lost capture, blur and
unmount.

Acceptance criteria:

- Mouse/pen threshold is 6 px and touch threshold is 10 px.
- Down/up on different targets never activates.
- Returning to the start after moving past the threshold remains a drag.
- Each gesture may be consumed only once; duplicate React/R3F bubbling cannot
  open two modals.

Verification:

- Table-driven unit tests cover primary/secondary buttons, jitter, long drag,
  return drag, pointer cancel, target mismatch and touch.

Likely files: new `viewerPointerIntent.js`, new Canvas hook/context, and focused
unit tests. Estimated scope: M. Dependency: Task 1.1.

### Task 1.3 - Route products and waypoints through the classifier

Remove independent raw activation paths. Placement and waypoint click handlers
must request activation from the shared classifier; free-look consumes the same
gesture when it crosses the drag threshold.

Acceptance criteria:

- Drag-release over a product does not open a modal.
- Drag-release over a waypoint does not move the camera.
- A normal product click opens one modal; a normal waypoint click starts one
  transition.
- Behavior is identical after pointer leaves/re-enters the Canvas.

Verification:

- Focused Playwright tests for guided mouse, touch emulation and the free-roam
  shell path.
- No extra global listeners remain after unmount.

Likely files: `ShowroomV2Viewer.jsx`, `WaypointNavigation.jsx`,
`WaypointMarker.jsx`, `ShowroomV2Scene.jsx`, interaction tests. Estimated scope:
M. Dependency: Task 1.2.

### Checkpoint A

- All interaction unit/E2E tests pass.
- Product and waypoint activation have one observable owner.
- No modal/transition occurs in 20 repeated drag-release attempts.

## Phase 2: Replace duplicate titles with model feedback

### Task 2.1 - Add reversible mesh hover/pressed state

Clone materials only for viewer-interactive product placements. Preserve their
original color/emissive/intensity values, apply a restrained accent state on
hover or pointer-down, skip unsafe transparent materials, and restore exactly on
exit/unmount. For repeated instanced products, either support per-instance color
without mutating shared asset materials or keep only those interactive instances
out of the instancing path after measuring the draw-call impact.

Acceptance criteria:

- The hovered product is distinguishable on both light and dark materials.
- Adjacent copies sharing the same source asset do not change.
- Hover cycles do not allocate materials every frame or leak GPU resources.
- Decoration and room meshes never receive the state layer.

Verification:

- Unit-test material snapshot/apply/restore helpers, arrays of materials,
  transparent materials and shared-source copies.
- Browser screenshot comparison on sofa, chair and a repeated fixture.
- Renderer memory/material count stabilizes after 50 hover cycles.

Likely files: `ShowroomV2Scene.jsx`, a small material-state helper, scene
performance policy if needed, and focused tests. Estimated scope: M. Dependency:
Task 1.1.

### Task 2.2 - Consolidate hover UI

Remove the viewer `<Html class="v2-hover-label">`. Redesign the remaining hint
as one compact, fixed, pointer-transparent product affordance containing an icon,
product name and action. Add cursor feedback in guided desktop mode; preserve the
active crosshair in pointer-lock mode. Respect reduced motion.

Acceptance criteria:

- Exactly one text affordance exists for the hovered product.
- It never covers the hovered pixel, flickers, or intercepts pointer events.
- Long product names truncate safely and expose the full accessible name.
- On touch, activation remains discoverable without hover-only instructions.

Verification:

- CSS/source unit tests plus desktop/mobile screenshots.
- Accessibility snapshot confirms one meaningful status/hint, not duplicate text.

Likely files: `ShowroomV2Scene.jsx`, `ShowroomV2Viewer.jsx`, `showroomV2.css`,
viewer locale files and tests. Estimated scope: M. Dependency: Task 2.1.

### Checkpoint B

- Product feedback passes visual review at every authored waypoint.
- Decorations remain inert and visually unchanged.
- No material bleed, hover flicker or new draw-call spike.

## Phase 3: Restore anti-aliasing through the full render path

### Task 3.1 - Bypass no-op post-processing

Change the post-processing resolver so `enabled` means at least one effect is
actually allowed and active. Explicitly construct both viewer and editor WebGL
contexts with antialiasing enabled.

Acceptance criteria:

- Current Demo configuration (post enabled, AO/bloom disabled) renders directly
  through native MSAA and does not load/mount the composer pipeline.
- Enabling AO or bloom still mounts the pipeline.
- Editor and public viewer follow the same policy.

Verification:

- Pure policy tests, source-wiring test and browser network assertion for the
  lazy composer chunk.

Likely files: `showroomPostProcessingPolicy.js`, `ShowroomV2Viewer.jsx`, existing
post-processing tests. Estimated scope: S.

### Task 3.2 - Add capability-capped composer MSAA

Create the composer with an explicit `WebGLRenderTarget` whose samples come from
a new quality property (`composerSamples`) capped by renderer `maxSamples`.
Keep GTAO sampling independent. Recreate/dispose targets when the tier or context
changes and preserve the current resize/DPR lifecycle.

Acceptance criteria:

- High/balanced tiers receive the approved nonzero MSAA count when supported.
- Constrained/no-effect paths allocate no multisampled composer target.
- Resize, DPR change and unmount dispose every old render target exactly once.
- If MSAA alone does not meet the visual edge criterion, evaluate SMAA as a
  measured fallback; do not add it without before/after quality and frame data.

Verification:

- Unit tests for sample clamping, WebGL capability fallback and disposal.
- Headed screenshots and the cinematic-lighting performance matrix.

Likely files: `useShowroomQuality.js`, `ShowroomPostProcessingPipeline.jsx`,
`postProcessingLifecycle.js`, and focused tests. Estimated scope: M. Dependency:
Task 3.1.

### Checkpoint C

- Same-camera before/after screenshots show cleaner long diagonal and curved
  edges without introducing blur or shimmer.
- Active-frame p95 and draw-call budgets pass on direct and composer paths.

## Phase 4: Production content repair and release

### Task 4.1 - Repair the Demo draft

After the runtime guard is deployed, change the eight unlinked legacy placements
to Decoration (`isInteractive=false`) through the authenticated Admin draft.
Do not alter their transforms, assets or visibility.

Acceptance criteria:

- Draft diff contains only the intended role flags.
- All real product placements retain their product links and activation.
- Preview passes all waypoint interaction tests before publish.

Verification:

- Compare redacted draft/published snapshots and placement-role counts.
- Retain the previous published snapshot and revision for rollback.

### Task 4.2 - Full verification, deploy and publish

Run targeted tests first, then lint/build/bundle and the root release gate.
Deploy code, verify the exact revision, publish the repaired draft through the
normal Admin workflow and repeat production smoke without a preview token.

Required browser matrix:

- 1920x1080, 1440x900, 1366x768 and 390x844.
- Entry and all three waypoints.
- Mouse click, small jitter, long drag, drag returning to start, touch tap/drag,
  product hover, decoration hover, modal close/reopen and fullscreen.
- No-effect and real-effect render paths; console/network and active-frame trace.

Rollback triggers:

- Any drag opens a modal or triggers waypoint travel.
- Decoration receives product feedback.
- Material does not restore, another placement changes, or transparent surfaces
  are corrupted.
- Visible edge quality is worse, p95 exceeds 33 ms, or relevant performance
  regresses more than 10%.
- Public response differs from accepted preview.

Rollback restores the preserved content snapshot through the normal draft and
publish path and redeploys the prior frontend revision. No asset or database
deletion is part of this work.

## Verification commands

```powershell
cd frontend
node --test tests/viewerInteractionPolicy.test.js tests/viewerPointerIntent.test.js tests/viewerStore.test.js tests/viewerStyles.test.js tests/showroomPostProcessing.test.js tests/showroomQuality.test.js tests/showroomScenePerformance.test.js
npx playwright test tests/showroom-v2-viewer.spec.js --headed --workers=1 --retries=0 --reporter=line
npm run lint
npm run build
npm run check:bundle

$env:PERF_DEBUG="1"
$env:PERF_HEADED="1"
npx playwright test tests/performance.debug.spec.js --grep "cinematic lighting budget matrix" --headed --workers=1 --retries=0 --reporter=line

cd ..
npm run release:verify
```

## Assumption requiring confirmation only if incorrect

The phrase about decorative models is interpreted as: decoration can currently
receive hover/focus even though it should be inert. If it instead refers to a
specific keyboard shortcut involving the `M` key, that shortcut needs one extra
reproduction case before implementation; no such `M` shortcut exists in the
current Showroom V2 viewer source.
