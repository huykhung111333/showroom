# Architecture Plan: Product Scene Lifecycle

Status: **IMPLEMENTED — closed 2026-07-27.**

Owner explicitly reprioritized this work on 2026-07-26 (ahead of `tasks/todo.md`
reaching the X4/GO-NO-GO condition originally required to activate it) and
authorized full autonomous execution of T1–T7. All seven tasks and both
checkpoints (C1, C2) are complete and verified; see "Definition of done" at the
end of this file for the closing evidence. This document is now a historical
record of the design and its verification, not a pending plan.

~~Activation condition: begin only after the current production-readiness plan in
`tasks/plan.md` and `tasks/todo.md` is complete, or after the owner explicitly
reprioritizes this work. This document is preparation only; it does not authorize
staging/production changes.~~ (superseded by the owner reprioritization above)

## Problem statement

Product Editor and Product Viewer currently derive scene readiness from multiple
partially-overlapping state machines:

- Product Editor's Zustand store tracks model phases such as `starting`,
  `warming`, `ready`, and `error`.
- `ScenePreparationCoordinator` separately tracks resource readiness and renderer
  preparation.
- Product Editor and Product Viewer independently construct generations,
  manifests, resource states, and loading callbacks.
- The coordinator and its timers can be placed beneath Suspense boundaries that
  are themselves blocked by the resource being monitored.

The confirmed model-switch failure is one manifestation of this contract split:
`completeModelLoad` leaves the model at `warming`, while the coordinator accepts
only `ready`. Reloading the editor reinitializes the model as `ready`, which is
why F5 recovers.

HDR loading has a related architectural gap: the current timeout bounds renderer
compilation only, not the HDR request/parse lifecycle. A pending HDR can also
suspend the subtree containing the coordinator, preventing bounded recovery.

This project must remove the duplicated ownership rather than patch individual
phase comparisons.

## Goals

- Establish one lifecycle owner for Product model, HDR, and renderer readiness.
- Guarantee that every active scene generation reaches `ready`, `degraded`, or
  `failed` within a bounded time unless the owning component unmounts.
- Apply identical lifecycle semantics to Product Editor and all Product Viewer
  modes.
- Ignore stale events across rapid model/HDR switches and retries.
- Recover locally with fallback or retry; F5 must never be the normal recovery
  mechanism.
- Preserve draft/API/storage contracts, Three.js asset lifecycle, clone/material
  disposal, camera ownership, and demand-render behavior.

## Non-goals

- No database, Prisma, backend API, snapshot, or asset-key migration.
- No Showroom V2 runtime migration in this project.
- No new per-model performance exceptions.
- No provider, R2, staging, or production mutation without separate approval.
- No redesign of the Product Editor UI beyond lifecycle/recovery states.

## Architecture decisions

### A1. One runtime lifecycle owner

A shared Product scene lifecycle controller owns transient runtime state. Zustand
continues to own draft configuration and authored data, but no longer owns
`starting`/`warming`/`ready` scene phases.

The controller is used by:

- Product Visual Editor.
- Public Product Viewer.
- Quick view.
- Admin draft preview.
- Showroom Product modal.

### A2. Explicit state machine

Scene states:

```text
idle
  -> loading_resources
  -> preparing_renderer
  -> ready | degraded | failed
```

Resource states:

```text
pending -> ready | failed | timed_out
```

Resource policy:

| Resource | Required | Failure/timeout result |
| --- | --- | --- |
| Model | Yes | Scene fails and offers resource retry |
| HDR | No | Scene degrades to Default Studio |
| Renderer preparation | No | Scene degrades and remains interactive |

`assembled` may remain an internal reducer transition but is not a separate UI
source of truth.

### A3. Bounded terminal-state invariant

For every active generation, the controller must reach `ready`, `degraded`, or
`failed` within configured resource and renderer budgets. Timeouts are distinct:

- Model request/parse budget.
- HDR request/parse budget.
- Renderer preparation budget.

Final values must be validated against representative assets and constrained
devices. The existing 4-second desktop/6-second constrained renderer/HDR target
is not automatically reused as the model-download budget.

### A4. Generation and attempt identity

- A monotonically increasing `generationId` changes when the resource manifest or
  renderer-affecting profile changes.
- Each retry increments a resource-scoped `attemptId`.
- Every event includes `generationId`, `attemptId`, and resource ID.
- Late events from old generations/attempts are ignored.
- A late success cannot resurrect a resource after timeout without an explicit
  retry.
- Color/material selection does not create a new resource generation unless it
  changes resource identity or shader topology.

Resource identity should use asset identity plus resolved URL, not URL-only string
concatenation. Retry identity remains separate so the same URL can be retried.

### A5. Suspense is resource-local

The lifecycle controller and timeout timers mount outside resource Suspense
boundaries.

