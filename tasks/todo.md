# Short-term Cleanup and Hardening — Task List

**Branch:** codex/showroom-v2-three-editor
**Plan:** tasks/plan.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1 — Remove unused scaffold assets

- [ ] Delete `frontend/public/react.svg`
- [ ] Delete `frontend/public/vite.svg`
- [ ] Verify: `cd frontend && npm run lint` — 0 errors
- [ ] Verify: `cd frontend && npm run build` — exits 0
- [ ] Commit: `chore: remove unused scaffold assets (react.svg, vite.svg)`

---

## Task 2 — Rate limiting for all API endpoints

- [ ] `cd backend && npm install express-rate-limit`
- [ ] `backend/src/server.js`: import `rateLimit` from `express-rate-limit`
- [ ] `backend/src/server.js`: create `apiLimiter` (100 req/min, skip in test)
- [ ] `backend/src/server.js`: create `adminLimiter` (20 req/min, skip in test)
- [ ] `backend/src/server.js`: apply `apiLimiter` before all `/api/` routes
- [ ] `backend/src/server.js`: apply `adminLimiter` before `/api/admin/` routes
- [ ] Verify: `cd backend && npm test` — all pass
- [ ] Commit: `feat(backend): add express-rate-limit to public and admin API routes`

---

## Checkpoint A

- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] `cd backend && npm test` — all pass

---

## Task 3 — Existing IMAGE asset picker for showroom thumbnail

- [ ] `PropertyPanel.jsx`: add `onChooseExistingThumbnail` to props destructuring
- [ ] `PropertyPanel.jsx`: add `AssetPickerModal` function component (fetch + grid + select)
- [ ] `PropertyPanel.jsx`: add `onChooseExisting` prop to `ThumbnailInspector`
- [ ] `PropertyPanel.jsx`: add "Choose existing" button in `ThumbnailInspector` JSX
- [ ] `PropertyPanel.jsx`: wire `useState(pickerOpen)` to open/close `AssetPickerModal`
- [ ] `ShowroomEditorPage.jsx`: add `handleChooseExistingThumbnail(assetId, assetUrl)`
- [ ] `ShowroomEditorPage.jsx`: pass `onChooseExistingThumbnail` prop to `<PropertyPanel />`
- [ ] `frontend/src/index.css`: add `.v2-asset-picker-overlay`, `.v2-asset-picker-modal`, `.v2-asset-picker-grid`, `.v2-asset-picker-card`
- [ ] Verify: `cd frontend && npm run lint` — 0 errors
- [ ] Verify: `cd frontend && npm run build` — exits 0
- [ ] Commit: `feat(editor): add existing IMAGE asset picker to showroom thumbnail`

---

## Final Checkpoint

- [ ] `npm run release:verify` from repo root — all steps pass
- [ ] `docs/AI_TODO.md`: mark rate limiting, cleanup, and asset picker as done
