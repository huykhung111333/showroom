# Showroom V2 Editor Hardening — Todo

From `SPEC_showroom_editor_hardening.md` / `tasks/plan_showroom_editor_hardening.md`.
Created 2026-07-02. Legend: [ ] remaining · [~] in progress · [x] done.

Order matters where noted (shared files). Write the failing test first for every
P0/P1 item.

## Phase 0 — Blockers
- [x] **T1** Autosave lost-update guard (P0-1) — edit-revision counter in
  `useShowroomEditorStore.js`; guard `markSaved`; `saveDraft`/autosave/`back()`
  in `ShowroomEditorPage.jsx`. Test: `showroomEditorStore.test.js` race case.
- [x] **T2a** Lifecycle endpoints (P0-2, backend) — `POST /:id/status` +
  transition allow-list + restore-to-draft in `adminShowroomRoutes.js` /
  `showroomService.js`; audit events. Test: multiproduct integration.
- [x] **T2b** Lifecycle UI (P0-2, needs T2a) — `adminApi.js` helpers,
  `ShowroomsPage.jsx` row actions, editor topbar Unpublish/Unlist. Test: e2e.
- [x] **Checkpoint 0** — backend + unit green; published showroom can go offline.

## Phase 1 — Correctness & form UX
- [x] **T3** Environment publish validation (P1-1) — `showroomService.js`
  `validateShowroomDraftForPublish`. Test: backend integration.
- [x] **T4** Marker display fields (P1-2) — `WaypointsPanel.jsx`
  `MarkerDisplayControls` → canonical fields; occlusion `hide_when_occluded`.
  Test: unit field-mapping.
- [x] **T5** 409 conflict dialog (P1-3, needs T1) — `ShowroomEditorPage.jsx`
  `saveDraft`. Test: e2e two-tab conflict.
- [x] **T6** 401 re-auth (P1-4, needs T5) — `adminApi.js` / `AdminApp.jsx` /
  `ShowroomEditorPage.jsx`. Test: mocked 401.
- [x] **T7** Thumbnail cleanup (P1-5) — delete `thumbnailCapture.js`; fix
  `docs/02_ARCHITECTURE.md`, `docs/03_CURRENT_STATE.md`.
- [x] **Checkpoint 1** — full suites green; env-block/marker/409/401 verified.

## Phase 2 — Refactor / consistency
- [x] **T8** Destructive-action confirm consistency (P2-1, needs T5/T6) —
  placement + light delete in `ShowroomEditorPage.jsx`.
- [x] **T9** Publish/draft working-copy decision (P2-2, needs T2a) —
  `publishShowroomDraft` + docs + decision note. Test: integration.
- [x] **T10** PATCH-draft guard (P2-3) — reject partial config 400 in
  `adminShowroomRoutes.js` / `showroomService.js`. Test: integration.
- [x] **T11** Undo coalescing (P2-4, needs T1) — `pushCommand` in
  `useShowroomEditorStore.js`. Test: unit coalesce.
- [x] **Checkpoint 2** — suites green; undo sane; delete flows consistent.

## Phase 3 — Test matrix & gate
- [x] **T12** Test matrix: backend `npm test` 141/141, frontend `npm run test:unit`
  272/272. NOTE: `npm run build` and full `npm run lint` are blocked by a
  PRE-EXISTING WIP JSX syntax error in `SettingsPanel.jsx:197` (unrelated
  Product-editor file, never touched here) — owner must fix before the build gate
  can pass. All files authored/edited by this work lint clean in isolation.
- [x] **Final checkpoint** — all P0/P1/P2 acceptance criteria met; docs updated.
