# Medium-term: Admin JWT Auth + Asset Optimization + R2 Pilot — Task List

**Branch:** codex/showroom-v2-three-editor
**Plan:** tasks/plan.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1 — JWT + bcrypt admin authentication

### Backend
- [ ] `cd backend && npm install jsonwebtoken bcryptjs`
- [ ] `backend/src/middleware/auth.js`: add JWT Bearer verification; keep x-admin-api-key fallback when `NODE_ENV=test`
- [ ] `backend/src/routes/adminAuthRoutes.js`: new file — `POST /` accepts `{username, password}`, returns `{token, expiresIn}`
- [ ] `backend/src/server.js`: import + mount `adminAuthRoutes` at `/api/admin/auth` BEFORE `auditAdminMutation`
- [ ] `backend/scripts/generateAdminCredentials.js`: CLI tool — `node scripts/generateAdminCredentials.js <password>` → prints `JWT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`
- [ ] `backend/test/adminAuth.test.js`: tests for login success, wrong password (401), missing body (400), JWT works on protected route, invalid JWT (401)
- [ ] Verify: `cd backend && npm test` — all pass (130+ including new auth tests)

### Frontend
- [ ] `frontend/src/admin/adminAuth.js`: change storage key to `"showroom_admin_token"`; keep same export names; add migration (clear old key on read)
- [ ] `frontend/src/admin/adminApi.js`: change header `"x-admin-api-key"` → `"Authorization": "Bearer " + token`; add `loginAdmin(username, password)` function
- [ ] `frontend/src/admin/AdminApp.jsx`: replace `AdminKeyScreen` with `AdminLoginScreen` (username + password form → calls `loginAdmin` → stores JWT); add 401 handler to force re-login
- [ ] Verify: `cd frontend && npm run lint` — 0 errors
- [ ] Verify: `cd frontend && npm run build` — pass
- [ ] Verify: `npm run release:verify` — 31/31 pass (E2E uses x-admin-api-key fallback in NODE_ENV=test)
- [ ] Commit: `feat(auth): replace static API key with JWT + bcrypt login (fallback in test mode)`

---

## Checkpoint A

- [ ] `cd backend && npm test` — all pass
- [ ] `cd frontend && npm run lint` — 0 errors
- [ ] `cd frontend && npm run build` — pass
- [ ] `npm run release:verify` — 31/31

---

## Task 2 — Asset optimization scripts

- [ ] `cd backend && npm install @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions`
- [ ] `backend/scripts/verifyAssetSizes.js`: read-only; list READY assets from DB with size; flag HDR > 8 MB and MODEL > 10 MB
- [ ] `backend/scripts/optimizeAssets.js`: `--dry-run` flag; per-asset: download → backup original → optimize (GLB: gltf-transform pipeline; HDR: ffmpeg if available) → compare size → re-upload if saving ≥ 20% → update DB sizeBytes
- [ ] GLB pipeline: `dedup()`, `prune()`, `quantize()` only (no native binary deps)
- [ ] HDR: detect `ffmpeg` via `where ffmpeg` (Windows) / `which ffmpeg` (Unix); if not found — skip with instructions
- [ ] Backup logic: save `{key}.original{ext}` only if it doesn't already exist (never overwrite)
- [ ] Verify: `node scripts/verifyAssetSizes.js` — runs, prints table
- [ ] Verify: `node scripts/optimizeAssets.js --dry-run` — runs, prints plan
- [ ] Verify: `npm run release:verify` — 31/31
- [ ] Commit: `feat(scripts): add asset size verification and optimization scripts`

---

## Checkpoint B

- [ ] `node scripts/verifyAssetSizes.js` — clean output
- [ ] `node scripts/optimizeAssets.js --dry-run` — clean output
- [ ] `npm run release:verify` — 31/31

---

## Task 3 — R2 production pilot verification

- [ ] `backend/scripts/verifyR2Pilot.js`: 7-check end-to-end script (env vars → connectivity → write → read via Worker → CORS GET → CORS preflight → cleanup)
- [ ] Uses `storageProvider` abstraction for R2 operations; `fetch` for Worker URL checks
- [ ] Exit code 0 if all checks pass, exit 1 if any fail
- [ ] `docs/R2_PRODUCTION_SETUP.md`: env vars reference, R2 CORS JSON config, lifecycle rule, Worker binding setup, pre-flight checklist, rollback instructions
- [ ] Verify: `node scripts/verifyR2Pilot.js` — all ✓ (requires real R2 credentials in .env)
- [ ] Verify: `npm run release:verify` — 31/31
- [ ] Commit: `feat(r2): R2 pilot verification script and production setup docs`

---

## Final Checkpoint

- [ ] `npm run release:verify` — all steps pass
- [ ] `docs/AI_TODO.md`: mark admin auth, asset optimization, R2 pilot as done
