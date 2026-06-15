# Phase 1 — Admin Create/Edit UI/UX Foundation Fixes

**Created:** 2026-06-15
**Branch:** codex/admin-walk-speed (current)
**Scope:** Admin dashboard only — no backend/DB changes, no new npm packages.

---

## Context

The admin dashboard Create/Edit pages have five critical UX failures:

1. Unsaved changes are silently discarded on navigation (no guard).
2. Destructive confirmations use `window.confirm()` — not styleable, not accessible.
3. Validation errors appear only in a summary block far from the offending field.
4. Loading states show plain text; the `.skeleton` CSS class exists but is unused here.
5. Success messages are static inline text that never auto-dismiss.

---

## Architecture notes

- **Custom router:** `navigateTo()` + `window.history.pushState`. All editors receive
  `onNavigate` as a prop. No React Router.
- **`window.confirm()` call sites (4):**
  - `ProductEditorPage.jsx:107` — delete product
  - `EnvironmentPages.jsx:104` — delete environment
  - `AssetPages.jsx:182` — delete asset
  - `RoomTemplatesPage.jsx:32` — delete room template
- **`validateProductForm()`** in `productEditorModel.js` returns `string[]` today.
  Must be refactored to `{ fieldErrors: Record<string, string|null>, formErrors: string[] }`.
- **`.skeleton`** CSS class already exists globally in `index.css` (~line 271). Reuse directly.
- **No existing** modal, dialog, or toast CSS in the admin section — must be added.

---

## Dependency graph

```
CSS additions (index.css)
    ├─ Task 1.2: ConfirmDialog  ──────────────────┐
    ├─ Task 1.4: FormSkeleton                     │
    └─ Task 1.5: Toast System                     ▼
                                    Task 1.1: Navigation Guard
Task 1.3: Field-level Errors (independent — runs after CSS additions)
```

Implementation order: **1.2 → 1.4 → 1.5 → 1.1 → 1.3**

---

## Task 1.2 — Styled ConfirmDialog

**Problem:** `window.confirm()` — browser-native, not styleable, not accessible, blocked in iframes.

**Solution:** `<ConfirmDialog>` using HTML `<dialog>` element with `showModal()`.

### API

```jsx
<ConfirmDialog
  title="Delete environment?"
  description="This cannot be undone."   // optional
  confirmLabel="Delete"                  // default "Confirm"
  confirmVariant="danger"                // "danger" | "default"
  onConfirm={fn}
  onCancel={fn}
/>
```

### Implementation

**`AdminCommon.jsx`** — add `useRef` to imports, add component:
```jsx
export function ConfirmDialog({ title, description, confirmLabel = "Confirm",
                                 confirmVariant = "default", onConfirm, onCancel }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="admin-dialog" onCancel={onCancel}>
      <div className="admin-dialog-inner">
        <h3 className="admin-dialog-title">{title}</h3>
        {description && <p className="admin-dialog-desc">{description}</p>}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="button"
            className={confirmVariant === "danger" ? "admin-danger-button" : ""}
            onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
```

**`index.css`** — add after existing admin button styles:
```css
.admin-dialog {
  border: 1px solid var(--adm-border-2); border-radius: 10px;
  background: var(--adm-card); color: var(--adm-text);
  padding: 0; max-width: min(28rem, calc(100vw - 2rem));
  box-shadow: 0 24px 64px rgba(0,0,0,0.5);
}
.admin-dialog::backdrop { background: rgba(0,0,0,0.6); }
.admin-dialog-inner { padding: 1.5rem; display: grid; gap: 1rem; }
.admin-dialog-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--adm-text); }
.admin-dialog-desc  { margin: 0; font-size: 12px; color: var(--adm-muted); line-height: 1.55; }
.admin-dialog-actions { display: flex; gap: 0.5rem; justify-content: flex-end; padding-top: 0.25rem; }
```

**4 consumer files** — pattern to apply at each `window.confirm()` call site:

```jsx
// Before:
async function remove() {
  if (!window.confirm(`Delete environment "${environmentId}"?`)) return;
  // ... delete logic
}

// After:
const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

async function remove() {
  // ... delete logic (moved from inside confirm)
}

// In JSX:
{showDeleteConfirm && (
  <ConfirmDialog
    title={`Delete "${environmentId}"?`}
    description="This action cannot be undone."
    confirmLabel="Delete"
    confirmVariant="danger"
    onConfirm={() => { setShowDeleteConfirm(false); remove(); }}
    onCancel={() => setShowDeleteConfirm(false)}
  />
)}
<button onClick={() => setShowDeleteConfirm(true)}>Delete</button>
```

