# Phase 2 & 3 — Admin UX Implementation Plan

**Created:** 2026-06-15
**Branch:** new branch per phase (suggested: `codex/admin-ux-phase2`, `codex/admin-ux-phase3`)
**Precondition:** Phase 1 complete (`ConfirmDialog`, `FormSkeleton`, `Toast`, `useNavigationGuard`, `FieldError`)
**Spec:** `tasks/spec-phase2-3.md`
**Scope:** Frontend only. No backend changes. No new npm packages.

---

## Codebase Ground Truth

- `AdminCommon.jsx` already has: `AdminError`, `ValidationSummary`, `FieldError`, `ConfirmDialog`, `FormSkeleton`, `ToastProvider`, `useToast`, `useNavigationGuard`, `Vector3Fields`, `AdvancedJsonEditor`.
- CSS vars in `index.css`: `--adm-card-2` (use for input bg), `rgba(255,255,255,0.04)` (use for hover — no `--adm-hover` var). All others confirmed.
- All list pages: `admin-card > admin-card-header + admin-table-wrapper > admin-table` skeleton.
- `ProductEditors.jsx`: local `RecordCard` (simple article, not collapsible) + local `EditorSection`. No external drag library.
- `ProductEditorPage.jsx`: 5 editors rendered as flat JSX. No `localStorage`.
- Products list is in `AdminApp.jsx` (no separate `ProductListPage`).
- `ShowroomPages.jsx`: status filter is server-side (passed to API) — text search layers on top client-side.

---

## Dependency Graph

```
Phase 2 — all tasks independently implementable, apply in this order:
  2.1 StatusBadge → apply to all list tables (no deps)
  2.2 useListFilter + ListToolbar → apply per page (no deps)
  2.3 usePagination + Pagination → apply to Assets + Products (no deps)
  2.4 Optimistic row feedback → ShowroomPages + AssetPages (no deps)

Phase 3 — all tasks independently implementable:
  3.1 CollapsibleSection → wrap 5 editors in ProductEditorPage (no deps)
  3.2 useDragReorder → wire into 4 editors in ProductEditors (no deps)
  3.3 useDraftRecovery → wire into ProductEditorPage (no deps)
  3.4 ShortcutHelp → mount in AdminApp header (no deps)
```

---

## Phase 2 — List Page Quality

### Task 2.1 — StatusBadge *(implement first — no deps)*

**Problem:** Status and kind values are plain text strings across all list tables.

**New component** — add to `AdminCommon.jsx`:

```jsx
export function StatusBadge({ status }) {
  const map = {
    DRAFT:      { label: "Draft",      cls: "badge--draft" },
    PUBLISHED:  { label: "Published",  cls: "badge--published" },
    UNLISTED:   { label: "Unlisted",   cls: "badge--unlisted" },
    ARCHIVED:   { label: "Archived",   cls: "badge--archived" },
    READY:      { label: "Ready",      cls: "badge--ready" },
    PROCESSING: { label: "Processing", cls: "badge--processing" },
    FAILED:     { label: "Failed",     cls: "badge--failed" },
    MODEL:      { label: "Model",      cls: "badge--kind" },
    HDR:        { label: "HDR",        cls: "badge--kind" },
    IMAGE:      { label: "Image",      cls: "badge--kind" },
  };
  const { label, cls } = map[status] ?? { label: status, cls: "" };
  return <span className={`admin-badge ${cls}`}>{label}</span>;
}
```

**CSS** — add to `index.css` (admin section):
```css
.admin-badge { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 4px; font-size: 11px; font-weight: 600; letter-spacing: 0.02em; border: 1px solid transparent; }
.badge--draft      { color: var(--adm-muted);    background: rgba(148,163,184,0.12); border-color: rgba(148,163,184,0.2); }
.badge--published  { color: var(--adm-green-fg); background: var(--adm-green-bg);   border-color: rgba(16,185,129,0.25); }
.badge--unlisted   { color: var(--adm-blue);     background: rgba(96,165,250,0.08); border-color: rgba(96,165,250,0.2); }
.badge--archived   { color: var(--adm-muted);    background: rgba(100,116,139,0.1); border-color: rgba(100,116,139,0.2); }
.badge--ready      { color: var(--adm-green-fg); background: var(--adm-green-bg);   border-color: rgba(16,185,129,0.2); }
.badge--processing { color: var(--adm-blue);     background: rgba(96,165,250,0.08); border-color: rgba(96,165,250,0.2); }
.badge--failed     { color: var(--adm-red);      background: var(--adm-red-bg);     border-color: rgba(248,113,113,0.2); }
.badge--kind       { color: var(--adm-muted);    background: rgba(148,163,184,0.08); border-color: rgba(148,163,184,0.15); }
```