- Model has a local model fallback.
- HDR has a local Default Studio fallback.
- Renderer preparation runs in a small bridge inside Canvas because it needs
  `gl`, `scene`, and `camera`, but that bridge is not nested under model/HDR
  Suspense.
- Timed-out resources stop driving the pending visual subtree.

### A6. Recovery is resource-scoped

Retry:

- Increments `attemptId`.
- Resets only the failed resource and dependent renderer preparation.
- Preserves selected draft configuration.
- Invalidates the appropriate loader cache without disposing shared live assets.
- Does not allow an earlier attempt to update the new attempt.

While a replacement model is pending, geometry-dependent authoring such as
surface hotspot placement remains disabled so the user cannot edit against stale
geometry. HDR loading uses Default Studio and does not block interaction.

### A7. Loading UI is derived, not independently mutated

Overlay, status bar, disabled controls, degraded warning, and retry actions derive
from the controller snapshot for the active generation. A previous generation's
`ready` state must never be displayed as the current generation's state.

## Dependency graph

```text
T1 lifecycle contract and reducer
  -> T2 controller and renderer bridge
      -> T3 resource-local Model/HDR boundaries
          -> T4 Product Editor migration
          -> T5 Product Viewer migration
              -> T6 recovery and observability
                  -> T7 full switching/fault matrix and documentation
```

T4 and T5 may be implemented as separate sessions after T1-T3 are stable, but
must not run in parallel if they need to change the shared controller contract.

## Implementation tasks

### T1. Define and prove the lifecycle state machine

**Description:** Replace implicit phase coupling with a pure reducer contract for
scene generations, resource attempts, terminal states, and stale-event rejection.

**Acceptance criteria:**

- Every event is generation- and attempt-scoped.
- Model failure is fatal; HDR and renderer failure are degraded.
- Tests prove timeout and late callbacks cannot leave or resurrect a generation
  incorrectly.

**Verification:**

- `cd frontend && node --test tests/scenePreparationState.test.js`
- Reducer tests cover model/HDR ready, reject, timeout, retry, A->B->A, and late
  completion after timeout.

**Dependencies:** none.

**Likely files:**

- `frontend/src/scene-preparation/scenePreparationState.js`
- `frontend/tests/scenePreparationState.test.js`

**Estimated scope:** S.

### T2. Introduce the shared lifecycle controller

**Description:** Add the React controller above Canvas and reduce the existing
coordinator to a renderer-preparation bridge that reports scoped events.

**Acceptance criteria:**

- Controller/timers remain mounted while any model/HDR child is suspended.
- Renderer preparation runs once for the active generation and ignores stale
  completions.
- Loading UI can consume one immutable controller snapshot.

**Verification:**

- Focused controller tests with controlled promises and fake timers.
- Existing renderer preparation tests remain green.

**Dependencies:** T1.

**Likely files:**

- `frontend/src/scene-preparation/ScenePreparationCoordinator.jsx`
- `frontend/src/scene-preparation/rendererPreparation.js`
- `frontend/src/scene-preparation/useProductSceneLifecycle.js`
- `frontend/tests/rendererPreparation.test.js`
- `frontend/tests/productSceneLifecycle.test.js`

**Estimated scope:** M.

### T3. Make Model and HDR resource-local boundaries

**Description:** Ensure Model and HDR loading, fallback, error, timeout, and retry
signals cannot suspend the lifecycle owner or the unrelated resource.

**Acceptance criteria:**

- A never-settling HDR transitions to degraded and renders Default Studio.
- A never-settling model transitions to failed and exposes retry.
- Cache invalidation and retry do not dispose geometry/textures used by another
  live consumer.

**Verification:**

- Component tests hold Model/HDR promises beyond their budgets.
- Reject and retry tests prove the new attempt wins and the old attempt is ignored.

**Dependencies:** T2.

**Likely files:**

- `frontend/src/canvas/ProductEnvironment.jsx`
- `frontend/src/viewer/ProductViewerModel.jsx`
- `frontend/src/admin/editor/EditorScene.jsx`
- `frontend/tests/productEnvironment.test.js`
- `frontend/tests/productSceneResources.test.js`

**Estimated scope:** M.

### Checkpoint C1. Shared foundation

- T1-T3 focused tests pass.
- `cd frontend && npm run lint`
- `cd frontend && npm run build`
- Controlled pending HDR/model promises always reach a terminal state.
- Review the controller contract before migrating consumers.

### T4. Migrate Product Editor and remove duplicate phase ownership

**Description:** Make Product Editor consume the shared lifecycle and remove
transient scene phases from the draft store.

**Acceptance criteria:**

- Assigning a new model reaches terminal state without F5.
- Rapid model/HDR switching cannot apply stale frame, material options, error, or
  readiness.
- Geometry-dependent tools remain unavailable until the active model is ready.

**Verification:**

