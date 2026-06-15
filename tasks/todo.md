# Admin Create/Edit UI/UX — Phase 1 Task List

**Branch:** codex/admin-walk-speed
**Plan:** tasks/plan.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1.2 — Styled ConfirmDialog *(implement first — no deps)*

- [ ] `AdminCommon.jsx`: add `useRef` to imports
- [ ] `AdminCommon.jsx`: add `ConfirmDialog` component using `<dialog>` + `showModal()`
- [ ] `index.css`: add `.admin-dialog`, `.admin-dialog::backdrop`, `.admin-dialog-inner`, `.admin-dialog-title`, `.admin-dialog-desc`, `.admin-dialog-actions`
- [ ] `ProductEditorPage.jsx`: replace `window.confirm` with `ConfirmDialog` (add `showDeleteConfirm` state)
- [ ] `EnvironmentPages.jsx`: replace `window.confirm` with `ConfirmDialog`
- [ ] `AssetPages.jsx`: replace `window.confirm` with `ConfirmDialog`
- [ ] `RoomTemplatesPage.jsx`: replace `window.confirm` with `ConfirmDialog`
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass

---

## Task 1.4 — FormSkeleton Loaders *(no deps)*

- [ ] `AdminCommon.jsx`: add `FormSkeleton` component using existing `.skeleton` class
- [ ] `index.css`: add `.admin-form-skeleton { display: grid; gap: 1rem; }`
- [ ] `ProductEditorPage.jsx`: replace loading text with `<FormSkeleton rows={5} />`
- [ ] `EnvironmentPages.jsx`: replace loading text with `<FormSkeleton rows={5} />`
- [ ] `AssetPages.jsx`: replace loading text with `<FormSkeleton rows={4} />`
- [ ] `ShowroomPages.jsx`: replace loading text with `<FormSkeleton rows={4} />`
- [ ] `RoomTemplatesPage.jsx`: replace loading text with `<FormSkeleton rows={3} />`
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass

---

## Task 1.5 — Toast Notification System *(no deps)*

- [ ] `AdminCommon.jsx`: add `createContext`, `useContext`, `useCallback` to imports
- [ ] `AdminCommon.jsx`: add `ToastProvider` component + `useToast` hook
- [ ] `AdminApp.jsx`: import `ToastProvider`, wrap return JSX with `<ToastProvider>`
- [ ] `index.css`: add `.admin-toast-stack`, `.admin-toast`, `.admin-toast--success/error/info`, `.admin-toast-close`, `@keyframes admin-toast-in`
- [ ] `ProductEditorPage.jsx`: use `useToast()`; replace `state.success` text; remove `success` from state shape
- [ ] `EnvironmentPages.jsx`: use `useToast()`; replace `state.success` text
- [ ] `AssetPages.jsx`: use `useToast()`; replace success text patterns
- [ ] `RoomTemplatesPage.jsx`: use `useToast()`; replace success text
- [ ] `ShowroomPages.jsx`: use `useToast()`; replace success text
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass

---

## Task 1.1 — Navigation Guard *(depends on Task 1.2 ConfirmDialog)*

- [ ] `AdminCommon.jsx`: add `useCallback` to imports (if not already added by 1.5)
- [ ] `AdminCommon.jsx`: add `useNavigationGuard(isDirty, onNavigate)` hook
- [ ] `EnvironmentPages.jsx`: add `savedFormRef`, `isDirty` tracking; use `useNavigationGuard`; render `ConfirmDialog` for pending navigation
- [ ] `ProductEditorPage.jsx`: add `savedFormRef`, `isDirty` tracking; use `useNavigationGuard`; render `ConfirmDialog`
- [ ] `AssetPages.jsx` (AssetEditorPage): add `savedFormRef`, `isDirty`, `useNavigationGuard`
- [ ] `RoomTemplatesPage.jsx` (editor section): add dirty tracking + guard for template create/edit form
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: edit a field → click sidebar link → guard dialog appears

---

## Task 1.3 — Field-level Error Display *(depends on CSS from 1.2)*

- [ ] `productEditorModel.js`: refactor `validateProductForm()` to return `{ fieldErrors, formErrors }` instead of `string[]`
- [ ] `AdminCommon.jsx`: add `FieldError` component
- [ ] `index.css`: add `.admin-field-error { margin: 0.25rem 0 0; font-size: 11px; color: var(--adm-red); }`
- [ ] `ProductEditorPage.jsx`: destructure `{ fieldErrors, formErrors }` from validate; pass `formErrors` to `ValidationSummary`; add `<FieldError>` under id, name, modelKey inputs
- [ ] `ProductEditors.jsx`: add `<FieldError>` in sub-editors where applicable
- [ ] `EnvironmentPages.jsx`: refactor local `validate()` to return `{ fieldErrors, formErrors }`; add `<FieldError>` under id, name, hdrKey fields
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: open Product create → Save with empty fields → red text under ID, Name, Model Key

---

## Phase 1 Checkpoint

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — dist/ produced, no errors
- [ ] Smoke-test: navigation guard works in EnvironmentEditor
- [ ] Smoke-test: delete shows styled dialog (not browser prompt)
- [ ] Smoke-test: save shows green toast, auto-dismisses
- [ ] Smoke-test: invalid form shows per-field error text
- [ ] Smoke-test: loading shows skeleton rows
