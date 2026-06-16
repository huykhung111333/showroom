# Admin UX Sprint — Phase 2 & Phase 3 Specification

**Created:** 2026-06-15
**Branch:** codex/admin-walk-speed (current), or a new branch per phase
**Precondition:** Phase 1 delivered (`ConfirmDialog`, `FormSkeleton`, `Toast`, `useNavigationGuard`, `FieldError`).
**Scope:** Admin dashboard frontend only. No new npm packages unless essential. No backend schema changes beyond what is already supported by existing API query params.

---

## 1. Objective

### Phase 2 — List Page Quality

Every admin list page (Products, Environments, Assets, Showrooms, Room Templates) currently renders a full unsorted dump of all records with no way to narrow the view. Operators with dozens of products or hundreds of assets cannot find what they need without scrolling. Status badges are inconsistent across pages.

**Goals:**
- Add client-side text search + status/kind filter to every list page.
- Add pagination (page-based, 20 items/page) rendered client-side from the already-loaded dataset. Back-end pagination is deferred — data sets are small enough for now.
- Standardize status badges as a shared `<StatusBadge>` component.
- Show live action feedback on list rows (spinner + optimistic status swap after publish/unpublish/archive).

### Phase 3 — Create/Edit Deep Polish

The Product editor has five major sub-editor sections (Basic Info, Colors, Materials, Hotspots, Tour Steps) rendered as a long flat scroll. Operators cannot collapse sections they are not currently editing. Items in collections can be reordered only via move-up / move-down arrow buttons. If the browser tab crashes or the session expires mid-edit, all unsaved form work is lost with no recovery path.

**Goals:**
- Make every sub-editor section collapsible at the section level (not just per-item, which already exists).
- Replace move-up / move-down buttons with a drag-to-reorder handle for Colors, Materials, Hotspots, and Tour Steps.
- Add localStorage draft recovery for the Product editor (auto-save form every 30 s; prompt to restore on next open).
- Add a keyboard shortcut bar (`?`) that lists available shortcuts per page.

---

## 2. Target Users

**Primary:** Operators managing showroom content — adding products, uploading assets, creating environments. Assumed: desktop Chrome, moderate technical literacy, no 3D or API knowledge required.

**Secondary:** Developers reviewing published state in the Admin before a release.

---

## 3. Constraints

- No React Router. Navigation uses `navigateTo()` + `window.history.pushState`. All pages receive `onNavigate` as a prop.
- No new npm packages for Phase 2. Phase 3 may add one drag-and-drop library if no viable pure-CSS/pointer-events approach fits within reasonable effort (decision point documented below).
- All new shared components go in `AdminCommon.jsx`. All new CSS goes in `index.css` inside the existing admin section.
- `cd frontend && npm run lint && npm run build` must pass after every task.
- Do not touch backend routes or Prisma schema.

---

## 4. Phase 2 — List Page Quality

### 4.1 `StatusBadge` component (shared, no deps)

**Location:** `AdminCommon.jsx`

```jsx
export function StatusBadge({ status }) {
  const map = {
    DRAFT:       { label: "Draft",     cls: "badge--draft" },
    PUBLISHED:   { label: "Published", cls: "badge--published" },
    UNLISTED:    { label: "Unlisted",  cls: "badge--unlisted" },
    ARCHIVED:    { label: "Archived",  cls: "badge--archived" },
    READY:       { label: "Ready",     cls: "badge--ready" },
    PROCESSING:  { label: "Processing",cls: "badge--processing" },
    FAILED:      { label: "Failed",    cls: "badge--failed" },
    // asset kinds
    MODEL:       { label: "Model",     cls: "badge--kind" },
    HDR:         { label: "HDR",       cls: "badge--kind" },
    IMAGE:       { label: "Image",     cls: "badge--kind" },
  };
  const { label, cls } = map[status] ?? { label: status, cls: "" };
  return <span className={`admin-badge ${cls}`}>{label}</span>;
}
```

