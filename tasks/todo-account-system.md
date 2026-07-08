# Account System MVP — Todo

Nguồn: [tasks/plan-account-system.md](plan-account-system.md) ·
Spec: [docs/08_ACCOUNT_SYSTEM_SPEC.md](../docs/08_ACCOUNT_SYSTEM_SPEC.md).
Tạo 2026-07-08. Đánh dấu `[x]` khi task + verify của nó xanh.

## Phase 1 — Additive Schema & Seed
- [x] T1.1 Schema account + ownership + AuditEvent additive (`schema.prisma`) — migration `20260708120000_add_account_system`, test `backend/test/accountSchema.test.js` (159/159 pass)
- [x] T1.2 Backfill dữ liệu cũ = system/shared — invariant thỏa bởi default của migration T1.1; khóa bằng `backend/test/backfillOwnership.test.js` (162/162 pass)
- [x] T1.3 Seed SYSTEM_ADMIN đầu tiên — lib `src/lib/adminSeed.js` + runner `prisma/seedSystemAdmin.js` (`npm run seed:admin`), idempotent (dev DB: users=1, system_admin_roles=1); test `backend/test/seedSystemAdmin.test.js` (165/165 pass)
- [~] ▣ CHECKPOINT A — backend suite xanh (165/165), backfill giữ Admin/Public; full `release:verify` HOÃN vì blocker migration-readiness có sẵn (docs/05_DECISIONS.md), chờ người duyệt trước Phase 2

## Maintenance (trước Phase 2)
- [x] DR1 Dọn drift checksum migration ở dev DB — `_prisma_migrations` ghi checksum cũ cho `20260615141348_add_preview_token_expiry` (dev DB migrate bằng bản nháp trước khi commit; xác nhận không phải artifact CRLF/LF), chặn `prisma migrate dev`. Fix không phá dữ liệu: backup dòng cũ → xóa → `migrate resolve --applied` để Prisma re-record đúng checksum file hiện tại. Kết quả: checksum khớp, `migrate dev` không còn đòi reset (chỉ tạo migration rỗng vì schema đã đồng bộ), `migrate status` up-to-date, 27 migrations giữ nguyên, dev data còn nguyên (users=1/products=4/assets=33), suite 165/165. Chỉ tác động dev DB local; CI/prod build từ đầu qua `migrate deploy` nên không dính drift này.

## Phase 2 — Auth Runtime (cookie, dual-compat)
- [x] T2.1 Lib: password policy + session token + permission derive — `src/lib/permissions.js` (catalog + `derivePermissions`), `src/lib/sessionToken.js` (opaque token + sha256 hash), `src/validation/authSchemas.js` (password ≥12); test `backend/test/authPrimitives.test.js` (171/171 pass)
- [x] T2.2 Middleware session-first + Bearer fallback — `src/lib/sessionService.js` (`resolveSessionActor`), augment `verifyAdminAuth` (auth.js) chấp nhận session cookie trước, giữ Bearer; `cookie-parser` wired ở server.js; test `backend/test/sessionAuth.integration.test.js` (174/174 pass)
- [x] T2.3 Endpoint login/logout/logout-all/me + lockout — `adminAuthRoutes.js` (giữ legacy JWT `POST /`), `src/lib/authService.js` (lockout per-user + throttle per-IP, `buildMePayload`), `src/lib/sessionCookie.js` (flags env-driven, fixed 24h/7d remember-me); test `backend/test/authRoutes.integration.test.js` (181/181 pass). Codes 200/400/401/423/429; login không lộ user tồn tại; không trả token trong body.
- [x] T2.4 CORS credentials + cookie-parser + CSRF — `cors({credentials:true})`, `src/lib/csrf.js` (double-submit: chỉ ép khi có session cookie, path Bearer/api-key bỏ qua), login/`me` phát CSRF cookie, cookie flags env-driven chia sẻ (`cookieSecurityFlags`); test `backend/test/csrfAndCookies.test.js` + cập nhật T2.2/T2.3 (186/186 pass). cookie-parser đã wire ở T2.2.
- [x] T2.5 Frontend cookie auth — `src/admin/authHeaders.js` (SESSION_SENTINEL + CSRF header, module thuần), `adminApi.js` (`credentials:"include"`, login→`/login`, `fetchMe`/`logoutAdmin`), `adminAuth.js` (bỏ localStorage token), `AdminApp.jsx` (boot gọi `/me`, gate theo me, sentinel giữ 296 call-site), login screen states (invalid/locked/rate-limited/server), i18n en+vi; test `frontend/tests/authHeaders.test.js`. Verify: test:unit 380/380, lint, build, check:i18n, check:bundle đều xanh. ⚠️ e2e login helper (username→token) CHƯA cập nhật — ngoài verify T2.5, cần trước khi merge.
- [x] ▣ CHECKPOINT B — ĐÃ XÁC MINH LIVE. Cookie login đầu-cuối trong browser thật: admin.smoke + productEditor.e2e 19/19, showroom-v2-editor 2/2. E2e login helper cập nhật (seed SYSTEM_ADMIN testadmin vào DB e2e; selector `.admin-login-screen`; assertion Bearer→cookie; loại auth-probe 401 khỏi failed/console collectors). Full e2e:ci 36/38 pass — 2 fail còn lại là `showroom.smoke` stale CÓ SẴN (button product/publish đã gỡ), không liên quan auth. Phát hiện + sửa bug CSRF cross-site (token qua body thay vì cookie) — commit e064bfc. Hai auth path cùng sống. Cần người duyệt trước Phase 3.

