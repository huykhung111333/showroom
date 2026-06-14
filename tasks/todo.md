# Medium-term: Admin JWT Auth + Asset Optimization + R2 Pilot — Task List

**Branch:** codex/showroom-v2-three-editor
**Plan:** tasks/plan.md
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1 — JWT + bcrypt admin authentication

### Backend
- [x] `cd backend && npm install jsonwebtoken bcryptjs`
- [x] `backend/src/middleware/auth.js`: JWT Bearer primary; x-admin-api-key fallback when NODE_ENV=test
- [x] `backend/src/routes/adminAuthRoutes.js`: POST / → login → JWT 24h
- [x] `backend/src/server.js`: mount adminAuthRoutes at /api/admin/auth BEFORE auditAdminMutation
- [x] `backend/scripts/generateAdminCredentials.js`: prints JWT_SECRET + ADMIN_USERNAME + ADMIN_PASSWORD_HASH
- [x] `backend/test/adminAuth.test.js`: 8 tests — login, wrong creds, JWT on protected, legacy fallback
- [x] Verify: `cd backend && npm test` — 138/138 pass

### Frontend
- [x] `frontend/src/admin/adminAuth.js`: storage key → "showroom_admin_token"; migrate legacy key on read
- [x] `frontend/src/admin/adminApi.js`: header → "Authorization: Bearer"; add loginAdmin()
- [x] `frontend/src/admin/AdminApp.jsx`: AdminLoginScreen (username+password form); "Log out" button
- [x] Verify: lint 0 errors, build pass
- [x] Verify: `npm run release:verify` — 31/31 pass
- [x] Commit: `feat(auth): replace static API key with JWT + bcrypt login (fallback in test mode)`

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