**CSS** (add to `index.css` admin section):
```css
.admin-badge {
  display: inline-flex; align-items: center; padding: 1px 8px;
  border-radius: 4px; font-size: 11px; font-weight: 600;
  letter-spacing: 0.02em; border: 1px solid transparent;
}
.badge--draft       { color: var(--adm-muted);    background: rgba(148,163,184,0.12); border-color: rgba(148,163,184,0.2); }
.badge--published   { color: var(--adm-green-fg); background: var(--adm-green-bg);   border-color: rgba(16,185,129,0.25); }
.badge--unlisted    { color: var(--adm-blue);     background: rgba(96,165,250,0.08); border-color: rgba(96,165,250,0.2); }
.badge--archived    { color: var(--adm-muted);    background: rgba(100,116,139,0.1); border-color: rgba(100,116,139,0.2); }
.badge--ready       { color: var(--adm-green-fg); background: var(--adm-green-bg);   border-color: rgba(16,185,129,0.2); }
.badge--processing  { color: var(--adm-blue);     background: rgba(96,165,250,0.08); border-color: rgba(96,165,250,0.2); }
.badge--failed      { color: var(--adm-red);      background: var(--adm-red-bg);     border-color: rgba(248,113,113,0.2); }
.badge--kind        { color: var(--adm-muted);    background: rgba(148,163,184,0.08); border-color: rgba(148,163,184,0.15); }
```

**Acceptance criteria:**
- Replace raw status text in Products, Environments, Assets, Showrooms, Room Templates list tables with `<StatusBadge>`.
- Colors match the existing admin dark-mode palette.

---

### 4.2 `useListFilter` hook (shared, no deps)

**Location:** `AdminCommon.jsx`

```js
export function useListFilter(items, { searchFields, filterField = null }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("ALL");

  const filtered = useMemo(() => {
    let result = items;
    if (filter !== "ALL" && filterField) {
      result = result.filter(item => item[filterField] === filter);
    }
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
```

**Acceptance criteria:**
- Search is case-insensitive, matches any of the specified fields.
- Changing filter resets page to 0 (see 4.3).
- No network requests — operates on the already-loaded array.

---

### 4.3 `usePagination` hook (shared, no deps)

**Location:** `AdminCommon.jsx`

```js
export function usePagination(items, pageSize = 20) {
  const [page, setPage] = useState(0);
  const pageCount = Math.ceil(items.length / pageSize);
  const pageItems = items.slice(page * pageSize, (page + 1) * pageSize);
  const goTo = (p) => setPage(Math.max(0, Math.min(p, pageCount - 1)));
  // Reset to page 0 when item count changes (filter applied)
  useEffect(() => { setPage(0); }, [items.length]);
  return { page, pageCount, pageItems, goTo };
}
```

