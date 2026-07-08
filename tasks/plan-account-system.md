# Implementation Plan — Account System MVP

Nguồn: [docs/08_ACCOUNT_SYSTEM_SPEC.md](../docs/08_ACCOUNT_SYSTEM_SPEC.md). Kế hoạch
này chỉ diễn giải spec thành task thực thi — không đổi quyết định kiến trúc trong
spec. Trạng thái spec: `sẵn sàng cho /plan` (§Review Verdict). Tạo 2026-07-08.

## Nguyên tắc

- **Additive-first, rollback-able**: schema Phase 1 chỉ thêm; cột mới nullable.
- **Dual auth qua ít nhất một chu kỳ deploy**: Bearer cũ + session mới cùng sống
  cho tới Phase 6 (Vercel/Render deploy không atomic).
- **Không đổi public route, viewer, worker** trong MVP.
- **Cắt dọc**: mỗi task đi trọn một đường (schema→API→test, hoặc API→UI→test).
- **Checkpoint là cổng người duyệt**: không sang phase khi checkpoint chưa xanh.

## Dependency graph

```txt
Phase 1 (schema + seed)          ── nền, phải xong trước mọi thứ
        │
        ▼
Phase 2 (auth runtime, cookie)   ── cần User/Session; dual-compat với Bearer
        │
        ▼
Phase 3 (authz + scoping)        ── cần req.actor từ session
        │
        ├──────────────► Phase 5 (audit attribution)  ── chỉ cần req.actor; //song song P4
        ▼
Phase 4 (user/org API + UI)      ── cần authz để phân quyền UI
        │
        ▼
Phase 6 (cleanup: bỏ Bearer cũ)  ── chỉ sau khi P2–P5 ổn trên staging
        │
        ▼
Phase 7 (publish approval)       ── DEFERRED, spec riêng, NGOÀI MVP
```

## Files chạm vào (đã verify trên code)

- `backend/prisma/schema.prisma` — thêm model + ownership + mở rộng `AuditEvent`
  (hiện `actor String` NOT NULL; đổi phải nullable + thêm cột nullable).
- `backend/prisma/seed.js` — seed `SYSTEM_ADMIN` đầu tiên.
- `backend/src/middleware/auth.js` — `verifyAdminAuth` (JWT Bearer) → session-first,
  giữ Bearer fallback; export `requireAuth`, `requirePermission`, ...
- `backend/src/middleware/audit.js` — `req.adminActor` → `req.actor` (§P5).
- `backend/src/routes/adminAuthRoutes.js` — hiện chỉ `POST /` trả JWT; thay bằng
  login/logout/logout-all/me theo session. Mount tại `server.js:97`.
- 10 file `admin*Routes.js` dùng `requireAdminApiKey*` → đổi `requireAuth` + scope.
- `backend/src/routes/adminUserRoutes.js`, `adminOrganizationRoutes.js` — MỚI.
- `backend/src/server.js` — CORS `credentials:true` (hiện chưa có), `cookie-parser`
  (chưa có), CSRF; mount router mới.
- `frontend/src/admin/adminAuth.js` — bỏ localStorage token → cookie-based.
- `frontend/src/admin/adminApi.js` — `credentials:"include"`.
- `frontend/src/admin/AdminApp.jsx`, `AuditPage.jsx` + trang users/organizations mới.

---

## Phase 1 — Additive Schema & Seed

**Mục tiêu**: có bảng account + ownership + seed admin mà KHÔNG đổi hành vi
Admin/Public.

### T1.1 — Schema account + ownership + AuditEvent (additive)
- Thêm `User`, `Organization`, `OrganizationMembership`, `SystemRoleAssignment`,
  `Session`, `LoginAttempt` (đúng §Data Model + index).
- Ownership vào `Product`/`Showroom`/`Asset`: `organizationId?`, `createdByUserId?`,
  `deletedAt?`, `deletedByUserId?`; `Asset.visibility (SYSTEM|ORGANIZATION)`.
- `AuditEvent`: thêm `actorUserId?`, `actorEmail?`, `organizationId?`,
  `actorSystemRoles`, `actorOrganizationRole?`, `ipAddress?`, `userAgent?`; **`actor`
  cũ chuyển nullable, không drop**; cột mới nullable. Giữ `requestId @unique`.
- **AC**: `prisma validate` pass; migration additive (không DROP/NOT NULL trên bảng
  có data); `AuditEvent.actor` hết `NOT NULL`.
- **Verify**: `cd backend && npm run prisma:generate` + review migration SQL.

### T1.2 — Backfill dữ liệu cũ = system/shared
- Migration/seed: `Product/Showroom/Asset.organizationId=null`,
  `Asset.visibility=SYSTEM`. Không tạo default org.