**Apply** — import `StatusBadge` and replace raw status/kind text:
- `AssetPages.jsx` — Kind column + Status column
- `ShowroomPages.jsx` — Status column (currently `STATUS_LABELS[status]` text)
- `RoomTemplatesPage.jsx` — `modelAsset.status` in asset-status column
- `AdminApp.jsx` — products list status column

### Acceptance criteria
- All list tables show colored pill badges for status/kind.
- `npm run lint && npm run build` pass.

---

### Task 2.2 — useListFilter + ListToolbar *(no deps)*

**Problem:** No way to search or filter any list page.

**New hook + component** — add to `AdminCommon.jsx`:

```js
export function useListFilter(items, { searchFields, filterField = null }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("ALL");
  const filtered = useMemo(() => {
    let result = items;
    if (filter !== "ALL" && filterField)
      result = result.filter(item => item[filterField] === filter);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      result = result.filter(item =>
        searchFields.some(f => String(item[f] ?? "").toLowerCase().includes(q))
      );
    }
    return result;
  }, [items, query, filter, searchFields, filterField]);
  return { query, setQuery, filter, setFilter, filtered };
}

export function ListToolbar({ query, onQuery, filter, onFilter, filterOptions, placeholder = "Search…", children }) {
  return (
    <div className="admin-list-toolbar">
      <input className="admin-list-search" type="search" placeholder={placeholder}
        value={query} onChange={e => onQuery(e.target.value)} />
      {filterOptions && (
        <select className="admin-select" value={filter} onChange={e => onFilter(e.target.value)}>
          <option value="ALL">All</option>
          {filterOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
      {children}
    </div>
  );
}
```

**CSS**:
```css
.admin-list-toolbar { display: flex; gap: 0.5rem; align-items: center; margin-bottom: 0.75rem; flex-wrap: wrap; }
.admin-list-search { flex: 1; min-width: 180px; padding: 5px 10px; border-radius: 6px; border: 1px solid var(--adm-border-2); background: var(--adm-card-2); color: var(--adm-text); font-size: 13px; }
.admin-list-search::placeholder { color: var(--adm-muted); }
```

**Apply per page:**

| Page file | `searchFields` | `filterField` | `filterOptions` |
|---|---|---|---|
| `EnvironmentPages.jsx` | `["id","name"]` | — | — |
| `RoomTemplatesPage.jsx` | `["id","name"]` | — | — |
| `AssetPages.jsx` | `["key","mimeType"]` | `"kind"` | Model / HDR / Image |
| `AssetPages.jsx` (second) | same filtered list | `"status"` | Ready / Processing / Failed |
| `ShowroomPages.jsx` | `["id","name"]` | — | keep server-side status dropdown unchanged |
| `AdminApp.jsx` | `["id","name"]` | `"status"` | Draft / Published / Unlisted / Archived |

For Assets, compose two `useListFilter` calls: first filter by kind, then pass `filtered` as items to a second filter by status.

For ShowroomPages: server-side status dropdown stays, `useListFilter` adds text search on top of already-loaded `state.showrooms`.

### Acceptance criteria
- Every list page has a search input; typing narrows rows; clearing restores all.
- Assets: kind and status filters work independently and composably.
- `npm run lint && npm run build` pass.

---

### Task 2.3 — usePagination + Pagination *(no deps)*

**Problem:** Long lists (Assets, Products) have no page controls.

**New hook + component** — add to `AdminCommon.jsx`:

```js
export function usePagination(items, pageSize = 20) {
  const [page, setPage] = useState(0);
  const pageCount = Math.ceil(items.length / pageSize);
  const pageItems = items.slice(page * pageSize, (page + 1) * pageSize);
  const goTo = (p) => setPage(Math.max(0, Math.min(p, pageCount - 1)));
  useEffect(() => { setPage(0); }, [items.length]);
  return { page, pageCount, pageItems, goTo };
}

export function Pagination({ page, pageCount, goTo }) {
  if (pageCount <= 1) return null;
  return (
    <div className="admin-pagination">
      <button disabled={page === 0} onClick={() => goTo(page - 1)}>← Prev</button>
      <span>{page + 1} / {pageCount}</span>
      <button disabled={page === pageCount - 1} onClick={() => goTo(page + 1)}>Next →</button>
    </div>
  );
}
```

