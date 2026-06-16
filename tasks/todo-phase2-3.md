# Admin UX Phase 2 & 3 — Task List

**Plan:** tasks/plan-phase2-3.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Phase 2 — List Page Quality

### Task 2.1 — StatusBadge *(no deps — start here)*

- [ ] `AdminCommon.jsx`: add `StatusBadge` component (map of status → label + CSS class)
- [ ] `index.css`: add `.admin-badge` + `.badge--draft/published/unlisted/archived/ready/processing/failed/kind`
- [ ] `AssetPages.jsx`: replace kind text with `<StatusBadge status={asset.kind} />`, replace status text with `<StatusBadge status={asset.status} />`
- [ ] `ShowroomPages.jsx`: replace `STATUS_LABELS[status]` text with `<StatusBadge status={showroom.status} />`
- [ ] `RoomTemplatesPage.jsx`: replace `modelAsset.status` text with `<StatusBadge status={t.modelAsset?.status} />`
- [ ] `AdminApp.jsx`: replace product status text with `<StatusBadge status={p.status} />`
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass

---

### Task 2.2 — useListFilter + ListToolbar *(no deps)*

- [ ] `AdminCommon.jsx`: add `useListFilter(items, { searchFields, filterField })` hook
- [ ] `AdminCommon.jsx`: add `ListToolbar({ query, onQuery, filter, onFilter, filterOptions, placeholder, children })` component
- [ ] `index.css`: add `.admin-list-toolbar`, `.admin-list-search`
- [ ] `EnvironmentPages.jsx`: add `<ListToolbar>` + wire `useListFilter` (`searchFields: ["id","name"]`, no filter); render `filtered` in table
- [ ] `RoomTemplatesPage.jsx`: add `<ListToolbar>` + wire `useListFilter` (`searchFields: ["id","name"]`); apply to both built-in and custom sub-tables
- [ ] `AssetPages.jsx`: add `<ListToolbar>` with kind filter dropdown + second `useListFilter` for status filter; render composed filtered list
- [ ] `ShowroomPages.jsx`: add text-search `<ListToolbar>` on top of existing server-side status dropdown; render `filtered` in table (server filter unchanged)
- [ ] `AdminApp.jsx`: add `<ListToolbar>` + wire `useListFilter` (`searchFields: ["id","name"]`, `filterField: "status"`); render `filtered` in products table
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: type in Environments search → rows narrow; clear → all back

---

### Task 2.3 — usePagination + Pagination *(no deps)*

- [ ] `AdminCommon.jsx`: add `usePagination(items, pageSize)` hook
- [ ] `AdminCommon.jsx`: add `<Pagination page pageCount goTo />` component
- [ ] `index.css`: add `.admin-pagination` + button styles
- [ ] `AssetPages.jsx`: call `usePagination(filtered, 20)`; render `pageItems` in table body; add `<Pagination>` below table
- [ ] `AdminApp.jsx`: call `usePagination(filtered, 20)` for products; render `pageItems` in table body; add `<Pagination>` below table
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: with > 20 assets → Prev/Next appear; filter → page resets to 1

---

### Task 2.4 — Optimistic row action feedback *(no deps)*

- [ ] `ShowroomPages.jsx`: after Publish success → `setState` to patch `status: "PUBLISHED"` on that row; on error → error toast + no patch
- [ ] `ShowroomPages.jsx`: same optimistic patch for Unlist (`UNLISTED`), Archive (`ARCHIVED`), Restore (`DRAFT`)
- [ ] `AssetPages.jsx`: after Validate starts → patch row `status: "PROCESSING"`; after completion → refresh list (already done) or patch final status
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: Showrooms — Publish → badge flips immediately; API error → badge unchanged + toast

---

## Phase 2 Checkpoint

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — dist/ produced, no errors
- [ ] Smoke: all list tables show colored badge pills
- [ ] Smoke: search works on Environments, Room Templates, Assets, Showrooms, Products
- [ ] Smoke: Assets kind + status filters compose correctly
- [ ] Smoke: Assets or Products with > 20 items → pagination controls visible
- [ ] Smoke: Showrooms Publish action → immediate badge flip

---

## Phase 3 — Create/Edit Deep Polish

### Task 3.1 — CollapsibleSection *(no deps — start here)*

