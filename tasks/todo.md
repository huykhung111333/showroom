# Admin Create/Edit UI/UX — Phase 1 Task List

**Branch:** codex/admin-walk-speed
**Plan:** tasks/plan.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1.2 — Styled ConfirmDialog *(implement first — no deps)*

- [x] `AdminCommon.jsx`: add `useRef` to imports
- [x] `AdminCommon.jsx`: add `ConfirmDialog` component using `<dialog>` + `showModal()`
- [x] `index.css`: add `.admin-dialog`, `.admin-dialog::backdrop`, `.admin-dialog-inner`, `.admin-dialog-title`, `.admin-dialog-desc`, `.admin-dialog-actions`
- [x] `ProductEditorPage.jsx`: replace `window.confirm` with `ConfirmDialog` (add `showDeleteConfirm` state)
- [x] `EnvironmentPages.jsx`: replace `window.confirm` with `ConfirmDialog`
- [x] `AssetPages.jsx`: replace `window.confirm` with `ConfirmDialog`
- [x] `RoomTemplatesPage.jsx`: replace `window.confirm` with `ConfirmDialog`
- [x] Verify: `cd frontend && npm run lint && npm run build` — pass

---

## Task 1.4 — FormSkeleton Loaders *(no deps)*

- [x] `AdminCommon.jsx`: add `FormSkeleton` component using existing `.skeleton` class
- [x] `index.css`: add `.admin-form-skeleton { display: grid; gap: 1rem; }`
- [x] `ProductEditorPage.jsx`: replace loading text with `<FormSkeleton rows={5} />`
- [x] `EnvironmentPages.jsx`: replace loading text with `<FormSkeleton rows={5} />`
- [x] `AssetPages.jsx`: replace loading text with `<FormSkeleton rows={4} />`
- [x] `ShowroomPages.jsx`: replace loading text with `<FormSkeleton rows={4} />`
- [x] `RoomTemplatesPage.jsx`: replace loading text with `<FormSkeleton rows={3} />`
- [x] Verify: `cd frontend && npm run lint && npm run build` — pass

---

## Task 1.5 — Toast Notification System *(no deps)*

- [x] `AdminCommon.jsx`: add `createContext`, `useContext`, `useCallback` to imports
- [x] `AdminCommon.jsx`: add `ToastProvider` component + `useToast` hook
- [x] `AdminApp.jsx`: import `ToastProvider`, wrap return JSX with `<ToastProvider>`
- [x] `index.css`: add `.admin-toast-stack`, `.admin-toast`, `.admin-toast--success/error/info`, `.admin-toast-close`, `@keyframes admin-toast-in`
- [x] `ProductEditorPage.jsx`: use `useToast()`; replace `state.success` text; remove `success` from state shape
- [x] `EnvironmentPages.jsx`: use `useToast()`; replace `state.success` text
- [x] `AssetPages.jsx`: use `useToast()`; replace success text patterns
- [x] `RoomTemplatesPage.jsx`: use `useToast()`; replace success text
- [x] `ShowroomPages.jsx`: use `useToast()`; replace success text
- [x] Verify: `cd frontend && npm run lint && npm run build` — pass

---

## Task 1.1 — Navigation Guard *(depends on Task 1.2 ConfirmDialog)*

- [x] `AdminCommon.jsx`: add `useCallback` to imports (if not already added by 1.5)
- [x] `AdminCommon.jsx`: add `useNavigationGuard(isDirty, onNavigate)` hook
- [x] `EnvironmentPages.jsx`: add `savedFormRef`, `isDirty` tracking; use `useNavigationGuard`; render `ConfirmDialog` for pending navigation
- [x] `ProductEditorPage.jsx`: add `savedFormRef`, `isDirty` tracking; use `useNavigationGuard`; render `ConfirmDialog`
- [x] `AssetPages.jsx` (AssetEditorPage): add `savedFormRef`, `isDirty`, `useNavigationGuard`
- [x] `RoomTemplatesPage.jsx` (editor section): add dirty tracking + guard for template create/edit form
- [x] Verify: `cd frontend && npm run lint && npm run build` — pass
- [x] Manual: edit a field → click sidebar link → guard dialog appears

---

## Task 1.3 — Field-level Error Display *(depends on CSS from 1.2)*

- [x] `productEditorModel.js`: refactor `validateProductForm()` to return `{ fieldErrors, formErrors }` instead of `string[]`
- [x] `AdminCommon.jsx`: add `FieldError` component
- [x] `index.css`: add `.admin-field-error { margin: 0.25rem 0 0; font-size: 11px; color: var(--adm-red); }`
- [x] `ProductEditorPage.jsx`: destructure `{ fieldErrors, formErrors }` from validate; pass `formErrors` to `ValidationSummary`; add `<FieldError>` under id, name, modelKey inputs
- [x] `ProductEditors.jsx`: add `<FieldError>` in sub-editors where applicable
- [x] `EnvironmentPages.jsx`: refactor local `validate()` to return `{ fieldErrors, formErrors }`; add `<FieldError>` under id, name, hdrKey fields
- [x] Verify: `cd frontend && npm run lint && npm run build` — pass
- [x] Manual: open Product create → Save with empty fields → red text under ID, Name, Model Key

---

## Phase 1 Checkpoint

- [x] `cd frontend && npm run lint` — 0 errors
- [x] `cd frontend && npm run build` — dist/ produced, no errors
- [x] Smoke-test: navigation guard works in EnvironmentEditor
- [x] Smoke-test: delete shows styled dialog (not browser prompt)
- [x] Smoke-test: save shows green toast, auto-dismisses
- [x] Smoke-test: invalid form shows per-field error text
- [x] Smoke-test: loading shows skeleton rows
