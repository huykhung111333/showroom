# Showroom V2 Editor Hardening — Implementation Plan

Generated from `SPEC_showroom_editor_hardening.md`. Created 2026-07-02.

> The repo's existing `tasks/plan.md` / `tasks/todo.md` belong to the historical
> Guided Waypoints feature and are left untouched. This plan uses distinct
> filenames.

Canonical project status lives in `docs/03_CURRENT_STATE.md`. Update
`docs/02_ARCHITECTURE.md` / `03_CURRENT_STATE.md` / `05_DECISIONS.md` as tasks
change documented behavior.

Legend: 🔲 Remaining · 🟡 In progress · ✅ Done

---

## Dependency graph

```
Phase 0 (blockers)
  T1  save-sequencing guard (store + page)         ─┐  (both touch ShowroomEditorPage.saveDraft
  T2a lifecycle endpoints (backend)                 │   and store; T1 lands the saveDraft refactor
  T2b lifecycle UI (frontend, needs T2a)            │   that T5/T6/T8 build on)
                                                     │
Phase 1 (correctness & form UX)                      │
  T3  env publish validation (backend)   ── indep    │
  T4  marker display fields (frontend)   ── indep    │
  T5  409 conflict dialog (frontend)     ◀───────────┘  depends on T1
  T6  401 re-auth handling (frontend)    ◀── depends on T5 (shared dialog/routing)
  T7  thumbnail cleanup (delete + docs)  ── indep

Phase 2 (refactor/consistency)
  T8  destructive-action confirm (frontend) ◀── depends on T5/T6 (same file region)
  T9  publish/draft working-copy decision (backend) ◀── depends on T2a (restore-to-draft)
  T10 patch-draft guard (backend)        ── indep (coordinate with T9, same file)
  T11 undo coalescing (store)            ◀── depends on T1 (same store)

Phase 3
  T12 test matrix completion + full gate ◀── depends on all
```

Serialization rule: tasks touching `ShowroomEditorPage.jsx` (T1 → T5 → T6 → T8)
land in that order to avoid churn. Backend service tasks (T2a → T9, and T3, T10)
coordinate on `showroomService.js`.

Vertical slicing: every task delivers one complete path (backend + frontend +
test where applicable) rather than a horizontal layer.

---

## Phase 0 — Blockers

### T1 — Autosave lost-update guard (P0-1)
- Files: `frontend/src/stores/useShowroomEditorStore.js` (`markSaved`, add an
  edit-revision counter incremented in `pushCommand`),
  `frontend/src/admin/ShowroomEditorPage.jsx` (`saveDraft`, autosave effect,
  `back()`).
- Vertical: store guard + page save flow + leave-guard, proven by a store unit
  test.
- Acceptance:
  - Dispatch save at revision R; if current revision > R when response resolves,
    apply only `version`/`checklist`, keep local `draftConfig`, keep
    `isDirty:true`, and reschedule a save.
  - `back()` warns when `autosaveStatus === "saving"` even if `isDirty` is false.
- Verify: new test in `frontend/tests/showroomEditorStore.test.js` fails on
  current `main`, passes after. `cd frontend && npm run test:unit`.

### T2a — Showroom lifecycle endpoints (P0-2, backend)
- Files: `backend/src/routes/adminShowroomRoutes.js` (new
  `POST /:id/status`, Zod enum body, transition allow-list, 409 on illegal),
  `backend/src/lib/showroomService.js` (transition helper; `restore-to-draft`
  re-creates a draft from `publishedConfig`/live fields via `createShowroomDraft`
  when absent).
- Allow-list: `PUBLISHED→UNLISTED`, `UNLISTED→PUBLISHED`, `PUBLISHED→DRAFT`,
  `UNLISTED→DRAFT`, `{PUBLISHED,UNLISTED,DRAFT}→ARCHIVED`, `ARCHIVED→DRAFT`.
- Acceptance: legal transitions mutate `status` (+ clear `publishedAt` on
  unpublish); unlisting removes it from public `GET /api/showrooms`; illegal
  transition returns 409; every transition emits an audit event.
- Verify: `backend/test/showrooms-multiproduct.integration.test.js` cases green.
  `cd backend && npm test`.

### T2b — Showroom lifecycle UI (P0-2, frontend, needs T2a)
- Files: `frontend/src/admin/adminApi.js` (helpers:
  `setShowroomStatus`/`unpublishShowroom`/`unlistShowroom`/`relistShowroom`/
  `archiveShowroom`/`restoreShowroom`), `frontend/src/admin/ShowroomsPage.jsx`
  (row actions mirroring the Product lifecycle pattern in `AdminApp.jsx`),
  `frontend/src/admin/ShowroomEditorPage.jsx` (Unpublish/Unlist control in the
  topbar next to Publish).
- Acceptance: from the list, a PUBLISHED showroom can be unpublished/unlisted/
  archived/restored; disabled states reflect the allow-list; toast + optimistic
  status update on success; `AdminError` on failure.
- Verify: e2e in `frontend/tests/showroom-v2-editor.spec.js` (or a new
  `showroom-lifecycle.spec.js`). `cd frontend && npm run test:e2e:ci`.

**Checkpoint 0:** `cd backend && npm test` + `cd frontend && npm run test:unit`
green; manually confirm a published showroom can be taken offline end-to-end.

---

## Phase 1 — Correctness & form UX

### T3 — Environment publish validation (P1-1)
- File: `backend/src/lib/showroomService.js`
  (`validateShowroomDraftForPublish`).
- Vertical: if `config.environmentConfig?.id` set, load `Environment`; push a
  blocking `issue("ENVIRONMENT_NOT_READY", ...)` when missing / not `PUBLIC` /
  HDR asset not `READY` (reuse `assertReadyAsset`). Null id ⇒ no error.
