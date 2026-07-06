# SPEC — Showroom V2 Editor Hardening

Screen under change: `/admin/showrooms/:id/edit` (Showroom V2 full-screen editor).

> Note: the repo already has a `SPEC.md` (the historical, non-canonical Guided
> Waypoints spec). This hardening spec is kept as a separate file to avoid
> clobbering it.

Source of this spec: the direct-read audit of the route, page component, child
components, store, API client, backend routes/service, Prisma schema, and tests.
Every item below names a concrete file/function. Do the work in the phase order
in §8.

Scope decisions (confirmed with product owner):

- Coverage: **P0 + P1 + P2** findings.
- Thumbnail (P1-5): **remove the docs claim + delete dead code**, do not build a
  capture feature.
- Lifecycle (P0-2): **full** `DRAFT → PUBLISHED ↔ UNLISTED → ARCHIVED` +
  restore-to-draft, matching `docs/01_PROJECT_CONTEXT.md`.
- Save/conflict (P0-1 / P1-3): **request-sequencing guard** (never let a stale
  save response overwrite newer local edits) **+ a 409 reload/overwrite dialog**.

---

## 1. Objective

Make the Showroom V2 editor safe for real production content by eliminating
silent data loss, restoring the documented showroom lifecycle, and closing the
validation/UX gaps found in the audit — without re-architecting the working
draft/publish/undo/scene foundation.

Target users: trusted operators (single configured admin today) authoring
multi-product showrooms through the Admin UI over long editing sessions.

Definition of done: all P0/P1/P2 findings below have code fixes plus tests that
fail on the current `main` and pass after the change; docs updated where they
currently misstate behavior; `npm run release:verify` gate passes (or its known
pre-existing migration-baseline caveat in `docs/05_DECISIONS.md` is the only
failure).

---

## 2. Findings → required changes

### P0 — Blockers

#### P0-1 Autosave lost-update race
- Files: `frontend/src/stores/useShowroomEditorStore.js` (`markSaved`),
  `frontend/src/admin/ShowroomEditorPage.jsx` (`saveDraft`, autosave effect
  ~L356-379), `frontend/src/admin/adminApi.js` (`patchShowroomDraft`).
- Problem: `saveDraft` has no in-flight guard; `markSaved` unconditionally
  overwrites `draftConfig` with the server echo of the *sent* snapshot and sets
  `isDirty:false`. An edit made while a save is in flight is silently discarded
  and no further autosave is scheduled — topbar still shows "Saved".
- Required behavior:
  - Introduce a monotonically increasing save-sequence (or an editable-revision
    counter incremented on every `pushCommand`). Capture the counter value when
    a save is dispatched. When the response returns, **only** apply
    `version`/`checklist`/`configSnapshot` and clear `isDirty` **if no edit
    happened after the save was dispatched**.
  - If edits happened after dispatch: apply `version` (+ `checklist`) but keep
    the newer local `draftConfig` and keep `isDirty:true`, so the autosave
    effect schedules another save.
  - Cancel/ignore superseded in-flight saves (AbortController or sequence check
    on resolve).
- Acceptance:
  - Edit → autosave dispatches (C0) → edit again before C0 resolves (C1) → C0
    resolves → `draftConfig` still reflects C1, `isDirty` true, a follow-up save
    persists C1. (Test must FAIL on current code.)
  - `back()` must also treat `autosaveStatus === "saving"` as a reason to warn
    before leaving, not only `isDirty`.

#### P0-2 Missing showroom lifecycle transitions
- Files: `backend/src/routes/adminShowroomRoutes.js`,
  `backend/src/lib/showroomService.js`, `frontend/src/admin/adminApi.js`,
  `frontend/src/admin/ShowroomsPage.jsx`, and the editor topbar in
  `frontend/src/admin/ShowroomEditorPage.jsx`.
- Problem: no endpoint changes `Showroom.status` after publish. Once
  `PUBLISHED`, a showroom is permanently public (DELETE is also blocked for
  non-DRAFT/ARCHIVED). The documented `DRAFT → PUBLISHED ↔ UNLISTED → ARCHIVED`
  lifecycle does not exist in code.