## Phase 3 — Authorization & Scoping
- [x] T3.1 Actor resolution + permission/resource middleware — `src/lib/authz.js` (`canAccessResource`/`resourceScopeWhere`/`hasPermission`/`legacySystemActor`), `src/middleware/authz.js` (`requirePermission`/`requireSystemRole`/`requireOrgRole`/`requireResourceAccess`), legacy Bearer/api-key → SYSTEM_ADMIN actor trong auth.js; test `backend/test/authz.test.js` (194/194 pass)
- [x] T3.2 Scope Product routes — list lọc `resourceScopeWhere(actor)`, detail/mutation check `assertResourceAccess` (adminProductRoutes + adminProductEditorRoutes), create gán `organizationId`/`createdByUserId` từ actor; test `backend/test/productScoping.integration.test.js` (198/198). Cross-org detail 404 / mutation 403; legacy admin thấy tất cả.
- [x] T3.3 Scope Showroom routes — `requireShowroom(id, actor, action)` + `resourceScopeWhere` list + create/duplicate ownership (adminShowroomRoutes); test `backend/test/showroomScoping.integration.test.js` (202/202). Cross-org detail 404 / publish 403; legacy admin thấy tất cả.
- [x] T3.4 Scope Asset + Upload — `requireAsset(id, actor, action)` + list `resourceScopeWhere`, create/upload gán `organizationId`+`visibility`, bulk ops (validate-all/delete-invalid/preview-backfill) gate `SYSTEM_SHARED_MANAGE`, complete/cancel/retry upload check write-access; test `backend/test/assetScoping.integration.test.js` (206/206). Org actor dùng shared (read) nhưng không mutate (403); cross-org 404.
- [x] T3.5 SYSTEM-only guard cho Environment/Template/Preset — `requireSystemManageForMutations` (mutate cần `SYSTEM_SHARED_MANAGE`, GET mở) wired vào 3 router; test `backend/test/systemResourceGuard.integration.test.js` (210/210). Đóng lỗ "mọi admin sửa template". Org đọc/dùng được, mutate → 403; system admin không bị chặn.
- [x] ▣ CHECKPOINT C — cross-org bị chặn server-side (product/showroom/asset scoping tests), public routes KHÔNG bị đụng (productRoutes/showroomRoutes public GET giữ nguyên), publish/regression backend 210/210 xanh. Legacy Bearer = SYSTEM_ADMIN giữ dual-auth. Cần người duyệt trước Phase 4.