**CSS**:
```css
.admin-pagination { display: flex; align-items: center; gap: 0.75rem; justify-content: flex-end; padding: 0.75rem 0; font-size: 12px; color: var(--adm-muted); }
.admin-pagination button { font-size: 12px; padding: 3px 10px; border-radius: 5px; border: 1px solid var(--adm-border-2); background: var(--adm-card); color: var(--adm-text); cursor: pointer; }
.admin-pagination button:disabled { opacity: 0.35; cursor: default; }
```

**Apply to:** `AssetPages.jsx` and products list in `AdminApp.jsx`. Feed `pageItems` to table body; render `<Pagination>` below the table.

### Acceptance criteria
- With > 20 matching items, Prev / Next controls appear.
- Page resets to 0 when search or filter changes.
- With ≤ 20 items, no pagination renders.

---

### Task 2.4 — Optimistic row action feedback *(no deps)*

**Problem:** After Publish / Archive / Unlist on a showroom row, badge stays stale until refetch.

**Pattern** in `ShowroomPages.jsx` — after successful API call, patch local state:
```js
setState(prev => ({
  ...prev,
  showrooms: prev.showrooms.map(s => s.id === id ? { ...s, status: nextStatus } : s),
}));
```

On error: show error toast via `useToast()`; do not mutate status.

Apply same pattern to `AssetPages.jsx` — Validate action (optimistically sets status to `PROCESSING` while request is in flight).

### Acceptance criteria
- Showrooms: Publish → badge flips to PUBLISHED immediately; API error → badge unchanged + error toast.
- Assets: Validate → row shows PROCESSING badge while in flight.
- `npm run lint && npm run build` pass.

---

### Phase 2 Checkpoint

```powershell
cd frontend && npm run lint && npm run build
```

Manual smoke-tests:
1. Environments — search "studio" → only matching rows; clear → all back.
2. Assets — filter Kind: HDR, Status: Ready → combined filter.
3. Assets with > 20 items → pagination controls appear.
4. Showrooms — text search filters loaded rows; status dropdown still hits API.
5. All tables show colored badge pills.
6. Showrooms — Publish → badge flips immediately.

---

## Phase 3 — Create/Edit Deep Polish

### Task 3.1 — CollapsibleSection *(implement first — no deps)*

**Problem:** Product editor renders 5 sections as an unbroken scroll; no way to collapse sections not being edited.

**New component** — add to `AdminCommon.jsx`:

```jsx
export function CollapsibleSection({ title, badge, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="admin-collapsible-section">
      <button type="button" className="admin-collapsible-section-header"
        onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="admin-collapsible-chevron">{open ? "▾" : "▸"}</span>
        <span className="admin-collapsible-title">{title}</span>
        {badge != null && <span className="admin-collapsible-badge">{badge}</span>}
      </button>
      {open && <div className="admin-collapsible-body">{children}</div>}
    </div>
  );
}
```

**CSS**:
```css
.admin-collapsible-section { border: 1px solid var(--adm-border-2); border-radius: 8px; overflow: hidden; }
.admin-collapsible-section + .admin-collapsible-section { margin-top: 1rem; }
.admin-collapsible-section-header { display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.65rem 1rem; background: var(--adm-card-2); border: none; cursor: pointer; text-align: left; font-size: 13px; font-weight: 600; color: var(--adm-text); }
.admin-collapsible-section-header:hover { background: rgba(255,255,255,0.04); }
.admin-collapsible-chevron { font-size: 11px; color: var(--adm-muted); }
.admin-collapsible-badge { margin-left: auto; font-size: 11px; font-weight: 500; color: var(--adm-muted); background: rgba(148,163,184,0.1); padding: 1px 7px; border-radius: 999px; }
.admin-collapsible-body { padding: 1rem; }
```

**Apply in `ProductEditorPage.jsx`** — wrap each editor:
```jsx
<CollapsibleSection title="Basic Info" defaultOpen>
  <BasicProductFields ... />
</CollapsibleSection>
<CollapsibleSection title="Colors" badge={form.colors.length}>
  <ColorsEditor ... />
</CollapsibleSection>
<CollapsibleSection title="Materials" badge={form.materials.length}>
  <MaterialsEditor ... />
</CollapsibleSection>
<CollapsibleSection title="Hotspots" badge={form.hotspots.length}>
  <HotspotsEditor ... />
</CollapsibleSection>
<CollapsibleSection title="Tour Steps" badge={form.tourSteps.length}>
  <TourStepsEditor ... />
</CollapsibleSection>
```

**Note at implementation time:** The internal `EditorSection` inside each editor in `ProductEditors.jsx` is a local header. If it duplicates the CollapsibleSection title, remove it or replace with a plain `<div>`. Do not otherwise refactor `ProductEditors.jsx` in this task.