- **AC**: sau migrate mọi row cũ vẫn hiện ở Admin list + Public.
- **Verify**: migrate DB local có data mẫu; `npm test` backend xanh.

### T1.3 — Seed SYSTEM_ADMIN đầu tiên
- `seed.js`: đọc `ADMIN_USERNAME`, dùng `ADMIN_PASSWORD_HASH` hiện có; tạo `User` +
  `SystemRoleAssignment(SYSTEM_ADMIN)`; idempotent.
- **AC**: chạy 2 lần không tạo trùng.
- **Verify**: `node prisma/seed.js`; `User` count = 1.

> **CHECKPOINT A** — Local migrate+seed giữ nguyên Admin/Public. `npm run
> release:verify`. Cần người duyệt trước Phase 2.

---

## Phase 2 — Auth Runtime (cookie session, dual-compat)

**Mục tiêu**: Admin login/logout/refresh bằng httpOnly cookie session end-to-end;
Bearer cũ vẫn chạy song song.

### T2.1 — Lib: password policy, session token, permission derive
- Zod password policy (≥12) ở `backend/src/validation/`.
- Session token opaque, lưu `tokenHash`; helper create/verify.
- `derivePermissions(systemRoles, orgRole)` theo §Permission Catalog.
- **AC**: unit test derive (mỗi role → đúng tập permission) + hash.
- **Verify**: `cd backend && npm test`.

### T2.2 — Middleware `requireAuth` (session-first, Bearer fallback)
- Thử session cookie → set `req.actor` (§Backend Middleware); không có thì fallback
  Bearer cũ; test-only key chỉ dưới `NODE_ENV=test`.
- **AC**: cookie hợp lệ → `req.actor` đầy đủ; Bearer cũ vẫn qua; không có → 401.
- **Verify**: integration test cả hai đường auth.

### T2.3 — Endpoint login/logout/logout-all/me
- `adminAuthRoutes.js`: `POST /login` (rate-limit→verify→Session→cookie→LoginAttempt
  +audit→trả sanitized `me`, KHÔNG trả token), `/logout`, `/logout-all`, `GET /me`.
  Lockout per-user + throttle per-IP; codes 200/400/401/403/423/429.
- **AC**: sai 5 lần/15' → 423; `/me` trả user+roles+org+permissions; logout revoke;
  message không lộ user tồn tại.
- **Verify**: backend test login success/fail/lockout/logout/me.

### T2.4 — CORS + cookie-parser + CSRF
- `server.js`: `cors({credentials:true})` cho allowlist, `cookie-parser`, CSRF cho
  method unsafe; cookie attrs env-driven (`SESSION_COOKIE_SAMESITE/SECURE/DOMAIN`).
- **AC**: demo cross-site (`None;Secure`) gửi cookie; unsafe thiếu CSRF → từ chối.
- **Verify**: test cookie flags theo env + CSRF reject.

### T2.5 — Frontend cookie auth
- `adminAuth.js` bỏ token localStorage; `adminApi.js` `credentials:"include"` + CSRF;
  login screen states (loading/invalid/locked/rate-limited/server-error);
  `AdminApp.jsx` boot gọi `/me`.
- **AC**: refresh giữ session; không còn token trong localStorage/session.
- **Verify**: `cd frontend && npm run test:unit && npm run lint && npm run build`.

> **CHECKPOINT B** — Login/logout/refresh qua cookie; API admin cũ vẫn chạy; hai
> auth path còn sống. `npm run release:verify`. Cần người duyệt.

---

## Phase 3 — Authorization & Scoping

**Mục tiêu**: mọi admin list/detail/mutation scope theo `req.actor`; public không
đổi. Cắt dọc theo resource.

### T3.1 — Actor resolution + permission/resource middleware
- `requirePermission`, `requireSystemRole`, `requireOrgRole`,
  `resolveResourceScope`, `requireResourceAccess(type,id,action)`.
- **AC**: unit test allow/deny theo actor.
- **Verify**: `cd backend && npm test`.

### T3.2 — Scope Product routes
- `adminProductRoutes.js` (+editor) dùng actor; org actor chỉ org mình + shared;
  không sửa shared.
- **AC**: org A không đọc/sửa Product org B (404/403); public product không đổi.
- **Verify**: integration cross-org + public product smoke.

### T3.3 — Scope Showroom routes
- Tương tự cho `adminShowroomRoutes.js`.
- **AC/Verify**: cross-org test + public showroom smoke pass.

### T3.4 — Scope Asset + Upload; shared asset read/use
- `adminAssetRoutes.js`, `adminUploadRoutes.js`: scope actor; org actor dùng được
  shared nhưng không mutate/delete.
