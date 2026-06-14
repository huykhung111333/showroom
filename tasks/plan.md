# Short-term Cleanup and Hardening

**Created:** 2026-06-14
**Branch:** codex/showroom-v2-three-editor
**Baseline:** Phase 6 Final complete, release gate 31/31 pass

---

## Scope

Three self-contained items. No DB migrations, no breaking API changes.
`express-rate-limit` is the only new npm package (backend only).

## Dependency Graph

```
Task 1 (static cleanup) — independent, no deps
Task 2 (rate limiting)  — independent, no deps
Task 3 (asset picker)   — depends on: confirmed GET /api/admin/assets?kind=IMAGE&status=READY works
                          (verified in plan phase — route exists, params accepted)
```

Tasks 1 and 2 can be done in parallel; Task 3 is independent but runs last
because it is the most complex.

---

## Task 1 — Remove unused scaffold assets

**Type:** chore / cleanup
**Risk:** None — files confirmed unreferenced

### What to do
- Delete `frontend/public/react.svg`
- Delete `frontend/public/vite.svg`

### Acceptance criteria
- Neither file exists after the commit
- `cd frontend && npm run lint` — 0 errors
- `cd frontend && npm run build` — exits 0

### Verification
```powershell
cd frontend
npm run lint
npm run build
```

### Commit
```
chore: remove unused scaffold assets (react.svg, vite.svg)
```

---

## Task 2 — Rate limiting for all API endpoints

**Type:** feat / security
**Risk:** Low — test-environment bypass prevents breaking CI

### What to do

1. Install in backend:
   ```
   cd backend && npm install express-rate-limit
   ```

2. In `backend/src/server.js`, before existing route mounts:
   - Import `rateLimit` from `express-rate-limit`
   - Create `apiLimiter`: `windowMs: 60_000, limit: 100, skip: () => process.env.NODE_ENV === 'test'`
   - Create `adminLimiter`: `windowMs: 60_000, limit: 20, skip: () => process.env.NODE_ENV === 'test'`
   - Apply `apiLimiter` to all `/api/` traffic (before individual route mounts)
   - Apply `adminLimiter` to all `/api/admin/` traffic (before audit middleware)
   - Add `standardHeaders: true, legacyHeaders: false` to both limiters

3. The skip function ensures all existing integration tests (`NODE_ENV=test`) are unaffected.

### Route mounting order in server.js (after change)
```
app.use("/api/", apiLimiter)          ← NEW — general 100/min
app.use("/api/admin", adminLimiter)   ← NEW — admin 20/min (applied first, more specific)
app.use("/api/admin", auditAdminMutation)   ← existing
app.use("/api/admin/products", ...)   ← existing
...
```

### Acceptance criteria
- `GET /api/health` not rate-limited (health check is outside `/api/` prefix — verify)
- All existing `cd backend && npm test` integration tests pass
- `npm run release:verify` passes

### Verification
```powershell
cd backend
npm test
```

### Commit
```
feat(backend): add express-rate-limit to public and admin API routes
```

---

## Checkpoint A

- [ ] `npm run lint` (frontend) — 0 errors
- [ ] `npm run build` (frontend) — pass
- [ ] `cd backend && npm test` — all pass
- [ ] Proceed to Task 3 only if all pass

---

## Task 3 — Existing IMAGE asset picker for showroom thumbnail

**Type:** feat / UX
**Risk:** Medium — touches PropertyPanel.jsx (complex file, 21 KB)

### Context
- Current `ThumbnailInspector` (PropertyPanel.jsx lines 240–271) has two buttons: Capture, Upload
- New button: **"Choose existing"** opens an inline picker modal
- Backend: `GET /api/admin/assets?kind=IMAGE&status=READY` — confirmed working
- Save path: `saveShowroomSnapshot({ thumbnailAssetId })` in ShowroomEditorPage.jsx

### What to do

#### 3a — PropertyPanel.jsx changes
1. Add `onChooseExistingThumbnail` to the `PropertyPanel` props destructuring
2. Pass it through to `ThumbnailInspector` as `onChooseExisting`
3. Add `onChooseExisting` prop to `ThumbnailInspector`
4. Add a third button "Choose existing" in the `v2-spawn-actions` div
5. Add `AssetPickerModal` as a new function component in the same file:
   - Props: `{ open, onClose, onSelect }`
   - `open=false` → renders nothing
   - On mount when `open=true`: fetches `/api/admin/assets?kind=IMAGE&status=READY&limit=50`
   - Displays a CSS grid of asset thumbnails (use `asset.url` for `<img>` src)
   - Clicking an asset card calls `onSelect(asset.id, asset.url)` then `onClose()`
   - Shows "No images found" when list is empty
   - Shows loading state while fetching
6. Wire local `useState(pickerOpen)` in `ThumbnailInspector` to open/close the modal

#### 3b — ShowroomEditorPage.jsx changes
1. Add `handleChooseExistingThumbnail(assetId, assetUrl)`:
   - Calls `saveShowroomSnapshot({ thumbnailAssetId: assetId })` (existing helper)
   - Optionally calls `setLocalThumbnailUrl(assetUrl)` if the store exposes a preview setter
2. Pass as `onChooseExistingThumbnail` prop to `<PropertyPanel />`

#### 3c — CSS (frontend/src/index.css)
Add to the V2 editor section:
- `.v2-asset-picker-overlay` — fixed fullscreen backdrop, z-index above editor panels
- `.v2-asset-picker-modal` — centered white card, max-height scroll
- `.v2-asset-picker-grid` — CSS grid, 3 columns, gap 8px
- `.v2-asset-picker-card` — card with hover border highlight
- `.v2-asset-picker-card img` — 100% width, aspect-ratio 16/9, object-fit cover

### Acceptance criteria
- "Choose existing" button appears in PropertyPanel thumbnail section
- Clicking it opens a modal listing READY IMAGE assets
- Clicking an asset card closes modal and saves `thumbnailAssetId` to showroom
- Thumbnail preview updates to show selected asset
- Empty state when no READY IMAGE assets exist
- `npm run lint` — 0 errors
- `npm run build` — exits 0
- `npm run release:verify` — all pass

### Verification
```powershell
cd frontend
npm run lint
npm run build
npm run release:verify   # from repo root
```

Manual: In editor, open a showroom → Property panel → Thumbnail section → "Choose existing" button appears

### Commit
```
feat(editor): add existing IMAGE asset picker to showroom thumbnail
```

---

## Final Checkpoint

- [ ] `npm run release:verify` from repo root — all steps pass
- [ ] `docs/AI_TODO.md` — mark "Existing IMAGE asset picker" as done, mark rate limiting done, mark cleanup done

---

## Files Changed Summary

| Task | Files |
|---|---|
| 1 | `frontend/public/react.svg` (deleted), `frontend/public/vite.svg` (deleted) |
| 2 | `backend/src/server.js`, `backend/package.json`, `backend/package-lock.json` |
| 3 | `frontend/src/showroom-v2/editor/PropertyPanel.jsx`, `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx`, `frontend/src/index.css` |