### Acceptance criteria
- Clicking section header collapses / expands the body.
- Badge count updates as items are added/removed without toggling the section.
- Collapse does not affect form state or dirty tracking.

---

### Task 3.2 — useDragReorder *(no deps)*

**Problem:** Collection items (colors, materials, hotspots, tour steps) can only be reordered with move-up / move-down buttons.

**New hook** — add to `AdminCommon.jsx`:

```js
export function useDragReorder(items, setItems) {
  const dragIndex = useRef(null);
  const onDragStart = (i) => (e) => { dragIndex.current = i; e.dataTransfer.effectAllowed = "move"; };
  const onDragOver  = (i) => (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };
  const onDrop = (i) => (e) => {
    e.preventDefault();
    const from = dragIndex.current;
    if (from === null || from === i) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(i, 0, moved);
    setItems(next);
    dragIndex.current = null;
  };
  const dragHandleProps = (i) => ({
    draggable: true,
    onDragStart: onDragStart(i),
    onDragOver: onDragOver(i),
    onDrop: onDrop(i),
  });
  return { dragHandleProps };
}
```

**CSS**:
```css
.admin-drag-handle { cursor: grab; color: var(--adm-muted); font-size: 14px; padding: 0 4px; line-height: 1; }
.admin-drag-handle:active { cursor: grabbing; }
[draggable="true"] { user-select: none; }
```

**Apply in `ProductEditors.jsx`** for all four editors:
1. Import `useDragReorder` from `"./AdminCommon"`.
2. Inside each editor, call: `const { dragHandleProps } = useDragReorder(items, setItems);`
3. Spread `{...dragHandleProps(index)}` onto the `RecordCard` `<article>` element.
4. Add `<span className="admin-drag-handle">⠿</span>` to the left of each record header.
5. Keep move-up / move-down buttons — do not remove them.

### Acceptance criteria
- Drag-reorder works for colors, materials, hotspots, and tour steps.
- Move-up / move-down still works.
- Drag triggers dirty state.
- No console errors on drag-over empty areas.

---

### Task 3.3 — useDraftRecovery *(no deps)*

**Problem:** If the browser crashes mid-edit, all unsaved product form work is lost.

**New hook** — add to `AdminCommon.jsx`:

```js
const DRAFT_PREFIX = "admin_draft_";
export function useDraftRecovery(key) {
  const storageKey = `${DRAFT_PREFIX}${key}`;
  const save  = useCallback((form) => {
    try { localStorage.setItem(storageKey, JSON.stringify({ ts: Date.now(), form })); } catch {}
  }, [storageKey]);
  const clear = useCallback(() => {
    try { localStorage.removeItem(storageKey); } catch {}
  }, [storageKey]);
  const load  = useCallback(() => {
    try { const raw = localStorage.getItem(storageKey); return raw ? JSON.parse(raw) : null; }
    catch { return null; }
  }, [storageKey]);
  return { save, clear, load };
}
```

**Apply in `ProductEditorPage.jsx`**:
1. Call: `const { save: saveDraft, clear: clearDraft, load: loadDraft } = useDraftRecovery(productId ?? "new");`
2. Add state: `const [draftPrompt, setDraftPrompt] = useState(null);`
3. Auto-save interval (after initial load):
```js
useEffect(() => {
  const id = setInterval(() => saveDraft(form), 30_000);
  return () => clearInterval(id);
}, [form, saveDraft]);
```
4. Recovery check (after data loads):
```js
useEffect(() => {
  if (state.loading) return;
  const saved = loadDraft();
  if (saved && Date.now() - saved.ts < 24 * 60 * 60 * 1000) setDraftPrompt(saved);
}, [state.loading]); // eslint-disable-line react-hooks/exhaustive-deps
```
5. Recovery banner JSX (above the form):
```jsx
{draftPrompt && (
  <div className="admin-draft-recovery-bar">
    <span>Unsaved draft from {new Date(draftPrompt.ts).toLocaleTimeString()} found.</span>
    <button type="button" onClick={() => { setForm(draftPrompt.form); setDraftPrompt(null); }}>Restore</button>
    <button type="button" onClick={() => { clearDraft(); setDraftPrompt(null); }}>Dismiss</button>
  </div>
)}
```
6. After each successful save, call `clearDraft()` before the success toast.

**CSS**:
```css
.admin-draft-recovery-bar { display: flex; align-items: center; gap: 0.75rem; padding: 0.6rem 1rem; background: rgba(96,165,250,0.08); border: 1px solid rgba(96,165,250,0.2); border-radius: 8px; margin-bottom: 1rem; font-size: 12px; color: var(--adm-blue); }
.admin-draft-recovery-bar button { font-size: 12px; padding: 3px 10px; border-radius: 5px; border: 1px solid rgba(96,165,250,0.3); background: none; color: var(--adm-blue); cursor: pointer; }
```