- **AC**: org actor upload vào org mình; đọc shared OK; sửa shared → 403.
- **Verify**: integration + asset upload/preview smoke.

### T3.5 — SYSTEM-only guard cho resource chưa có ownership
- `adminEnvironmentRoutes.js`, `adminShowroomTemplateRoutes.js`,
  `adminProductPresetRoutes.js`: mutate yêu cầu system permission (đóng lỗ template
  hiện mở cho mọi admin).
- **AC**: org actor không mutate Environment/Template/Preset (403); system OK.
- **Verify**: integration test.

> **CHECKPOINT C** — Cross-org bị chặn server-side; public route + publish smoke
> pass. `npm run release:verify`. Cần người duyệt.

---

## Phase 4 — Minimal User/Organization (API + UI)

**Mục tiêu**: SYSTEM_ADMIN tạo org + org user; ORG_ADMIN quản lý trong org mình.
Cắt dọc theo entity.

### T4.1 — Organizations API
- `adminOrganizationRoutes.js`: list/create/detail/patch/disable/enable; chỉ
  SYSTEM_ADMIN; không DELETE.
- **AC**: chỉ SYSTEM_ADMIN thao tác; disable org chặn user active mới.
- **Verify**: backend test.

### T4.2 — Users API
- `adminUserRoutes.js`: list/create/detail/patch/disable/enable/logout-all + scope
  (SYSTEM_ADMIN all; ORG_ADMIN org mình). Email normalize+unique, password policy,
  ORG_ADMIN không gán system role/không tạo ngoài org.
- **AC**: ORG_ADMIN không tạo user ngoài org, không gán system role.
- **Verify**: backend test scope.

### T4.3 — Frontend /admin/organizations
- List + create/edit/disable/enable, permission-aware.
- **AC**: chỉ SYSTEM_ADMIN thấy; gọi API đúng.
- **Verify**: `npm run test:unit` + e2e smoke.

### T4.4 — Frontend /admin/users + nav + 401/403
- List/create/edit/disable; nav permission-aware; 401 (redirect, giữ editor draft) /
  403 (permission message).
- **AC**: SYSTEM_ADMIN tạo org admin; org admin chỉ thấy data org mình.
- **Verify**: `npm run test:unit && lint && build && test:e2e:ci`.

> **CHECKPOINT D** — SYSTEM_ADMIN tạo org+org admin; org admin chỉ thấy org mình.
> `npm run release:verify`. Cần người duyệt.

---

## Phase 5 — Audit Attribution (song song được với Phase 4)

**Mục tiêu**: audit ghi actor thật + org/IP/UA, giữ redaction.

### T5.1 — Audit write-path → req.actor
- `audit.js`: `actor: req.adminActor` → lấy từ `req.actor` (actorUserId/actorEmail/
  organizationId/ipAddress/userAgent/actorSystemRoles); `recordAuditEvent` nhận field
  mới; giữ redact password/token/cookie/authorization/secret/presigned/R2; giữ bất
  biến 1-event/request cho `requestId`. Filter org/user ở `adminAuditRoutes.js` +
  `AuditPage.jsx`.
- **AC**: audit chỉ ra user thật + requestId; không lộ secret; org admin chỉ thấy
  audit org mình.
- **Verify**: backend test attribution + redaction.

> **CHECKPOINT E** — Audit đúng user thật, không lộ secret. Cần người duyệt.

---

## Phase 6 — Cleanup (bỏ Bearer cũ)

**Mục tiêu**: gỡ env-only admin login khỏi runtime sau khi staging xanh.

### T6.1 — Gỡ legacy runtime auth
- Bỏ JWT Bearer/env-login khỏi runtime; test-only helper chỉ dưới `NODE_ENV=test`;
  không expose `x-admin-api-key` ngoài test.
- **AC**: staging smoke pass không cần Bearer/localStorage token.

### T6.2 — Docs + smoke/deploy
- Cập nhật deployment env docs; smoke read/write dùng login mới.
- **AC**: staging read+write smoke pass với login mới.
- **Verify**: `npm run release:verify` + staging smoke.

> **CHECKPOINT F** — Staging smoke xanh không còn JWT/localStorage. Cần người duyệt.

---

## Ngoài phạm vi MVP (không làm)

Phase 7 Publish Approval (`PublishReview`, submit/approve/reject/cancel) + toàn bộ
§Deferred Phase Backlog. Chỉ mở khi account/session/org scoping qua staging và có
spec riêng.

## Gate

Task "done" khi code + test liên quan xanh. Phase "done" khi checkpoint xanh qua
`npm run release:verify` + người duyệt. Không nhảy phase khi checkpoint đỏ.