- Acceptance: publish fails for deleted/non-READY/non-PUBLIC selected env;
  passes when none selected.
- Verify: backend integration test fails on `main`, passes after.

### T4 — Marker display controls field mapping (P1-2)
- File: `frontend/src/admin/showroom-editor/WaypointsPanel.jsx`
  (`MarkerDisplayControls`).
- Vertical: read/write canonical `DEFAULT_NAVIGATION_CONFIG` fields —
  `markerLabelsEnabled`, `markerDistanceFadeEnabled` (+ `markerDistanceFadeRadius`
  if a radius control is added), occlusion option value `hide_when_occluded`.
- Acceptance: unit test asserts written keys equal keys consumed by
  `WaypointMarker.jsx` / `computeMarkerOpacity` / `shouldHideForOcclusion`;
  fails on `main`, passes after.
- Verify: `cd frontend && npm run test:unit`.

### T5 — 409 conflict dialog (P1-3, needs T1)
- File: `frontend/src/admin/ShowroomEditorPage.jsx` (`saveDraft`).
- Vertical: on `error.status === 409`, show a `ConfirmDialog`-style choice —
  "Reload latest" (refetch `getShowroomEditorData`, re-init store) vs "Keep my
  changes" (refetch current `version`, re-save local config). No autosave loop
  against a stale version.
- Acceptance: two-tab conflict yields a working escape path; no infinite 409.
- Verify: e2e conflict scenario.

### T6 — 401 re-auth handling (P1-4, needs T5)
- Files: `frontend/src/admin/adminApi.js`, `frontend/src/admin/AdminApp.jsx`,
  `frontend/src/admin/ShowroomEditorPage.jsx`.
- Vertical: on `error.status === 401`, surface "Session expired — sign in again"
  and route to login without losing in-memory `draftConfig`.
- Acceptance: mocked 401 on autosave shows re-auth prompt; local draft retained.
- Verify: e2e / unit as feasible.

### T7 — Thumbnail cleanup (P1-5)
- Files: delete `frontend/src/showroom-v2/editor/thumbnailCapture.js` (confirm no
  import first); edit `docs/02_ARCHITECTURE.md`, `docs/03_CURRENT_STATE.md` to
  drop Showroom V2 thumbnail capture/`thumbnailAssetId` claims.
- Acceptance: grep for `thumbnailCapture` and Showroom-thumbnail wording returns
  nothing; docs match reality. No schema column added.
- Verify: `cd frontend && npm run build` still passes.

**Checkpoint 1:** full frontend + backend suites green; manually exercise
publish-with-bad-env (blocked), marker controls (viewer reflects them), 409/401
dialogs.

---

## Phase 2 — Refactor / consistency

### T8 — Destructive-action confirmation consistency (P2-1, needs T5/T6)
- File: `frontend/src/admin/ShowroomEditorPage.jsx` (`PlacementActionMenu`
  remove, `LightInspector` delete).
- Vertical: apply one pattern (ConfirmDialog or post-delete Undo toast) to
  placement + light deletion, matching waypoint delete.
- Acceptance: all three destructive actions behave consistently.
- Verify: e2e/unit smoke.

### T9 — Publish/draft working-copy decision (P2-2, needs T2a)
- Files: `backend/src/lib/showroomService.js` (`publishShowroomDraft`),
  `docs/02_ARCHITECTURE.md`, `docs/05_DECISIONS.md`.
- Vertical: choose delete-draft-in-publish-transaction (preferred, matches doc;
  restore-to-draft from T2a recreates on demand) OR keep-and-correct-doc; make
  code + doc agree; add a decision note.
- Acceptance: integration test asserts the chosen behavior and that
  restore-to-draft yields an editable draft.
- Verify: `cd backend && npm test`.

### T10 — PATCH-draft guard (P2-3)
- Files: `backend/src/routes/adminShowroomRoutes.js` (`patchDraftSchema`),
  `backend/src/lib/showroomService.js` (`patchShowroomDraft`).
- Vertical: reject a `config` missing required top-level keys (`placements`,
  `roomConfig`) with 400; document the "always full config" contract. No
  deep-merge switch.
- Acceptance: integration test — partial config rejected 400; full config still
  works.
- Verify: `cd backend && npm test`.

### T11 — Undo coalescing (P2-4, needs T1)
- File: `frontend/src/stores/useShowroomEditorStore.js` (`pushCommand` +
  `updateConfig`/`updateRoomConfig`/etc.).
- Vertical: coalesce consecutive same-field commands within ~500ms into one undo
  entry so typing doesn't evict transform history.
- Acceptance: unit test — N keystrokes on one field collapse to 1 undo entry;
  transform commits stay separate.
- Verify: `cd frontend && npm run test:unit`.

**Checkpoint 2:** suites green; undo history sane after typing; delete flows
consistent.

---

## Phase 3 — Test matrix & gate

### T12 — Complete test matrix + full gate
- Ensure all SPEC §6 tests exist and pass; then run the release gate.
- Verify: `npm run release:verify` (the migration-baseline caveat in
  `docs/05_DECISIONS.md` may remain the only failure).

**Final checkpoint:** all P0/P1/P2 acceptance criteria met; docs updated;
`docs/03_CURRENT_STATE.md` reflects the hardened editor.

---

## Risks / watch-list

- ShowroomEditorPage.jsx is 3197 lines; T1/T5/T6/T8 all edit it — land in order,
  keep diffs surgical, do not opportunistically refactor mid-task.
- T2a `restore-to-draft` and T9 both touch draft lifecycle — settle T9's
  delete-vs-keep decision before finishing T2a's restore path so they don't
  contradict.
- No Prisma migration is expected; if one becomes necessary, stop and ask
  (per SPEC boundaries).