- `cd frontend && node --test tests/productEditorStore.test.js`
- Product Editor integration test for model A->B->A, same-model retry, HDR
  switching, and stale callbacks.
- Manual browser check with autosave persistence blocked or isolated test data.

**Dependencies:** C1.

**Likely files:**

- `frontend/src/admin/editor/ProductEditorCanvas.jsx`
- `frontend/src/stores/useProductEditorStore.js`
- `frontend/src/admin/editor/AssetPanel.jsx`
- `frontend/src/admin/editor/HotspotMarker.jsx`
- `frontend/tests/productEditorStore.test.js`

**Estimated scope:** M.

### T5. Migrate every Product Viewer mode

**Description:** Replace the viewer's duplicate generation/resource logic with the
same lifecycle controller used by Product Editor.

**Acceptance criteria:**

- Public, quick-view, admin-preview, and showroom-modal modes share identical
  model/HDR/renderer failure semantics.
- HDR degradation never blocks interaction.
- Existing camera, intro, hotspot, and demand-render behavior is preserved.

**Verification:**

- Focused viewer unit tests.
- Existing public/showroom/Product viewer Playwright suites.
- Console/network inspection for normal, broken HDR, and model failure cases.

**Dependencies:** C1; implement after T4 if shared-contract changes remain likely.

**Likely files:**

- `frontend/src/viewer/ProductViewerExperience.jsx`
- `frontend/src/viewer/ProductViewerScene.jsx`
- `frontend/src/viewer/ProductViewerModel.jsx`
- `frontend/tests/viewerRuntimeConfig.test.js`
- `frontend/tests/showroom.smoke.spec.js`

**Estimated scope:** M.

### Checkpoint C2. Consumer migration

- Product Editor and all Product Viewer modes use one lifecycle implementation.
- No Zustand scene phase remains as a second readiness authority.
- Targeted unit/E2E suites, lint, and build pass.
- Object/material disposal and demand rendering are manually reviewed.

### T6. Add recovery UX and lifecycle observability

**Description:** Derive deterministic UI/recovery states and record safe lifecycle
outcomes for diagnosis.

**Acceptance criteria:**

- Model failure shows retry without requiring page reload.
- HDR/renderer degradation shows a non-blocking fallback status.
- Metrics record generation outcome, resource reason, timeout, duration, and
  retry count without raw public URLs or sensitive asset identifiers.

**Verification:**

- UI tests assert overlay/status/retry behavior for every terminal state.
- Browser console contains no unhandled rejection during fault injection.

**Dependencies:** T4 and T5.

**Likely files:**

- `frontend/src/admin/editor/ProductEditorCanvas.jsx`
- `frontend/src/viewer/ProductViewerExperience.jsx`
- `frontend/src/monitoring.js`
- `frontend/tests/productEditor.e2e.spec.js`
- `frontend/tests/showroom.smoke.spec.js`

**Estimated scope:** M.

### T7. Run the switching/fault matrix and update canonical documentation

**Description:** Prove the architecture under timing, cache, network, GPU, and
rapid-switch conditions, then update only the canonical docs affected by the new
runtime contract.

**Acceptance criteria:**

- Matrix covers successful, rejected, and never-settling Model/HDR loads;
  A->B->A switching; retry of the same URL; late callbacks; renderer timeout;
  cache hit; constrained tier; and WebGL context loss.
- No loading overlay remains after the applicable bounded budget.
- `PROJECT.md`, `DECISIONS.md`, and Product runtime operations describe the
  implemented contract accurately.

**Verification:**

- Targeted tests first.
- `cd frontend && npm run test:unit`
- `cd frontend && npm run test:e2e:ci`
- `cd frontend && npm run lint && npm run build && npm run check:bundle`
- Root `npm run release:verify` before handoff.
- Physical-device evidence remains subject to the existing production-readiness
  device gate.

**Dependencies:** T6.

**Likely files:**

- `frontend/tests/productEditor.e2e.spec.js`
- Relevant Product viewer smoke tests.
- `docs/PROJECT.md`
- `docs/DECISIONS.md`
- `docs/OPERATIONS.md`

**Estimated scope:** M.

## Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Shared controller regression affects every Product viewer mode | High | Migrate editor first, checkpoint, then viewer; keep focused mode coverage |
| Clearing Drei/Three loader cache disrupts another live consumer | High | Resource-scoped adapter and explicit shared-cache tests; never dispose shared geometry/textures blindly |
| Timeout is too aggressive for representative models | Medium | Separate resource and renderer budgets; benchmark before fixing final values |
| Previous model remains editable during replacement load | High | Disable geometry-dependent authoring until active generation is ready |
| Variant selection causes unnecessary generations/compiles | Medium | Keep resource generation independent from cosmetic variant IDs |
| Late resource callback overwrites the selected scene | High | Require generation and attempt on every event; reducer rejects stale events |
| Error boundary and Suspense ordering hides controller updates | High | Controller above Canvas/resource Suspense; resource-local fallback tests |
| Refactor changes camera or demand-loop behavior | Medium | Preserve single camera owner and run camera/active-render regression suites |

