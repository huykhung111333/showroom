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
- [x] ▣ CHECKPOINT F — local release gate xanh (Playwright CI smoke 38/38) VÀ staging write smoke xanh 2026-07-09 (9/9 bước, xem chi tiết bên dưới). Không còn JWT/localStorage token trên đường chạy thật.

## Phase 7 readiness
- [x] Dọn e2e screenshot artifact — `frontend/tests/productEditor.e2e.spec.js` ghi debug screenshot vào Playwright output thay vì tracked `frontend/tests/snapshots/editor-shell.png`; verify: `cd frontend && npm run test:e2e -- tests/productEditor.e2e.spec.js --project=chromium` pass (7/7).
- [x] Chạy staging smoke read/write bằng session cookie + CSRF — dựng staging riêng 2026-07-09: Render service mới `showroom-api-staging` (free tier, branch `feat/account-system-mvp`) + database mới `showroom_staging` trong cùng Postgres instance free hiện có (tách biệt hoàn toàn dữ liệu, không đụng DB production); R2 bucket/worker tái dùng production (ghi giới hạn trong `public/tests/staging-smoke/`, tự dọn). `verify-login` (login→/me→logout) pass. `smoke-write.js --allow-staging-write` PASS 9/9 bước (create→PUT→complete→verify READY→Worker Range 206→delete→verify 404→Worker 404→audit events khớp). Bỏ qua bước replace/rollback Product (không set `STAGING_TEST_PRODUCT_ID`, không có endpoint tạo product đơn giản).
  - Phát hiện + sửa 2 bug thật trong lúc verify: (1) `scripts/lib/adminClient.js` không cập nhật lại CSRF token khi `/me` re-arm token mới (chỉ lưu token từ lúc login) → 403 khi gọi ghi sau khi đã gọi `/me`; (2) `scripts/smoke-write.js` dùng key tự sinh cục bộ để kiểm tra Worker thay vì key thật server trả về (server tự thêm hậu tố uniquify vào key mới, xem `uploadService.js:26`) → Worker check luôn 404 sai. Cả 2 đã sửa và commit (`2430060a`, `ba2bea22`); verify lại `verify-login` + `smoke-write.js` sau fix đều pass.
- [x] Quyết định staging — **giữ lại** làm staging thường trực cho Phase 7 (free tier, khớp giả định "Account MVP deployed on staging" trong spec). Mật khẩu admin staging đã đổi khác production (rotate 2026-07-09, lưu ở `STAGING_ADMIN_PASSWORD`/`STAGING_BACKEND_URL`, không dùng chung `ADMIN_PASSWORD` production nữa) để giảm rủi ro chia sẻ secret giữa 2 hệ thống độc lập. Lưu ý còn tồn: DB staging (`showroom_staging`) nằm chung 1 Postgres instance free với DB production (giới hạn Render 1 DB free/account) — theo dõi connection pool nếu dùng staging thường xuyên hơn cho Phase 7.
- [~] Viết spec riêng cho Phase 7 Publish Approval trước khi code — draft ở `docs/10_PUBLISH_APPROVAL_SPEC.md`. 6 open questions đã được trả lời và ghi vào §Decisions (2026-07-09): không khóa maker-checker cứng (permission tự tách vai); `ORG_ADMIN` + `SYSTEM_ADMIN` giữ publish trực tiếp, `ORG_EDITOR` luôn phải submit; Product/Showroom dùng chung 1 `PublishReview` + 1 queue nhưng code cuốn chiếu (Product trước); approval CHỈ áp dụng content org (system/shared không đụng, không tạo `PublishReview`); approve tự động publish (atomic, bỏ bước `/publish` riêng); retention/export theo đúng chính sách audit hiện có (append-only, ngoài MVP). Còn thiếu: người duyệt ký off spec, và Checkpoint F staging smoke (chưa có staging env — xem project memory).