### Acceptance criteria
- All 4 delete actions show a styled dark modal (not browser prompt)
- Escape key / Cancel button closes without action
- `<dialog>` native focus trap keeps keyboard inside

---

## Task 1.1 — Navigation Guard

**Problem:** Navigating away from any editor with unsaved changes silently discards work.

**Solution:** `useNavigationGuard(isDirty, onNavigate)` hook. Intercepts in-app navigation
and `beforeunload`.

### Dirty tracking (apply in each editor)

```js
const savedFormRef = useRef(null);
// Set after load: savedFormRef.current = form;
// Set after save: savedFormRef.current = form;

const isDirty = useMemo(() => {
  if (!savedFormRef.current) return false;
  return JSON.stringify(form) !== JSON.stringify(savedFormRef.current);
}, [form]);
```

### Hook in `AdminCommon.jsx`

```js
export function useNavigationGuard(isDirty, onNavigate) {
  const [pendingPath, setPendingPath] = useState(null);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const navigate = useCallback((path) => {
    if (isDirty) setPendingPath(path);
    else onNavigate(path);
  }, [isDirty, onNavigate]);

  const confirmLeave  = useCallback(() => { if (pendingPath) { onNavigate(pendingPath); setPendingPath(null); } }, [pendingPath, onNavigate]);
  const cancelLeave   = useCallback(() => setPendingPath(null), []);

  return { navigate, pendingPath, confirmLeave, cancelLeave };
}
```

Add `useCallback` to `AdminCommon.jsx` imports.

### Usage in each editor

```jsx
const { navigate, pendingPath, confirmLeave, cancelLeave } =
  useNavigationGuard(isDirty, onNavigate);

return (
  <>
    {pendingPath && (
      <ConfirmDialog
        title="Leave without saving?"
        description="Your changes will be lost if you leave now."
        confirmLabel="Leave"
        confirmVariant="danger"
        onConfirm={confirmLeave}
        onCancel={cancelLeave}
      />
    )}
    {/* rest of the form — use `navigate` instead of `onNavigate` inside the component */}
  </>
);
```

**Important:** Redirect after a successful save should still call the original `onNavigate`
(not `navigate`), because `savedFormRef.current` is updated before the redirect, making
`isDirty` false — so it would call `onNavigate` directly anyway.

### Files
`AdminCommon.jsx`, `EnvironmentPages.jsx`, `ProductEditorPage.jsx`,
`AssetPages.jsx` (AssetEditorPage only), `RoomTemplatesPage.jsx` (editor part)

---

## Task 1.4 — FormSkeleton Loaders

**Problem:** All loading states show `<p className="admin-muted">Loading...</p>`.
The `.skeleton` CSS class exists globally but is unused in admin forms.

### Component in `AdminCommon.jsx`

```jsx
export function FormSkeleton({ rows = 4 }) {
  return (
    <div className="admin-form-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: "grid", gap: "0.35rem" }}>
          <div className="skeleton" style={{ width: `${30 + (i % 3) * 10}%`, height: "11px" }} />
          <div className="skeleton" style={{ height: "34px" }} />
        </div>
      ))}
    </div>
  );
}
```

Add one CSS rule in `index.css`: `.admin-form-skeleton { display: grid; gap: 1rem; }`

### Apply pattern (all editors with `state.loading`)
Replace `{state.loading && <p className="admin-muted">Loading...</p>}` with
`{state.loading && <FormSkeleton rows={5} />}`.

---

## Task 1.5 — Toast Notification System

**Problem:** Success messages are static inline text. They pile up and never dismiss.

### `AdminCommon.jsx` additions

```jsx
import { createContext, useContext, useCallback } from "react";
const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const addToast = useCallback((message, variant = "success") => {
    const id = crypto.randomUUID();
    setToasts(prev => [...prev, { id, message, variant }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000);
  }, []);
  return (
    <ToastContext.Provider value={addToast}>
      {children}
      <div className="admin-toast-stack" role="log" aria-live="polite" aria-atomic="false">
        {toasts.map(t => (
          <div key={t.id} className={`admin-toast admin-toast--${t.variant}`} role="status">
            <span>{t.message}</span>
            <button className="admin-toast-close" aria-label="Dismiss"
              onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}>×</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);
```

### `AdminApp.jsx` — wrap return

```jsx
import { ToastProvider } from "./AdminCommon";
// wrap: return <ToastProvider><div className="admin-shell">...</div></ToastProvider>;
```

### `index.css` additions