## Open decisions before activation

- **Resolved 2026-07-26 (owner):** Model request/parse timeout budget starts as a
  placeholder — 8s desktop / 12s constrained (double the existing 4s/6s renderer
  budget) — and is explicitly flagged as non-final in code/config until X4
  (device-backed performance evidence, currently paused in `tasks/todo.md`)
  produces real benchmark data to confirm or adjust it.
- **Resolved (verified in code, no owner decision needed):** Loader-cache
  invalidation adapter for the installed Drei `^10.7.7`/Three `^0.184.0`:
  - GLTF: `useGLTF.clear(url)` — already used at
    `frontend/src/viewer/ProductViewerModel.jsx:122`.
  - HDR: `useEnvironment.clear({ files: url })` — wired into
    `frontend/src/canvas/ProductEnvironment.jsx` (T3). A third cache layer
    was found during T7 that neither of these two clears: THREE.js's
    `FileLoader` keeps its own per-URL in-flight-request map with no public
    clear API, so a resource that hangs forever still needs a cache-busted
    retry URL (`frontend/src/scene-preparation/resourceRetryUrl.js`) on top
    of both `.clear()` calls above — see the T7 commit history for the real
    E2E failure that surfaced this.
- **Resolved 2026-07-26 (owner):** A pending replacement model shows only a
  neutral fallback (reusing the existing wireframe-box `ModelFallback` pattern
  from `frontend/src/viewer/ProductViewerModel.jsx`), never a non-interactive
  image of the previous committed scene, so authored hotspots cannot target
  stale geometry.
- **Resolved 2026-07-26 (owner):** Lifecycle retry is always manual (no bounded
  automatic retry for transient network failures), consistent with treating
  model failure as fatal under the resource policy in A2.

All four decisions were carried into the implementation below unchanged. The
owner's 2026-07-26 reprioritization (see the Status note at the top of this
file) authorized starting T1 immediately rather than waiting on
`tasks/todo.md`'s X4/GO-NO-GO items, which remain open and unrelated to this
project's own closure.

## Definition of done

- [x] Product Editor and Product Viewer have one lifecycle source of truth.
      `useProductSceneLifecycle` (T2), consumed identically by
      `ProductEditorCanvas.jsx` (T4) and `ProductViewerExperience.jsx` (T5,
      all four modes via one shared `ProductViewerSession`).
- [x] No resource or renderer path can leave an active generation loading
      forever. Proven with real wall-clock timers in a live browser, not
      just fake timers — `productEditor.e2e.spec.js`'s never-settling
      model/HDR tests (T7).
- [x] Model is fatal; HDR/renderer are degradable according to the
      documented policy (A2, unchanged from design).
- [x] Rapid switching and retry are generation/attempt safe. Reducer-level
      proof (A->B->A, late callbacks, superseded attempts) plus the T7
      retry-cache-buster fix, which closed the one real gap found here: a
      resource that times out (vs. throws) needs a cache-busted retry URL,
      not just a state reset, because THREE.js's FileLoader keeps its own
      per-URL in-flight-request map with no public clear API.
- [x] F5 is not required to recover. T6's in-place Retry button, proven end
      to end by the never-settling E2E tests (assign model -> times out ->
      click Retry -> succeeds, all without navigation).
- [~] Asset/material/Object URL cleanup remains correct. Existing
      `disposeVariantMaterials` cleanup effects were left untouched and the
      full E2E suite (73 tests, including camera/demand-render-sensitive
      showroom-v2 specs) passed throughout — but this was code-level
      review, not a dedicated memory-profiling pass (e.g. Chrome heap
      snapshots across repeated retries). A hung, never-retried attempt
      leaves one permanently-pending Promise in FileLoader's internal map
      per abandoned URL — an inherent, unavoidable browser-tab-lifetime
      cost with no public API to release it, not a correctness bug.
- [x] Targeted suites and root release verification pass. Full
      `npm run release:verify` at the repo root passed 2026-07-27: backend
      637 tests, frontend 797 unit + 172 scene-lifecycle-focused tests, and
      73 real E2E tests across all 8 CI spec files, against a fresh
      disposable database.
- [x] Canonical architecture and operations documentation matches the
      implementation. `docs/PROJECT.md`, `docs/DECISIONS.md`, and
      `docs/OPERATIONS.md` updated in T7 to describe the shared controller,
      generation/attempt scoping, and the retry-cache-buster requirement.
- [x] No staging/production/provider mutation occurred without separate
      authorization. All work is local (frontend source, tests, docs); no
      deploy, migration, or external write was made.