### Acceptance criteria
- Edit field → 30 s → close → reopen → blue recovery banner appears.
- Restore fills the form with saved values.
- Dismiss clears draft; banner does not appear again.
- Successful save clears draft automatically.
- Drafts are keyed per product ID — no cross-contamination.

---

### Task 3.4 — ShortcutHelp *(no deps)*

**Problem:** No keyboard shortcuts are discoverable; no `?` panel exists.

**New component** — add to `AdminCommon.jsx`:

```jsx
const SHORTCUTS = [
  { key: "?",      desc: "Show/hide this shortcuts panel" },
  { key: "Escape", desc: "Close dialog or modal" },
];
export function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "?" && !e.ctrlKey && !e.metaKey &&
          !["INPUT","TEXTAREA","SELECT"].includes(document.activeElement?.tagName))
        setOpen(o => !o);
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  return (
    <>
      <button className="admin-shortcut-trigger" aria-label="Keyboard shortcuts"
        onClick={() => setOpen(o => !o)}>?</button>
      {open && (
        <div className="admin-shortcut-overlay" role="dialog" aria-label="Keyboard shortcuts">
          <div className="admin-shortcut-panel">
            <div className="admin-shortcut-header">
              <strong>Keyboard shortcuts</strong>
              <button aria-label="Close" onClick={() => setOpen(false)}>×</button>
            </div>
            <ul className="admin-shortcut-list">
              {SHORTCUTS.map(s => (
                <li key={s.key}><kbd className="admin-kbd">{s.key}</kbd><span>{s.desc}</span></li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
```

**CSS**:
```css
.admin-shortcut-trigger { width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--adm-border-2); background: none; color: var(--adm-muted); font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.admin-shortcut-overlay { position: fixed; inset: 0; z-index: 300; display: flex; align-items: flex-end; justify-content: flex-end; padding: 1.5rem; pointer-events: none; }
.admin-shortcut-panel { background: var(--adm-card); border: 1px solid var(--adm-border-2); border-radius: 10px; padding: 1rem; min-width: 260px; box-shadow: 0 16px 48px rgba(0,0,0,0.4); pointer-events: auto; }
.admin-shortcut-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem; font-size: 13px; }
.admin-shortcut-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
.admin-shortcut-list li { display: flex; align-items: center; gap: 0.75rem; font-size: 12px; }
.admin-kbd { font-family: monospace; font-size: 11px; padding: 1px 6px; border: 1px solid var(--adm-border-2); border-radius: 4px; background: rgba(255,255,255,0.05); color: var(--adm-muted); white-space: nowrap; }
```

**Apply in `AdminApp.jsx`** — import `ShortcutHelp` and place `<ShortcutHelp />` in the topbar (next to the page title or logout area).

### Acceptance criteria
- `?` outside an input toggles the panel bottom-right.
- Escape closes it.
- `?` button visible in Admin header.

---

### Phase 3 Checkpoint

```powershell
cd frontend && npm run lint && npm run build
```

Manual smoke-tests:
1. Product editor — click "Colors ▾" → collapses; badge stays; click again → expands.
2. Drag a hotspot to a new position → list reorders; form dirty.
3. Move-up button on materials still works.
4. Edit a field → wait 30 s → close/reopen tab → blue banner appears → Restore fills form.
5. Press `?` outside input → panel appears; Escape closes it.

---

## Files Summary

| File | Tasks |
|---|---|
| `frontend/src/admin/AdminCommon.jsx` | 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4 — all new components/hooks |
| `frontend/src/index.css` | All CSS additions (admin section) |
| `frontend/src/admin/AssetPages.jsx` | 2.1, 2.2, 2.3, 2.4 |
| `frontend/src/admin/EnvironmentPages.jsx` | 2.1, 2.2 |
| `frontend/src/admin/ShowroomPages.jsx` | 2.1, 2.2, 2.4 |
| `frontend/src/admin/RoomTemplatesPage.jsx` | 2.1, 2.2 |
| `frontend/src/admin/AdminApp.jsx` | 2.1, 2.2, 2.3 (products), 3.4 |
| `frontend/src/admin/ProductEditorPage.jsx` | 3.1, 3.3 |
| `frontend/src/admin/ProductEditors.jsx` | 3.2 (+ EditorSection cleanup if redundant) |

---

## Verification

```powershell
cd frontend
npm run lint    # 0 errors
npm run build   # dist/ produced, no errors
```

No backend changes. No new npm packages.
