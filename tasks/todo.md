# Short-term Cleanup and Hardening — Task List

**Branch:** codex/showroom-v2-three-editor
**Plan:** tasks/plan.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1 — Remove unused scaffold assets

- [x] Delete `frontend/public/react.svg` — already absent, no action needed
- [x] Delete `frontend/public/vite.svg` — already absent, no action needed
- [x] Verify: files confirmed missing from `frontend/public/`
- [x] No commit needed (nothing to change)

---

## Task 2 — Rate limiting for all API endpoints

- [x] `cd backend && npm install express-rate-limit`
- [x] `backend/src/server.js`: import `rateLimit` from `express-rate-limit`
- [x] `backend/src/server.js`: create `apiLimiter` (100 req/min, skip in test)
- [x] `backend/src/server.js`: create `adminLimiter` (20 req/min, skip in test)
- [x] `backend/src/server.js`: apply `apiLimiter` before all `/api/` routes
- [x] `backend/src/server.js`: apply `adminLimiter` before `/api/admin/` routes
- [x] Verify: `cd backend && npm test` — 130/130 pass
- [x] Commit: `feat(backend): add express-rate-limit to public and admin API routes`

---

## Checkpoint A

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] `cd backend && npm test` — all pass

---

## Task 3 — Existing IMAGE asset picker for showroom thumbnail

- [x] `PropertyPanel.jsx`: add `onChooseExistingThumbnail` + `adminApiKey` to props
- [x] `PropertyPanel.jsx`: add `AssetPickerModal` component (loadAdminAssets + grid + select)
- [x] `PropertyPanel.jsx`: add `onChooseExisting` + `adminApiKey` to `ThumbnailInspector`
- [x] `PropertyPanel.jsx`: add "Choose existing" button in `ThumbnailInspector` JSX
- [x] `PropertyPanel.jsx`: wire `useState(pickerOpen)` + `key` reset to open/close modal
- [x] `ShowroomEditorPage.jsx`: add `handleChooseExistingThumbnail(assetId)`
- [x] `ShowroomEditorPage.jsx`: pass `onChooseExistingThumbnail` + `adminApiKey` to `<PropertyPanel />`
- [x] `frontend/src/index.css`: add `.v2-asset-picker-overlay`, `.v2-asset-picker-modal`, `.v2-asset-picker-grid`, `.v2-asset-picker-card`
- [x] Verify: `cd frontend && npm run lint` — 0 errors
- [x] Verify: `cd frontend && npm run build` — exits 0
- [x] Commit: `feat(editor): add existing IMAGE asset picker to showroom thumbnail`

---

## Final Checkpoint

- [ ] `npm run release:verify` from repo root — all steps pass
- [ ] `docs/AI_TODO.md`: mark rate limiting, cleanup, and asset picker as done
