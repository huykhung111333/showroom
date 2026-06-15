# Stabilisation & Hardening — Task List

**Branch:** codex/stabilise → main
**Plan:** tasks/plan-stabilise.md
**Spec:** SPEC.md §"Showroom Stabilisation & Hardening"
**Status key:** `[ ]` pending · `[x]` done · `[~]` in progress · `[!]` blocked

---

## Task 1 — Fix E2E stale selectors + DB isolation (P1-B)

- [x] `frontend/playwright.config.js:43` — `workers: 1` (remove `env.CI ? 1 : undefined`)
- [x] `frontend/tests/admin.smoke.spec.js:89` — remove `page.once("dialog")`, add `page.getByRole("button", { name: "Delete" }).click()` after "Delete Environment" click
- [x] `frontend/tests/admin.smoke.spec.js:158` — same native-dialog → ConfirmDialog fix for asset delete
- [x] `frontend/tests/admin.smoke.spec.js:155` — `.admin-status-ready` → `.badge--ready`
- [x] `frontend/tests/showroom.smoke.spec.js:313` — `"DRAFT"` → `"Draft"`
- [x] `frontend/tests/showroom.smoke.spec.js:316` — `"PUBLISHED"` → `"Published"`
- [x] `frontend/tests/showroom.smoke.spec.js:320` — `"DRAFT"` → `"Draft"`
- [x] `frontend/tests/showroom.smoke.spec.js:323` — `"ARCHIVED"` → `"Archived"`
- [x] Verify: `cd frontend && npx playwright test --project=chromium` — 0 failures
- [x] Verify: `npm run release:verify` — exits 0

---

## Task 2 — JWT login helper for automation scripts (P1-A)

- [x] Create `scripts/lib/adminClient.js` with `createAdminClient({ apiBase, username, password })`
- [x] Helper calls `POST /api/admin/auth`, caches JWT, retries once on 401
- [x] `scripts/smoke-write.js` — replace `x-admin-api-key` header with `adminClient.adminFetch`; remove `ADMIN_API_KEY` guard
- [x] `scripts/smoke-read.js` — same replacement
- [x] `backend/scripts/importR2Products.js` — replace `api()` function headers with `adminClient`
- [x] `backend/scripts/verifyR2Assets.js` — replace `adminHeaders` with `adminClient`
- [x] Verify: `cd backend && npm test` — 139 tests pass

---

## Task 3 — Worker allowlist + upload prefix validation (P2-A)

- [x] `workers/asset-proxy/src/index.js` — replace `PRIVATE_PREFIXES`/`isPrivateKey` with `ALLOWED_PREFIXES`/`isAllowedKey`
- [x] `workers/asset-proxy/src/index.js` — change guard: `if (!isAllowedKey(key))` → 404
- [x] `backend/src/validation/uploadSchemas.js` — add `.refine()` to key field: must start with `public/`, `products/`, or `hdr/`
- [x] `workers/asset-proxy/src/index.test.js` — add boundary tests: `internal/` → 404, `temp/` → 404, `products/` → pass-through
- [x] Verify: `cd workers/asset-proxy && npm test` — all pass
- [x] Verify: `cd backend && npm test` — 139 pass; upload with blocked prefix → 400

---

## Task 4 — Preview token expiry + rotation (P2-B)

- [x] `backend/prisma/schema.prisma` — add `previewTokenExpiresAt DateTime?` to `ShowroomDraft`
- [x] Run `cd backend && npx prisma migrate dev --name add_preview_token_expiry`
- [x] Add backfill SQL in migration: `UPDATE "ShowroomDraft" SET "previewTokenExpiresAt" = NOW() + INTERVAL '7 days'`
- [x] Find draft create/upsert — set `previewTokenExpiresAt` from `PREVIEW_TOKEN_TTL_DAYS` env (default 7 days)
- [x] `backend/src/routes/showroomRoutes.js` — add expiry check before serving draft snapshot; return 410 if expired
- [x] `backend/src/routes/showroomRoutes.js` — add `Referrer-Policy: no-referrer` header on preview responses
- [x] Add admin route `POST /api/admin/showrooms/:id/draft/rotate-token` — new token + reset expiry
- [x] Add integration tests: valid token → 200, expired → 410, rotated old token → 410
- [x] Verify: `cd backend && npm test` — all pass including new tests

---

## Task 5 — preserveDrawingBuffer opt-in + chunk split (P3)

- [x] `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx:408` — change `preserveDrawingBuffer: true` to `preserveDrawingBuffer: props.preserveDrawingBuffer ?? false`
- [x] Confirm no thumbnail-capture caller needs to pass `preserveDrawingBuffer={true}`; if none, just remove the flag entirely
- [x] `frontend/vite.config.js` — add `build.rollupOptions.output.manualChunks` splitting `three-vendor` and `react-vendor`
- [x] Verify: `cd frontend && npm run lint` — 0 errors
- [x] Verify: `cd frontend && npm run build` — succeeds; inspect chunk sizes in dist/assets/

---

## Task 6 — CI chunk-size gate (P3)

- [x] Create `scripts/check-bundle-size.js` — reads `dist/assets/*.js`, gzip-tests each, fails if any > 512 000 bytes
- [x] `frontend/package.json` — add `"check:bundle": "node ../scripts/check-bundle-size.js dist/assets"`
- [x] Root `package.json` — add `check:bundle` step after build in `release:verify`
- [x] Verify: `npm run check:bundle` exits 0 after Task 5 split
- [x] Verify: `npm run release:verify` — exits 0 end-to-end

---

## Final Gate

- [x] `cd backend && npm test` — all pass
- [x] `cd frontend && npm run lint && npm run build` — pass
- [x] `cd workers/asset-proxy && npm test` — all pass
- [x] `npm run release:verify` — exits 0