- Required behavior:
  - Add backend status-transition endpoint(s). Preferred shape:
    `POST /api/admin/showrooms/:id/status` with `{ status }` validated by a Zod
    enum, enforcing a transition allow-list:
    - `PUBLISHED → UNLISTED` (unlist), `UNLISTED → PUBLISHED` (relist),
    - `PUBLISHED → DRAFT` and `UNLISTED → DRAFT` (unpublish / restore-to-draft),
    - `PUBLISHED/UNLISTED/DRAFT → ARCHIVED` (archive),
    - `ARCHIVED → DRAFT` (restore).
    Reject illegal transitions with `409`.
  - `restore-to-draft` must leave the working copy usable (re-create a
    `ShowroomDraft` from `publishedConfig`/live fields if one does not exist,
    reusing `createShowroomDraft`).
  - Frontend: add row actions in `ShowroomsPage.jsx` (unpublish/unlist/relist/
    archive/restore) mirroring the existing Product lifecycle button pattern in
    `AdminApp.jsx`, and an Unpublish/Unlist control in the editor topbar next to
    Publish. Add `adminApi.js` helpers.
- Acceptance:
  - A PUBLISHED showroom can be unpublished back to DRAFT and no longer appears
    in the public `GET /api/showrooms` list.
  - Illegal transition (e.g. `ARCHIVED → PUBLISHED`) returns 409.
  - Every transition writes an audit event via the existing audit middleware.

### P1 — Major

#### P1-1 Publish validation ignores `environmentConfig`
- File: `backend/src/lib/showroomService.js` (`validateShowroomDraftForPublish`).
- Required: if `config.environmentConfig?.id` is set, load the `Environment`,
  and push a **blocking error** if it is missing, not `PUBLIC`, or its HDR
  source asset is not `READY` (mirror the placement-asset validation style and
  reuse `assertReadyAsset`). If `environmentConfig.id` is null/absent, no error.
- Acceptance: publishing a showroom whose selected environment was deleted or is
  non-READY fails validation with a clear `issue()` code (e.g.
  `ENVIRONMENT_NOT_READY`). Test must FAIL on current code.

#### P1-2 Broken marker display controls
- File: `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`
  (`MarkerDisplayControls`), consumers in
  `frontend/src/showroom-v2/viewer/WaypointMarker.jsx` and
  `frontend/src/showroom-v2/waypointNavigation.js`.
- Problem: control writes fields the viewer never reads:
  - "Marker labels" writes `showMarkerLabels`; viewer reads `markerLabelsEnabled`.
  - "Distance fade" writes `markerDistanceFade` (string); viewer reads
    `markerDistanceFadeEnabled` (bool) + `markerDistanceFadeRadius` (number).
  - "Occlusion" option value `hide_when_blocked`; viewer matches
    `hide_when_occluded`.
- Required: rewrite the control to read/write the canonical fields defined in
  `DEFAULT_NAVIGATION_CONFIG`. The occlusion option value must be
  `hide_when_occluded`. Distance-fade UI must set the boolean (+ radius if a
  radius input is added) that `computeMarkerOpacity` consumes.
- Acceptance: a unit test asserts the value written by the control equals the
  field key/shape consumed by `WaypointMarker.jsx` / `computeMarkerOpacity` /
  `shouldHideForOcclusion`. Test must FAIL on current code.

#### P1-3 No 409 conflict resolution UX
- File: `frontend/src/admin/ShowroomEditorPage.jsx` (`saveDraft`).
- Required: on `error.status === 409`, show a dialog offering **"Reload latest"**
  (refetch `getShowroomEditorData`, re-init store, discard local) and **"Keep my
  changes"** (refetch to obtain the current `version`, then re-save local config
  against it — i.e. force overwrite). Do not loop autosave against a stale
  version.
- Acceptance: two-tab scenario (tab B saves, tab A saves stale) — tab A gets a
  dialog with a working escape path; no infinite 409 loop.

#### P1-4 JWT-expiry (401) handled silently
- Files: `frontend/src/admin/adminApi.js` (error carries `status`),
  `frontend/src/admin/AdminApp.jsx`, `frontend/src/admin/ShowroomEditorPage.jsx`.
- Required: on `error.status === 401` from any editor request, surface a
  "Session expired — sign in again" dialog and route to the login screen without
  losing the current in-memory `draftConfig` (persist to a scratch key or keep
  the store mounted so the operator can retry after re-login).
- Acceptance: mocked 401 on autosave shows the re-auth prompt; local draft is
  not lost.

#### P1-5 Thumbnail docs/code mismatch — remove claim + dead code
- Files: `docs/02_ARCHITECTURE.md`, `docs/03_CURRENT_STATE.md` (thumbnail claims
  for Showroom V2), `frontend/src/showroom-v2/editor/thumbnailCapture.js`
  (unused `applySpawnCameraPose`, imported nowhere).