**`<Pagination>` component** (`AdminCommon.jsx`):
```jsx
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

**CSS:**
```css
.admin-pagination {
  display: flex; align-items: center; gap: 0.75rem; justify-content: flex-end;
  padding: 0.75rem 0; font-size: 12px; color: var(--adm-muted);
}
.admin-pagination button {
  font-size: 12px; padding: 3px 10px; border-radius: 5px;
  border: 1px solid var(--adm-border-2); background: var(--adm-card);
  color: var(--adm-text); cursor: pointer;
}
.admin-pagination button:disabled { opacity: 0.35; cursor: default; }
```

---

### 4.4 `<ListToolbar>` component (shared)

A single row above every list table: search input left, filter select right.

```jsx
export function ListToolbar({ query, onQuery, filter, onFilter, filterOptions, placeholder = "Search…", children }) {
  return (
    <div className="admin-list-toolbar">
      <input
        className="admin-list-search" type="search"
        placeholder={placeholder} value={query}
        onChange={e => onQuery(e.target.value)} />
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

**CSS:**
```css
.admin-list-toolbar {
  display: flex; gap: 0.5rem; align-items: center; margin-bottom: 0.75rem; flex-wrap: wrap;
}
.admin-list-search {
  flex: 1; min-width: 180px; padding: 5px 10px; border-radius: 6px;
  border: 1px solid var(--adm-border-2); background: var(--adm-input, var(--adm-card));
  color: var(--adm-text); font-size: 13px;
}
.admin-list-search::placeholder { color: var(--adm-muted); }
```

---

### 4.5 Apply to all list pages

#### Products list (`ShowroomPages.jsx` equivalent for products — likely in `AdminApp.jsx` or `ProductEditorPage.jsx`)

- `searchFields: ["id", "name"]`
- `filterField: "status"`, options: Draft / Published / Unlisted / Archived

#### Environments list (`EnvironmentPages.jsx` list section)

- `searchFields: ["id", "name"]`
- No status filter (environments have no lifecycle status)

#### Assets list (`AssetPages.jsx` list section)

- `searchFields: ["key", "mimeType"]`
- `filterField: "kind"`, options: Model / HDR / Image
- `filterField: "status"` as second filter, options: Ready / Processing / Failed
- Page size: **20** (assets list is the longest)

#### Showrooms list (`ShowroomPages.jsx`)

- Existing URL-param status filter: keep but also wire to `useListFilter` so search works alongside it.
- `searchFields: ["id", "name"]`

#### Room Templates list (`RoomTemplatesPage.jsx`)

- `searchFields: ["id", "name"]`
- No filter

**Acceptance criteria for 4.5:**
- Every list page has a `<ListToolbar>` with at least the search input.
- Typing narrows the visible rows; clearing search restores all.
- List with > 20 matching items shows `<Pagination>` below the table.
- `<StatusBadge>` replaces raw status strings in all tables.
- `cd frontend && npm run lint && npm run build` — pass.

---

### 4.6 Optimistic row action feedback

**Problem:** After clicking Publish / Unpublish / Archive on a Showrooms list row, the row still shows the old status until the full list reloads.

**Solution:** When an action completes, update that record's status field directly in local state before the list reload.

Pattern (in `ShowroomPages.jsx`):
```js
// After successful API call:
setState(prev => ({
  ...prev,
  showrooms: prev.showrooms.map(s =>
    s.id === id ? { ...s, status: nextStatus } : s
  ),
}));
```

**Acceptance criteria:**
- Clicking Publish on a Draft row immediately shows `PUBLISHED` badge without a full reload flicker.
- If the API call fails, the badge reverts and a toast error appears.
- Same pattern applied to Environment and Asset status/delete actions.

---

## 5. Phase 3 — Create/Edit Deep Polish

### 5.1 Section-level collapse for the Product editor

**Problem:** The Product editor renders five sections in an uninterrupted vertical scroll. Operators editing Tour Steps cannot collapse the Colors section to reduce visual noise.

**Approach:** Add a `<CollapsibleSection>` wrapper component at the **section** level (distinct from the existing per-item `CollapsibleRecordCard`).

**Component** (`AdminCommon.jsx`):
```jsx
export function CollapsibleSection({ title, badge, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="admin-collapsible-section">
      <button
        type="button"
        className="admin-collapsible-section-header"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}>
        <span className="admin-collapsible-chevron">{open ? "▾" : "▸"}</span>
        <span className="admin-collapsible-title">{title}</span>
        {badge != null && <span className="admin-collapsible-badge">{badge}</span>}
      </button>
      {open && <div className="admin-collapsible-body">{children}</div>}
    </div>
  );
}
```

**CSS:**
```css
.admin-collapsible-section { border: 1px solid var(--adm-border-2); border-radius: 8px; overflow: hidden; }
.admin-collapsible-section + .admin-collapsible-section { margin-top: 1rem; }
.admin-collapsible-section-header {
  display: flex; align-items: center; gap: 0.5rem; width: 100%;
  padding: 0.65rem 1rem; background: var(--adm-card-2, var(--adm-card));
  border: none; cursor: pointer; text-align: left; font-size: 13px; font-weight: 600;
  color: var(--adm-text);
}
.admin-collapsible-section-header:hover { background: var(--adm-hover, rgba(255,255,255,0.04)); }
.admin-collapsible-chevron { font-size: 11px; color: var(--adm-muted); }
.admin-collapsible-badge {
  margin-left: auto; font-size: 11px; font-weight: 500;
  color: var(--adm-muted); background: rgba(148,163,184,0.1);
  padding: 1px 7px; border-radius: 999px;
}
.admin-collapsible-body { padding: 1rem; }
```

**Apply in `ProductEditorPage.jsx`** — wrap each logical section:
- "Basic Info" — always default open
- "Colors" — badge = `{form.colors.length}`
- "Materials" — badge = `{form.materials.length}`
- "Hotspots" — badge = `{form.hotspots.length}`
- "Tour Steps" — badge = `{form.tourSteps.length}`

Collapse preference is session-only (not persisted — too complex for the value).

**Acceptance criteria:**
- Each of the 5 sections has a clickable header that shows/hides its content.
- Badge count updates as items are added/removed without toggling the section.
- Collapsing does not affect form state or dirty tracking.

---

### 5.2 Drag-to-reorder for collection items

**Problem:** Move-up / move-down arrow buttons work but are slow for reordering long lists of Colors, Materials, Hotspots, or Tour Steps.

**Decision point on drag library:**  
Use the native HTML5 Drag and Drop API (`draggable`, `onDragStart`, `onDragOver`, `onDrop`) — no new package needed. This works for mouse users on desktop (the only supported Admin platform).

**Shared hook** (`AdminCommon.jsx`):
```js
export function useDragReorder(items, setItems) {
  const dragIndex = useRef(null);

  const onDragStart = (i) => (e) => {
    dragIndex.current = i;
    e.dataTransfer.effectAllowed = "move";
  };

  const onDragOver = (i) => (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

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

**Apply in `ProductEditors.jsx`** for `ColorsEditor`, `MaterialsEditor`, `HotspotsEditor`, `TourStepsEditor`:
- Add a `⠿` drag-handle icon to the left of each `CollapsibleRecordCard` header.
- Wire `useDragReorder` to the relevant `setForm` update.
- Keep move-up / move-down buttons as accessible fallback (do not remove them).

**CSS:**
```css
.admin-drag-handle { cursor: grab; color: var(--adm-muted); font-size: 14px; padding: 0 4px; }
.admin-drag-handle:active { cursor: grabbing; }
[draggable="true"] { user-select: none; }
```

**Acceptance criteria:**
- Dragging a Color/Material/Hotspot/Tour Step row repositions it correctly.
- Move-up / move-down buttons still work.
- Form dirty state is triggered by a drag-reorder.
- No console errors on drag-over empty areas.

---

### 5.3 Auto-save draft recovery for the Product editor

**Problem:** If the browser crashes, the tab is closed, or the session expires mid-edit, all unsaved Product form work is silently lost.

**Solution:** Auto-save the Product editor form to `localStorage` every 30 seconds. On next open, if a saved draft exists for that product ID (or "new"), offer to restore it.

**Hook** (`AdminCommon.jsx`):
```js
const DRAFT_PREFIX = "admin_draft_";

export function useDraftRecovery(key, form, setForm) {
  const storageKey = `${DRAFT_PREFIX}${key}`;

  // Auto-save
  useEffect(() => {
    const id = setInterval(() => {
      try { localStorage.setItem(storageKey, JSON.stringify({ ts: Date.now(), form })); }
      catch {}  // storage full — ignore
    }, 30_000);
    return () => clearInterval(id);
  }, [storageKey, form]);

  // Clear on successful save
  const clearDraft = useCallback(() => {
    try { localStorage.removeItem(storageKey); } catch {}
  }, [storageKey]);

  // Read saved draft (called once at mount)
  const getSavedDraft = useCallback(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }, [storageKey]);

  return { clearDraft, getSavedDraft };
}
```

**Integration in `ProductEditorPage.jsx`:**
```jsx
const { clearDraft, getSavedDraft } = useDraftRecovery(productId ?? "new", form, setForm);
const [draftPrompt, setDraftPrompt] = useState(null);

// On mount, after initial load:
useEffect(() => {
  const saved = getSavedDraft();
  if (saved && Date.now() - saved.ts < 24 * 60 * 60 * 1000) {
    setDraftPrompt(saved);
  }
}, []); // eslint-disable-line react-hooks/exhaustive-deps

// In JSX, before the form:
{draftPrompt && (
  <div className="admin-draft-recovery-bar">
    <span>Unsaved draft from {new Date(draftPrompt.ts).toLocaleTimeString()} found.</span>
    <button onClick={() => { setForm(draftPrompt.form); setDraftPrompt(null); }}>Restore</button>
    <button onClick={() => { clearDraft(); setDraftPrompt(null); }}>Dismiss</button>
  </div>
)}
```

Call `clearDraft()` after every successful save.

**CSS:**
```css
.admin-draft-recovery-bar {
  display: flex; align-items: center; gap: 0.75rem; padding: 0.6rem 1rem;
  background: rgba(96,165,250,0.08); border: 1px solid rgba(96,165,250,0.2);
  border-radius: 8px; margin-bottom: 1rem; font-size: 12px; color: var(--adm-blue);
}
.admin-draft-recovery-bar button {
  font-size: 12px; padding: 3px 10px; border-radius: 5px;
  border: 1px solid rgba(96,165,250,0.3); background: none; color: var(--adm-blue); cursor: pointer;
}
```

**Acceptance criteria:**
- Editing a product form → wait 30 s → close tab → reopen → blue recovery banner appears.
- "Restore" fills the form with the saved values.
- "Dismiss" clears the draft and does not show the banner again.
- Successful save clears the draft automatically (banner does not appear on next open).
- Draft is keyed per product ID so editing two products simultaneously does not cross-contaminate.

---

### 5.4 Keyboard shortcut reference bar

**Problem:** There are no visible keyboard shortcuts and no way for operators to discover them.

**Solution:** A `?` button in the Admin header opens a compact shortcuts overlay.

**Component** (`AdminCommon.jsx`):
```jsx
const SHORTCUTS = [
  { key: "?",      desc: "Show/hide this shortcuts panel" },
  { key: "Escape", desc: "Close dialog or modal" },
  { key: "Ctrl+S", desc: "Save (planned — browser default for now)" },
];

export function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "?" && !e.ctrlKey && !e.metaKey &&
          !["INPUT","TEXTAREA","SELECT"].includes(document.activeElement.tagName)) {
        setOpen(o => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  return (
    <>
      <button
        className="admin-shortcut-trigger"
        aria-label="Keyboard shortcuts"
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
                <li key={s.key}>
                  <kbd className="admin-kbd">{s.key}</kbd>
                  <span>{s.desc}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
```

**CSS:**
```css
.admin-shortcut-trigger {
  width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--adm-border-2);
  background: none; color: var(--adm-muted); font-size: 12px; font-weight: 600;
  cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
}
.admin-shortcut-overlay {
  position: fixed; inset: 0; z-index: 300; display: flex;
  align-items: flex-end; justify-content: flex-end; padding: 1.5rem;
  pointer-events: none;
}
.admin-shortcut-panel {
  background: var(--adm-card); border: 1px solid var(--adm-border-2); border-radius: 10px;
  padding: 1rem; min-width: 260px; box-shadow: 0 16px 48px rgba(0,0,0,0.4);
  pointer-events: auto;
}
.admin-shortcut-header {
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 0.75rem; font-size: 13px;
}
.admin-shortcut-list {
  list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem;
}
.admin-shortcut-list li { display: flex; align-items: center; gap: 0.75rem; font-size: 12px; }
.admin-kbd {
  font-family: monospace; font-size: 11px; padding: 1px 6px;
  border: 1px solid var(--adm-border-2); border-radius: 4px;
  background: rgba(255,255,255,0.05); color: var(--adm-muted); white-space: nowrap;
}
```

**Apply:** Add `<ShortcutHelp>` to `AdminApp.jsx` next to existing header actions.

**Acceptance criteria:**
- Pressing `?` anywhere (outside an input) toggles the shortcuts panel.
- Panel shows bottom-right, does not block content.
- Escape closes it.
- `?` button is visible in the Admin header.

---

## 6. Files changed

### Phase 2

| File | What changes |
|------|-------------|
| `frontend/src/admin/AdminCommon.jsx` | Add `StatusBadge`, `useListFilter`, `usePagination`, `Pagination`, `ListToolbar` |
| `frontend/src/index.css` | CSS for all Phase 2 components |
| `frontend/src/admin/AssetPages.jsx` | Wire `ListToolbar` + `useListFilter` + `usePagination`; replace status text with `StatusBadge` |
| `frontend/src/admin/EnvironmentPages.jsx` | Wire `ListToolbar` + `useListFilter`; `StatusBadge` where applicable |
| `frontend/src/admin/ShowroomPages.jsx` | Wire `useListFilter` alongside existing URL-param filter; `StatusBadge`; optimistic row update |
| `frontend/src/admin/RoomTemplatesPage.jsx` | Wire `ListToolbar` + `useListFilter` |
| `frontend/src/admin/ProductEditorPage.jsx` (list view) | Wire `ListToolbar` + `useListFilter` + `usePagination`; `StatusBadge` |

### Phase 3

| File | What changes |
|------|-------------|
| `frontend/src/admin/AdminCommon.jsx` | Add `CollapsibleSection`, `useDragReorder`, `useDraftRecovery`, `ShortcutHelp` |
| `frontend/src/index.css` | CSS for all Phase 3 components |
| `frontend/src/admin/ProductEditorPage.jsx` | Wrap 5 sections in `CollapsibleSection`; wire `useDraftRecovery`; draft recovery banner |
| `frontend/src/admin/ProductEditors.jsx` | Wire `useDragReorder` + drag handle icon for all 4 collection editors |
| `frontend/src/admin/AdminApp.jsx` | Add `<ShortcutHelp>` to header |

---

## 7. Implementation order

### Phase 2 (no inter-task dependencies — all can be done in any order)

1. `StatusBadge` → apply across all lists *(no deps)*
2. `useListFilter` + `ListToolbar` → apply per list page *(no deps)*
3. `usePagination` + `Pagination` → apply to Assets and Products lists *(after 4.2)*
4. Optimistic row action feedback → `ShowroomPages.jsx` first, then other pages *(independent)*

### Phase 3 (implement in this order)

1. `CollapsibleSection` + CSS *(no deps)*
2. Apply `CollapsibleSection` to `ProductEditorPage.jsx` *(depends on step 1)*
3. `useDragReorder` + drag handle CSS *(no deps)*
4. Apply `useDragReorder` to `ProductEditors.jsx` *(depends on step 3)*
5. `useDraftRecovery` + recovery banner in `ProductEditorPage.jsx` *(no deps)*
6. `ShortcutHelp` + `AdminApp.jsx` wiring *(no deps)*

---

## 8. Verification

```powershell
cd frontend
npm run lint    # 0 errors
npm run build   # dist/ produced, no errors
```

### Phase 2 smoke tests

1. Products list: type "chair" → only matching rows visible; clear → all back.
2. Assets list: filter by Kind "HDR" → only HDR assets shown; + 20+ assets → pagination appears.
3. Showrooms list: click Publish → badge flips to PUBLISHED immediately, no full reload.
4. All status text in all tables is now a colored badge pill, not plain text.

### Phase 3 smoke tests

1. Product editor: click "Colors ▾" header → section collapses; badge still shows count.
2. Product editor: drag a color row to a new position → list reorders; form shows dirty.
3. Product editor: edit a field → wait 30 s → close tab → reopen → blue recovery banner → Restore → field value present.
4. Press `?` anywhere in Admin (not in an input) → shortcut panel appears bottom-right.
5. Press Escape → panel closes.

---

## 9. Non-goals for these phases

- Backend search API endpoints (client-side filter is sufficient for current data volumes).
- Bulk-select and batch delete/publish actions (deferred — complex undo semantics).
- Drag-and-drop into the 3D viewport.
- Autosave for Environments or Assets editors (Product editor is the most complex; others have shorter forms).
- Mobile admin support.
- Animation / transition polish on collapse (CSS `display:none` toggle is acceptable).