```css
.admin-toast-stack {
  position: fixed; bottom: 1.5rem; right: 1.5rem; z-index: 200;
  display: grid; gap: 0.5rem; width: min(22rem, calc(100vw - 2rem));
  pointer-events: none;
}
.admin-toast {
  display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;
  padding: 0.7rem 0.9rem; border-radius: 8px; border: 1px solid;
  font-size: 13px; font-weight: 500; pointer-events: auto;
  box-shadow: 0 8px 24px rgba(0,0,0,0.35);
  animation: admin-toast-in 180ms ease-out;
}
.admin-toast--success { color: var(--adm-green-fg); background: var(--adm-green-bg);
  border-color: rgba(16,185,129,0.25); }
.admin-toast--error   { color: var(--adm-red); background: var(--adm-red-bg);
  border-color: rgba(248,113,113,0.25); }
.admin-toast--info    { color: var(--adm-blue); background: rgba(96,165,250,0.08);
  border-color: rgba(96,165,250,0.25); }
.admin-toast-close { background: none; border: none; cursor: pointer; color: inherit;
  padding: 0 0 0 0.25rem; font-size: 16px; line-height: 1; opacity: 0.7; flex-shrink: 0; }
.admin-toast-close:hover { opacity: 1; }
@keyframes admin-toast-in {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: translateY(0); }
}
```

### In each editor page

```js
const toast = useToast();
// After save: toast("Saved successfully.");
// After delete: toast("Deleted.", "info");
// Remove state.success from state shape + render
```

---

## Task 1.3 — Field-level Error Display

**Problem:** Flat error strings in `ValidationSummary` at bottom of long Product editor.

### Refactor `validateProductForm()` in `productEditorModel.js`

New return shape:
```js
{
  fieldErrors: {
    id: string | null,
    name: string | null,
    modelKey: string | null,
    // collection cross-refs stay in formErrors
  },
  formErrors: string[]  // collection duplicate IDs, invalid tour-step hotspot refs, etc.
}
```

Internal logic stays the same — only the output format changes.

### `AdminCommon.jsx` — add `FieldError`

```jsx
export function FieldError({ error }) {
  if (!error) return null;
  return <p className="admin-field-error" role="alert" aria-live="polite">{error}</p>;
}
```

`index.css`: `.admin-field-error { margin: 0.25rem 0 0; font-size: 11px; color: var(--adm-red); }`

### Usage pattern

```jsx
const { fieldErrors, formErrors } = useMemo(() => validateProductForm(form), [form]);

<label>
  <span>Name</span>
  <input value={form.name} ... />
  <FieldError error={fieldErrors.name} />
</label>

<ValidationSummary errors={formErrors} />  {/* only cross-field errors */}
```

For `EnvironmentPages.jsx`: refactor the local `validate(form)` function (defined inside the
file) to return the same `{ fieldErrors, formErrors }` shape.

---

## Files summary

| File | Tasks |
|------|-------|
| `frontend/src/index.css` | 1.2, 1.4, 1.5, 1.3 — CSS additions at end of admin section |
| `frontend/src/admin/AdminCommon.jsx` | 1.2, 1.1, 1.4, 1.5, 1.3 — all new components/hooks |
| `frontend/src/admin/AdminApp.jsx` | 1.5 — wrap with ToastProvider |
| `frontend/src/admin/productEditorModel.js` | 1.3 — refactor validate return type |
| `frontend/src/admin/ProductEditorPage.jsx` | 1.1, 1.2, 1.3, 1.4, 1.5 |
| `frontend/src/admin/ProductEditors.jsx` | 1.3 — FieldError in sub-editors |
| `frontend/src/admin/EnvironmentPages.jsx` | 1.1, 1.2, 1.3, 1.4, 1.5 |
| `frontend/src/admin/AssetPages.jsx` | 1.2, 1.4, 1.5 |
| `frontend/src/admin/RoomTemplatesPage.jsx` | 1.2, 1.5 |
| `frontend/src/admin/ShowroomPages.jsx` | 1.4, 1.5 |

---

## Verification

```powershell
cd frontend
npm run lint    # 0 errors
npm run build   # dist/ produced, no errors
```

Manual smoke-test:
1. Edit Environment name → click sidebar nav → styled "Leave?" dialog appears
2. Confirm leave → navigates. Cancel → stays. No browser prompt.
3. Delete any entity → styled dark ConfirmDialog (not browser alert)
4. Save success → green toast bottom-right, auto-dismisses ~4 s
5. Submit invalid Environment form → red text under ID and Name fields
6. Open any Edit page on throttled network → animated skeleton rows