- Required: delete `thumbnailCapture.js` (confirm no import first) and edit the
  docs so they no longer state Showroom V2 has thumbnail capture/upload or a
  `Showroom.thumbnailAssetId`. Do not add a schema column.
- Acceptance: repo grep for `thumbnailCapture` and Showroom-thumbnail wording
  returns nothing; docs describe actual behavior.

### P2 — Medium

#### P2-1 Inconsistent destructive-action confirmation
- File: `frontend/src/admin/ShowroomEditorPage.jsx` (`PlacementActionMenu`
  remove, `LightInspector` delete). Waypoint delete already confirms.
- Required: make placement and ceiling-light deletion consistent — either a
  `ConfirmDialog` (match waypoint) or a post-delete "Undo" toast. Pick one
  pattern and apply it to all three.

#### P2-2 Publish does not delete the working copy (doc mismatch)
- Files: `backend/src/lib/showroomService.js` (`publishShowroomDraft`),
  `docs/02_ARCHITECTURE.md`.
- Required: decide and align. Given restore-to-draft (P0-2) now re-creates a
  draft on demand, prefer **deleting the `ShowroomDraft` inside the publish
  transaction** to match the doc, OR keep the draft and correct the doc. If the
  draft is kept, `restore-to-draft` must reset it from `publishedConfig`.
  Whichever is chosen, doc and code must agree and a test must assert it.

#### P2-3 PATCH-draft shallow-merge safety
- Files: `backend/src/routes/adminShowroomRoutes.js` (`patchDraftSchema`),
  `backend/src/lib/showroomService.js` (`patchShowroomDraft`).
- Problem: `config: z.record(z.unknown())` + top-level shallow merge means a
  partial `config` silently wipes whole sub-objects (e.g. `placements`).
- Required: guard against accidental data loss. Minimum: document + test that
  the API contract is "always full config", and add a defensive check that
  rejects a `config` missing required top-level keys (`placements`,
  `roomConfig`) with `400`. (Do not switch to deep-merge unless a partial-patch
  use case is introduced.)

#### P2-4 Undo stack flooded by keystrokes
- File: `frontend/src/stores/useShowroomEditorStore.js` (`pushCommand`,
  `updateConfig`/`updateRoomConfig`/etc.).
- Required: coalesce consecutive commands targeting the same field within a
  short window (e.g. same `label` + same target within ~500ms) into one undo
  entry, so typing a name/number does not evict transform history from the
  50-entry cap. TransformControls (mouse-up commit) already behaves; align text/
  number inputs.

---

## 3. Commands

Run from repo root unless noted. No new tooling is introduced by this spec.

```powershell
# Backend (routes, service, validation)
cd backend
npm ci
npm run prisma:generate
npm test

# Frontend (store, page, panels)
cd ../frontend
npm run test:unit
npm run lint
npm run build
npm run test:e2e:ci

# Full gate (see migration-baseline caveat in docs/05_DECISIONS.md)
cd ..
npm run release:verify
```

No Prisma migration is required by this spec (no schema columns added; thumbnail
column is explicitly NOT added).

---

## 4. Affected project structure

```text
backend/
  src/routes/adminShowroomRoutes.js      # + status-transition endpoint(s), patch guard
  src/lib/showroomService.js             # + env validation, transition helper, publish/draft decision
  test/showrooms-multiproduct.integration.test.js   # + lifecycle + env-validation + patch-guard tests
frontend/
  src/admin/ShowroomEditorPage.jsx       # save sequencing, 409 dialog, 401 handling, back() guard, delete confirms
  src/admin/ShowroomsPage.jsx            # lifecycle row actions
  src/admin/AdminApp.jsx                 # 401 → login routing
  src/admin/adminApi.js                  # lifecycle helpers; 401 surfacing
  src/stores/useShowroomEditorStore.js   # markSaved sequencing, undo coalescing
  src/admin/showroom-editor/WaypointsPanel.jsx      # fix marker display fields
  src/showroom-v2/editor/thumbnailCapture.js        # DELETE (dead code)
  tests/showroomEditorStore.test.js      # + save-race + undo-coalesce unit tests
  tests/showroom-v2-editor.spec.js       # + lifecycle + 409/401 e2e
docs/
  02_ARCHITECTURE.md, 03_CURRENT_STATE.md, 05_DECISIONS.md   # thumbnail + publish/draft + lifecycle wording
```