## Phase 4 — User/Organization (API + UI)
- [x] T4.1 Organizations API — `adminOrganizationRoutes.js` (list/create/detail/patch/disable/enable, no DELETE), gate `system.organizations.manage`; `validation/organizationSchemas.js`; test `backend/test/organizationRoutes.integration.test.js` (213/213). Org actor → 403; duplicate slug → 409.
- [x] T4.2 Users API + scope — `adminUserRoutes.js` (list/create/detail/patch/disable/enable/logout-all), gate `system.users.manage` OR `org.users.manage`; scope: system=all+system-roles, org=own-org-only/no-system-roles/no-cross-org; email normalize+unique (409), password ≥12 (400), disabled org chặn user mới (409); `validation/userSchemas.js`; test `backend/test/userRoutes.integration.test.js` (217/217). User tạo ACTIVE với mật khẩu tạm (không ép đổi).
- [x] T4.3 Frontend /admin/organizations — `AccountPages.jsx` OrganizationsPage (list + create + enable/disable), API trong adminApi.js, route + nav (gate `system.organizations.manage`).
- [x] T4.4 Frontend /admin/users + nav + 401/403 — UsersPage (list + create với org/role selector, enable/disable), nav permission-aware qua `accountNav.js` (`visibleNavItems`, test `tests/accountNav.test.js`), 401 → onSessionExpired/setMe(null) app-level, 403 → error message + nav ẩn. Verify: test:unit 383/383, lint, build, check:i18n, check:bundle đều xanh.
- [~] ▣ CHECKPOINT D — backend đã CHỨNG MINH (T4.1/T4.2 integration: SYSTEM_ADMIN tạo org + org user; org admin chỉ thấy/thao tác org mình, cross-org 404/403). Frontend wired + gate nav. Live/e2e cho UI mới CHƯA chạy — khuyến nghị smoke trước merge. Cần người duyệt trước Phase 5/6.

## Phase 5 — Audit Attribution (song song P4)
- [x] T5.1 Audit write-path → req.actor + org/IP/UA, giữ redaction — `src/lib/audit.js`, `src/middleware/audit.js`, audit filters UI/API; visual editor publish audit regression; test `backend/test/audit.integration.test.js`.
- [x] ▣ CHECKPOINT E — audit đúng user thật, không lộ secret. Verify: `npm run release:verify` pass (backend 217/217, worker 12/12, frontend unit 383/383, Playwright 38/38).

## Phase 6 — Cleanup
- [x] T6.1 Gỡ legacy Bearer/env-login khỏi runtime — removed JWT route/fallback, removed `jsonwebtoken`, Bearer now 401; test-only `x-admin-api-key` stays under `NODE_ENV=test`.
- [x] T6.2 Cập nhật docs + smoke/deploy — staging/admin scripts use session cookie + CSRF via `scripts/lib/adminClient.js`; docs/env/render/agent guidance no longer require JWT.
- [~] ▣ CHECKPOINT F — local release gate xanh không còn JWT/localStorage token. Verify: `npm run release:verify` pass (Playwright CI smoke 38/38). Staging smoke chưa chạy vì shell hiện chưa có `BACKEND_URL`, `WORKER_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `TARGET_ENVIRONMENT`, `STAGING_TEST_PRODUCT_ID`.

## Phase 7 readiness
- [x] Dọn e2e screenshot artifact — `frontend/tests/productEditor.e2e.spec.js` ghi debug screenshot vào Playwright output thay vì tracked `frontend/tests/snapshots/editor-shell.png`; verify: `cd frontend && npm run test:e2e -- tests/productEditor.e2e.spec.js --project=chromium` pass (7/7).
- [ ] Chạy staging smoke read/write bằng session cookie + CSRF sau khi có env staging ở Checkpoint F — đã tự set URL từ docs và chạy read-only ngày 2026-07-09: `BACKEND_URL=https://showroom-api-gzdy.onrender.com`, `WORKER_URL=https://showroom-production-assets.huykhug98.workers.dev`, kết quả 14 pass / 0 fail / 3 skipped (admin checks skipped vì không có plaintext `ADMIN_PASSWORD`). Render service hiện là `NODE_ENV=production`, branch `main`, production Vercel origin; không tự tạo admin/test product hoặc chạy write smoke trên service này.
- [~] Viết spec riêng cho Phase 7 Publish Approval trước khi code — draft ở `docs/10_PUBLISH_APPROVAL_SPEC.md`; cần người duyệt + trả lời open questions sau khi staging smoke xanh.

## Deferred (ngoài MVP)
- [ ] Phase 7 Publish Approval — chỉ mở implementation sau khi MVP qua staging và `docs/10_PUBLISH_APPROVAL_SPEC.md` được duyệt