## Known gaps từ code review (2026-07-09)
- [x] `docs/06_DEPLOYMENT.md` không liệt kê `SESSION_COOKIE_SAMESITE`/`SECURE`/`DOMAIN`/`NAME`, `CSRF_COOKIE_NAME` — bổ sung bảng env vars + bước verify cross-site cookie vào Deployment Flow.
- [x] Audit không ghi nhận mutation user/organization management — thêm pattern `user.create/update/disable/enable/logout-all` và `organization.create/update/disable/enable` vào `middleware/audit.js` + `AUDIT_ACTIONS`/`AUDIT_TARGET_TYPES` (`lib/audit.js`); test mới trong `backend/test/audit.integration.test.js`.
- [x] `UsersPage` không có UI gán `systemRoles` hay sửa user hiện có — thêm checkbox system roles vào form tạo + chế độ edit theo dòng (displayName/organizationRole/systemRoles) trong `AccountPages.jsx`, endpoint `updateUser` mới trong `adminApi.js`.
- [x] `/logout` và `/logout-all` chỉ xóa session cookie, để lại CSRF cookie — nay clear cả hai (`adminAuthRoutes.js`).
- [x] **`PENDING_PASSWORD_CHANGE` đã cài đặt** (2026-07-09). User tạo bằng `temporaryPassword` giờ nhận `status: PENDING_PASSWORD_CHANGE` thay vì `ACTIVE` (`adminUserRoutes.js`). `resolveSessionActor` trả `status` trên actor; `verifyAdminAuth` (`middleware/auth.js`) chặn 403 mọi request admin khác ngoài `/api/admin/auth/*` khi actor ở trạng thái này — login/me/logout/logout-all/change-password vẫn vào được. Endpoint mới `POST /api/admin/auth/change-password` (`adminAuthRoutes.js`): verify mật khẩu hiện tại, áp policy ≥12 ký tự cho mật khẩu mới, chuyển status về `ACTIVE`, thu hồi mọi session khác (giữ session hiện tại), ghi audit `auth.change_password` (thêm vào `AUDIT_ACTIONS`). Frontend: `AdminApp.jsx` chặn shell và hiện `ForcedPasswordChangeScreen` (class `admin-password-change-screen`, tách khỏi `admin-login-screen` để không xung đột với các bước chờ e2e sẵn có) khi `me.user.status === PENDING_PASSWORD_CHANGE`; `adminApi.changePassword()`; i18n en/vi namespace `changePassword`. Test: `backend/test/authRoutes.integration.test.js` (+6 test), `backend/test/userRoutes.integration.test.js` (cập nhật 1 assertion status), `frontend/tests/publishReview.e2e.spec.js` (`loginAs` tự hoàn tất bước đổi mật khẩu bắt buộc cho user tạo qua fixture). Verify: backend 290/290, frontend unit 394/394, lint, build, check:i18n, check:bundle, e2e:ci 42/42 đều xanh.

## Deferred (ngoài MVP)
- [x] ~~Phase 7 Publish Approval~~ — thực ra ĐÃ implement sau dòng này được viết; xem
  `tasks/todo-publish-approval.md` (Phase 1-4 + post-review fixes, tất cả checkpoint xanh,
  e2e:ci 41/41). Dòng "deferred" bên dưới hết hiệu lực, giữ lại chỉ để không mất lịch sử.

## Production Deploy (2026-07-09)
- [x] PR #8 (`feat/account-system-mvp` → `main`, merge `c50796c8`) merge — bao gồm account
  system MVP đầy đủ + Phase 7 Publish Approval + các fix từ code review (audit user/org,
  clear CSRF cookie khi logout, UI gán system role/edit user).
- [x] Set `SESSION_COOKIE_SAMESITE=none`/`SESSION_COOKIE_SECURE=true` trên Render production
  trước khi merge (an toàn vì code cũ chưa đọc biến này).
- [x] `prisma migrate deploy` (không có migration pending — DB production start command tự
  chạy migrate deploy mỗi lần boot, khác với `render.yaml` khai; xem project memory) +
  `npm run seed:admin` (SYSTEM_ADMIN đầu tiên: `admin@showroom.local`).
- [x] Verify cross-site login bằng browser thật (chrome-devtools MCP) đúng cặp domain
  `showroom-rho-inky.vercel.app` → `showroom-api-gzdy.onrender.com`: tạo temp test user, login
  qua form thật, xác nhận dashboard + mọi API admin trả 200, logout, xóa temp user.
- [x] Gỡ `JWT_SECRET` khỏi Render (không còn code nào dùng).
- [x] `/api/health` OK sau deploy.