---

## 5. Code style & conventions

- Follow existing patterns; match surrounding code's naming, comment density,
  and idiom. No new dependencies, no framework changes.
- Backend: thin routes, logic in `showroomService.js`; Zod `.strict()` bodies;
  `ApiError(status, message, details)`; reuse `assertReadyAsset`, `issue()`,
  `showroomInclude`. Transitions run inside `prisma.$transaction` where they
  touch multiple rows and must emit audit events through existing middleware.
- Frontend: keep `THREE.Scene` as render representation only; PostgreSQL
  snapshot stays source of truth. Preserve `instanceLabel` as canonical
  placement label. Reuse `ConfirmDialog`, `AdminError`, `useToast`,
  `fetchJson`. Do not introduce a second state store.
- Do not remove legacy `Product.modelUrl` / `Environment.hdrUrl` columns.
- Asset keys remain safe relative paths; never store public URLs in the DB.

---

## 6. Testing strategy

Prove-It: for every P0/P1 fix, write the test **first** so it fails on current
`main`, then implement until green.

Required new/updated tests:

1. Store unit — autosave lost-update race (P0-1): stale save resolve must not
   clobber newer local edits; follow-up save persists latest.
2. Store unit — undo coalescing (P2-4): N keystrokes on one field collapse to 1
   undo entry.
3. Backend integration — lifecycle transitions (P0-2): each legal transition
   works and mutates public visibility; illegal transitions 409; audit events
   written.
4. Backend integration — environment publish validation (P1-1): publish fails
   when selected environment missing/non-READY/non-PUBLIC.
5. Backend integration — PATCH-draft guard (P2-3): partial config missing
   required keys is rejected 400.
6. Backend integration — publish/draft lifecycle (P2-2): assert the chosen
   working-copy behavior (deleted vs reset) and that restore-to-draft yields an
   editable draft.
7. Unit — marker display controls field mapping (P1-2): written field keys equal
   consumed field keys.
8. E2E — 409 conflict dialog (P1-3) and 401 re-auth (P1-4) provide a working
   escape path without data loss.
9. E2E — showroom lifecycle row actions in `ShowroomsPage` (unpublish/archive/
   restore) drive the backend transitions.

Keep all existing passing tests green (`showroom-v2-editor.spec.js`,
`showroomEditorStore.test.js`, `showroomWaypoints.integration.test.js`,
`showrooms-multiproduct.integration.test.js`, `showroom-editor-ux.spec.js`,
`showroomScenePerformance.test.js`).

---

## 7. Boundaries

Always:
- Write the failing test before the fix for P0/P1 items.
- Keep draft/publish separation, undo/redo, and the scene renderer intact.
- Update `docs/02_ARCHITECTURE.md` / `03_CURRENT_STATE.md` / `05_DECISIONS.md`
  whenever a fix changes documented behavior (lifecycle, publish/draft,
  thumbnail).
- Emit audit events for every new state-changing endpoint.

Ask first:
- Any change that would add a Prisma migration (this spec assumes none).
- Changing the PATCH-draft contract to real deep-merge (P2-3 default is
  full-config + guard, not deep-merge).
- Adding an `UNLISTED`-specific public viewer behavior beyond what
  `docs/02_ARCHITECTURE.md` already states (direct ID may return PUBLISHED and
  UNLISTED).

Never:
- Add a `Showroom.thumbnailAssetId` column or a thumbnail capture feature under
  this spec (explicitly out of scope).
- Remove legacy `Product.modelUrl` / `Environment.hdrUrl` columns.
- Extend the test-only `x-admin-api-key` auth path to non-test environments.
- Store public asset URLs or unsafe paths in the database.
- Reintroduce a `label` field on placements (canonical is `instanceLabel`).

---

## 8. Plan (phase order)

1. **Phase 0 — Blockers**: P0-1 (save sequencing + back() guard), P0-2
   (lifecycle endpoints + UI).
2. **Phase 1 — Correctness & form UX**: P1-1 env validation, P1-2 marker fields,
   P1-3 409 dialog, P1-4 401 handling, P1-5 thumbnail cleanup.
3. **Phase 2 — Refactor/consistency**: P2-1 confirm consistency, P2-2 publish/
   draft decision, P2-3 patch guard, P2-4 undo coalescing.
4. **Phase 3 — Tests**: complete the test matrix in §6; run the full gate.

Each phase must leave the suite green before the next begins.