- [ ] `AdminCommon.jsx`: add `CollapsibleSection({ title, badge, defaultOpen, children })` component
- [ ] `index.css`: add `.admin-collapsible-section`, `.admin-collapsible-section-header`, `.admin-collapsible-chevron`, `.admin-collapsible-badge`, `.admin-collapsible-body`
- [ ] `ProductEditorPage.jsx`: import `CollapsibleSection` from `./AdminCommon`
- [ ] `ProductEditorPage.jsx`: wrap `<BasicProductFields>` in `<CollapsibleSection title="Basic Info" defaultOpen>`
- [ ] `ProductEditorPage.jsx`: wrap `<ColorsEditor>` in `<CollapsibleSection title="Colors" badge={form.colors.length}>`
- [ ] `ProductEditorPage.jsx`: wrap `<MaterialsEditor>` in `<CollapsibleSection title="Materials" badge={form.materials.length}>`
- [ ] `ProductEditorPage.jsx`: wrap `<HotspotsEditor>` in `<CollapsibleSection title="Hotspots" badge={form.hotspots.length}>`
- [ ] `ProductEditorPage.jsx`: wrap `<TourStepsEditor>` in `<CollapsibleSection title="Tour Steps" badge={form.tourSteps.length}>`
- [ ] `ProductEditors.jsx`: check if internal `EditorSection` renders a redundant heading — if so, remove or replace with `<div>`
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: click "Colors ▾" → collapses; badge count still shows; click → expands; no form state change

---

### Task 3.2 — useDragReorder *(no deps)*

- [ ] `AdminCommon.jsx`: add `useDragReorder(items, setItems)` hook (native HTML5 drag API; no new packages)
- [ ] `index.css`: add `.admin-drag-handle`, `.admin-drag-handle:active`, `[draggable="true"]`
- [ ] `ProductEditors.jsx`: import `useDragReorder` from `"./AdminCommon"`
- [ ] `ProductEditors.jsx` — `ColorsEditor`: call `useDragReorder`, spread `dragHandleProps(i)` onto `RecordCard` `<article>`, add `⠿` drag handle span to record header
- [ ] `ProductEditors.jsx` — `MaterialsEditor`: same as ColorsEditor
- [ ] `ProductEditors.jsx` — `HotspotsEditor`: same (setItems is local; ensure moveItem + drag both call the same setter)
- [ ] `ProductEditors.jsx` — `TourStepsEditor`: same; note `setItems` wraps `normalizeTourOrder` — pass that wrapper to `useDragReorder`
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: drag a color row → reorders; form is dirty; move-up button still works

---

### Task 3.3 — useDraftRecovery *(no deps)*

- [ ] `AdminCommon.jsx`: add `useDraftRecovery(key)` hook (returns `{ save, clear, load }`)
- [ ] `index.css`: add `.admin-draft-recovery-bar` + button styles
- [ ] `ProductEditorPage.jsx`: import `useDraftRecovery` from `"./AdminCommon"`
- [ ] `ProductEditorPage.jsx`: call `useDraftRecovery(productId ?? "new")` at top of component
- [ ] `ProductEditorPage.jsx`: add `draftPrompt` state (`useState(null)`)
- [ ] `ProductEditorPage.jsx`: add `useEffect` auto-save interval (every 30 s, calls `saveDraft(form)`)
- [ ] `ProductEditorPage.jsx`: add `useEffect` recovery check (after `state.loading` becomes false, call `loadDraft()`, set `draftPrompt` if recent)
- [ ] `ProductEditorPage.jsx`: render `admin-draft-recovery-bar` above the form with Restore + Dismiss buttons
- [ ] `ProductEditorPage.jsx`: call `clearDraft()` after every successful save (before/after toast, before `savedFormRef` update)
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: edit field → wait 30 s → close tab → reopen → banner appears → Restore fills form → save → reopen → no banner

---

### Task 3.4 — ShortcutHelp *(no deps)*

- [ ] `AdminCommon.jsx`: add `ShortcutHelp()` component with `SHORTCUTS` array + `?` key listener + overlay panel
- [ ] `index.css`: add `.admin-shortcut-trigger`, `.admin-shortcut-overlay`, `.admin-shortcut-panel`, `.admin-shortcut-header`, `.admin-shortcut-list`, `.admin-kbd`
- [ ] `AdminApp.jsx`: import `ShortcutHelp` from `"./AdminCommon"`
- [ ] `AdminApp.jsx`: render `<ShortcutHelp />` in topbar (next to title or logout button)
- [ ] Verify: `cd frontend && npm run lint && npm run build` — pass
- [ ] Manual: press `?` outside input → panel appears bottom-right; Escape → closes; `?` button visible in header

---

## Phase 3 Checkpoint

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — dist/ produced, no errors
- [ ] Smoke: Product editor — 5 collapsible sections; badge counts update on add/remove
- [ ] Smoke: Drag reorder works in Colors, Materials, Hotspots, Tour Steps
- [ ] Smoke: Move-up / move-down buttons still work
- [ ] Smoke: Draft recovery banner appears after 30 s idle + tab close + reopen
- [ ] Smoke: `?` key toggles shortcut panel; Escape closes
