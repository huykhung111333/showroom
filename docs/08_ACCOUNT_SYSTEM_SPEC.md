# Account System Spec

Last revised: 2026-07-18.

> Current status: the STAFF account system described here is implemented. Its
> original MVP exclusion of public/customer accounts was historical scope, not a
> current product non-goal. The approved additive CUSTOMER profile/avatar/library
> extension is specified in `docs/16_USER_PROFILE_SYSTEM_SPEC.md` and implemented
> behind default-off feature flags. Future email/OAuth/MFA work is in
> `docs/18_FUTURE_AUTH_SPEC.md`; export/closure is in
> `docs/17_ACCOUNT_EXPORT_AND_CLOSURE_SPEC.md`.

## Review Verdict

Verdict (2026-07-06): `NEEDS REVISION` before implementation.

Update (2026-07-08): các "Open Decisions Before Coding" từng chặn đã được chốt
trong spec (xem §Resolved Decisions Before Coding), grounded vào một lần đọc
trực tiếp code auth/CORS/audit hiện tại (`backend/src/middleware/auth.js`,
`server.js`, `prisma/schema.prisma`) và lộ trình hosting đã xác nhận: demo
Vercel + Render miễn phí bây giờ → VPS riêng về sau. Với các quyết định đó đã
khóa, spec sẵn sàng cho `/plan`; phần còn lại là implementation, không phải
tranh luận kiến trúc thêm.

Lý do: spec account system ban đầu đi đúng hướng nhưng đang trộn quá nhiều
phạm vi vào một lần triển khai: auth/session, organization tenancy, ownership
resource, audit attribution, hard delete, public URL strategy và publish approval.
Với codebase hiện tại, triển khai tất cả cùng lúc có rủi ro cao làm gãy Admin,
public catalog/showroom, upload asset, publish validation và smoke/deploy flow.

Spec này đã được chỉnh lại theo hướng:

- MVP nhỏ, an toàn, có thể migrate và rollback.
- Không đổi public URL trong phase đầu.
- Không làm publish approval/hard delete thật trong MVP.
- Bổ sung security/API/migration/test contract để dev không phải đoán.
- Giữ tương thích với auth hiện tại: env admin + JWT Bearer đang là runtime
  hiện tại; `x-admin-api-key` chỉ là test-only.

## Mục Tiêu

Thay auth hiện tại từ một admin cấu hình bằng env (`ADMIN_USERNAME`,
`ADMIN_PASSWORD_HASH`, `JWT_SECRET`, JWT 24h) thành hệ thống tài khoản thật cho
Admin/CMS:

- User account riêng cho từng người vận hành.
- Organization/Workspace cho từng client.
- System admin quản lý toàn hệ thống.
- Role và permission theo scope system/org.
- Server-side session có revoke/logout.
- Audit attribution theo user thật, kèm request id, IP, User-Agent.
- Org-scoped Admin data để client chỉ thấy/sửa tài nguyên của organization mình.

Spec này là tài liệu triển khai định hướng. Không phải migration đã chạy.

## MVP Scope

Phase đầu chỉ làm các phần bắt buộc để có account system an toàn:

1. Thêm User, Organization, OrganizationMembership, SystemRoleAssignment,
   Session, LoginAttempt.
2. Seed/migrate admin hiện tại thành `SYSTEM_ADMIN`.
3. Đổi runtime admin auth sang httpOnly cookie + server-side session.
4. Thêm `GET /api/admin/auth/me` làm nguồn truth cho user/role/permissions.
5. Thêm org ownership/scoping tối thiểu cho Product, Showroom, Asset.
6. Admin list/detail/mutation phải scope theo actor.
7. Thêm User/Organization management tối thiểu.
8. Audit event ghi actor user/org/IP/User-Agent.
9. Cập nhật smoke/deploy docs/scripts cho auth mới.

MVP STAFF ban đầu không làm public user account, SSO, MFA, email invite/reset, billing,
public URL migration, publish approval queue, hard delete thật cho org resource,
hoặc advanced audit permissions.

## Non-Goals Phase Đầu

- Không làm public user lưu favorite/history trong MVP STAFF ban đầu; quyết định này đã được spec 16 thay thế.
- Không làm SSO Google/Microsoft.
- Không làm MFA.
- Không làm email reset password.
- Không làm invite email tự động nếu chưa có email provider.
- Không expose organization slug trên public URL.
- Không đổi canonical public routes hiện có.
- Không thêm `/p/:publicId` hoặc `/s/:publicId`.
- Không làm publish approval workflow trong cùng MVP account.
- Không làm hard delete thật cho org-owned Product/Showroom/Asset.
- Không làm avatar upload/profile page nâng cao.
- Không làm multi-organization membership cho một client user.

## Quyết Định Đã Chốt

| Chủ đề | Quyết định |
| --- | --- |
| Client/admin signup | Client/admin không tự tạo tài khoản. `SYSTEM_ADMIN` tạo thủ công. |
| Public user signup | Không làm phase đầu. Tách khỏi client/admin account. |
| Organization | Có `Organization`; user client chỉ thuộc một organization trong MVP. |
| System user | `SYSTEM_ADMIN` không cần thuộc organization. |
| Existing data migration | Dữ liệu hiện có được backfill là system-owned/shared để không biến mất khỏi Admin/Public. |
| Shared resources | Tài nguyên shared do system quản lý; client được dùng nhưng không được sửa/xóa. |
| Duplicate Product ownership | Org actor có quyền ghi duplicate own/shared Product thì bản copy thuộc org actor; system actor giữ owner của source, shared source tiếp tục shared. Mọi copied reference được tái kiểm theo owner đích. |
| Disabled organization sessions | Member chỉ có org role bị revoke session. User có system role giữ session nhưng organization membership disabled không còn cấp permission; enable không phục hồi session đã revoke. |
| Public URL | Không đổi public URL trong MVP; organization không xuất hiện trên public URL. |
| Publish approval | Phase sau. MVP chỉ giữ direct publish theo permission. |
| Delete behavior | MVP chỉ archive/soft delete cho org resources. Hard delete để phase sau. |
| Client audit log | Phase đầu có org-scoped audit cơ bản; advanced permissions để sau. |
| Email service | Chưa có; phase đầu không phụ thuộc email invite/reset. |
| Auth transport | httpOnly cookie session, tham số hoá bằng env (`SESSION_COOKIE_SAMESITE`/`SECURE`/`DOMAIN`). Demo cross-site: `None`+`Secure`+CSRF. VPS same-site sau này: `Lax`. Một code path, không rewrite khi đổi hosting. |
| Session store | Server-side `Session`, token opaque ngẫu nhiên, chỉ lưu hash; revoke/logout được. |
| CSRF | Bắt buộc trong MVP vì demo hiện tại cross-site; có thể nới trên VPS same-site sau. |
| Lockout | Per-user (`User.lockedUntil`) + throttle per-IP riêng; backoff thay vì chỉ hard-lock để giảm DoS khóa-chủ-đích. |
| Membership schema | `@@unique([userId, organizationId])`; single-org enforce ở application logic, không dùng `userId` unique cứng. |
| Temp password | Bắt đổi lần đầu qua status `PENDING_PASSWORD_CHANGE`. |
| MFA/SSO | Không làm phase đầu; có thể thêm sau. |
| Billing/subscription | Không nằm trong phạm vi. |

## Resolved Decisions Before Coding (2026-07-08)

Các câu hỏi chặn trước đây đã được chốt. Grounded vào code hiện tại
(`backend/src/middleware/auth.js`, `server.js` CORS, `prisma/schema.prisma`
`AuditEvent`) và lộ trình hosting (demo Vercel + Render miễn phí bây giờ → VPS
riêng sau).

1. **Dữ liệu cũ = system/shared?** Có. Backfill `organizationId=null`,
   `visibility=SYSTEM`. Không tạo tenant giả.
2. **Default org hay null?** `organizationId=null`. Không tạo default
   organization — nó đẻ ra tenant ma và làm phức tạp scoping.
3. **SYSTEM_EDITOR sửa org content?** Không. Chỉ shared/system content. MVP để
   schema-only, chưa mở UI.
4. **Cookie transport trên hosting hiện tại?** Demo Vercel + Render là
   **cross-site** (khác registrable domain, đều trên Public Suffix List). Dùng
   httpOnly cookie với SameSite/Secure/Domain **tham số hoá bằng env**: demo
   chạy `SameSite=None; Secure`, VPS same-site sau này chạy `SameSite=Lax`. Một
   code path duy nhất, đổi hosting không phải viết lại auth.
5. **CSRF trong MVP?** Có, bắt buộc — vì demo hiện tại cross-site và dùng
   cookie. Trên VPS same-site có thể nới sau (không phá contract).
6. **Temp password bắt đổi?** Có. `PENDING_PASSWORD_CHANGE` chặn mọi hành động
   tới khi user đổi mật khẩu lần đầu.
7. **Audit retention/export?** Ngoài MVP. Giữ append-only, xét lại sau.
8. **Smoke login bằng user nào?** Seed một `SYSTEM_ADMIN` chuyên cho smoke;
   credential lưu dạng env var vận hành (không commit).

Chi tiết kỹ thuật ở §Auth And Session Design, §Data Model, và
§Permission Catalog.

## Role Model

Tách quyền theo 2 scope:

- System scope: quyền toàn hệ thống.
- Organization scope: quyền trong một organization.

### System Roles

| Role | Mô tả |
| --- | --- |
| `SYSTEM_ADMIN` | Quản lý toàn bộ system, organizations, users, shared resources, audit, deploy/smoke bootstrap. |
| `SYSTEM_EDITOR` | Optional trong MVP; nếu làm thì chỉ quản lý shared/system content, không quản lý user/system settings. |

Khuyến nghị MVP: implement schema enum/role cho `SYSTEM_EDITOR` nhưng chưa mở
UI nếu chưa có use case vận hành rõ.

### Organization Roles

| Role | Mô tả |
| --- | --- |
| `ORG_ADMIN` | Admin của client org; quản lý users trong org, tạo/sửa/archive content trong org. |
| `ORG_EDITOR` | Nhân viên client; tạo/sửa content, archive/submit publish nếu phase sau có approval. |
| `ORG_VIEWER` | Optional trong MVP; có thể có trong schema nhưng UI chỉ dùng khi có yêu cầu rõ. |

## MVP Permission Matrix

| Action | SYSTEM_ADMIN | SYSTEM_EDITOR | ORG_ADMIN | ORG_EDITOR | ORG_VIEWER |
| --- | ---: | ---: | ---: | ---: | ---: |
| Xem mọi organization | Có | Có | Không | Không | Không |
| Tạo/sửa/disable organization | Có | Không | Không | Không | Không |
| Tạo user system | Có | Không | Không | Không | Không |
| Quản lý user trong org | Có | Không | Có, trong org | Không | Không |
| Xem shared assets | Có | Có | Có | Có | Có |
| Sửa/archive shared assets | Có | Có | Không | Không | Không |
| Tạo/sửa org products/showrooms/assets | Có | Không mặc định | Có, trong org | Có, trong org | Không |
| Archive org resources | Có | Không mặc định | Có, trong org | Có, trong org | Không |
| Hard delete org resources | Không trong MVP | Không | Không | Không | Không |
| Publish direct | Có | Có với shared/system content | Có, trong org | Có, trong org | Không |
| Xem system audit | Có | Optional | Không | Không | Không |
| Xem org audit | Có | Optional | Có, trong org | Optional | Không |

Hard delete, approval submit/approve/reject, override approval là phase sau.

## Permission Catalog

`/me` trả `permissions: string[]` và middleware dùng
`requirePermission(permission)`, nên cần một danh mục chuỗi permission cố định
(không để mỗi dev tự bịa). MVP dùng tập tối thiểu sau; role → permissions được
derive server-side, client chỉ đọc kết quả.

| Permission | Ý nghĩa |
| --- | --- |
| `system.organizations.manage` | Tạo/sửa/disable/enable organization |
| `system.users.manage` | Tạo/sửa/disable user ở mọi org + gán system role |
| `system.shared.manage` | Sửa/archive shared/system asset/content |
| `system.audit.read` | Xem system-wide audit |
| `org.users.manage` | Quản lý user trong org của mình |
| `org.content.write` | Tạo/sửa/archive product/showroom/asset của org |
| `org.content.publish` | Publish trực tiếp content của org |
| `org.audit.read` | Xem audit trong org của mình |

Derive (MVP):

- `SYSTEM_ADMIN` → tất cả `system.*` + mọi quyền org (cross-org).
- `SYSTEM_EDITOR` → `system.shared.manage` + `system.audit.read` (optional);
  KHÔNG có `org.content.write` mặc định.
- `ORG_ADMIN` → `org.users.manage`, `org.content.write`, `org.content.publish`,
  `org.audit.read` (trong org).
- `ORG_EDITOR` → `org.content.write`, `org.content.publish` (trong org).
- `ORG_VIEWER` → chỉ read.

Chuỗi permission là contract API; thêm mới thì thêm vào bảng này trong cùng
change, không rải rác trong code.

## Public URL Strategy

MVP không đổi public URL.

Các route hiện tại vẫn giữ:

```txt
/products/:id
/products/:id/view
/showroom/:id
/showrooms/:id
/showrooms/:id/enter
```

Backend/showroom có thể tiếp tục hỗ trợ `slugOrId` nơi code đã có. Tuy nhiên
account MVP không được yêu cầu migration public URL, redirect SEO, public id,
hoặc route mới.

Ràng buộc:

- `organizationId` không xuất hiện trên public URL.
- `Product.slug` và `Showroom.slug` vẫn unique global nếu đang dùng.
- Nếu sau này cần tránh tranh chấp slug theo org, tạo spec riêng cho public URL
  migration, redirect và share URL compatibility.

## Project Structure

Account system chạm vào cả ba deployable unit. Các file/thư mục trọng tâm:

```txt
backend/
  prisma/
    schema.prisma            # Thêm User/Organization/OrganizationMembership/
                             #   SystemRoleAssignment/Session/LoginAttempt;
                             #   thêm ownership vào Product/Showroom/Asset;
                             #   mở rộng AuditEvent (§Data Model).
    migrations/              # Migration additive Phase 1 (§Migration Plan).
    seed.js                  # Seed SYSTEM_ADMIN đầu tiên từ env hiện tại.
  src/
    middleware/
      auth.js                # requireAdminApiKeyForAllMethods (JWT Bearer) →
                             #   thay bằng requireAuth + actor resolution.
      audit.js               # Đổi write-path actor: req.adminActor → req.actor.
    routes/
      adminAuthRoutes.js     # login/logout/logout-all/me (§API Contract → Auth).
      adminUserRoutes.js     # MỚI: quản lý user (§API Contract → Users).
      adminOrganizationRoutes.js  # MỚI: quản lý org (§API Contract → Orgs).
      adminProductRoutes.js  # Scope theo req.actor.
      adminShowroomRoutes.js # Scope theo req.actor.
      adminAssetRoutes.js    # Scope theo req.actor.
      adminUploadRoutes.js   # Scope theo req.actor.
      adminEnvironmentRoutes.js       # Guard SYSTEM-only (§Resource Ownership).
      adminShowroomTemplateRoutes.js  # Guard SYSTEM-only (đang cho mọi admin sửa).
      adminAuditRoutes.js    # Filter org/user (§Frontend UX → Audit Log).
    server.js                # CORS credentials:true + cookie-parser + CSRF.
    lib/, validation/        # Zod password policy, permission catalog helper.
frontend/
  src/
    admin/
      adminAuth.js           # Bỏ token trong localStorage → cookie-based.
      adminApi.js            # fetch dùng credentials:"include".
      AdminApp.jsx           # Boot gọi /me; login screen; permission-aware nav.
      AuditPage.jsx          # Filter org/user.
      # MỚI: trang /admin/users, /admin/organizations.
workers/
  asset-proxy/               # KHÔNG đổi trong MVP (regression smoke phải pass).
```

Quy tắc phạm vi: chỉ các file trên nằm trong MVP. Không đổi public route/viewer,
không đổi worker. Route/module mới đặt cùng convention với file admin hiện có.

## Code Style

Bám theo convention đang có trong repo, không đặt ra style mới:

- **Backend**: Node.js ESM (`import`/`export`, không CommonJS). Express 4 router
  một-file-một-domain trong `backend/src/routes/`. Prisma 7 client. Validation
  bằng Zod trong `backend/src/validation/`; password policy (tối thiểu 12 ký tự)
  là helper dùng chung, không lặp inline mỗi route.
- **Frontend**: React 19 function components + hooks, Zustand cho state. Auth
  state ở tầng Admin shell/API — **không** nhét vào Three.js/R3F scene store
  (§Frontend UX). Không thêm dependency chỉ để lưu token.
- **Naming**: enum role/permission dùng chuỗi cố định UPPER_SNAKE cho role
  (`SYSTEM_ADMIN`, `ORG_EDITOR`) và dotted-lowercase cho permission
  (`org.content.write`) đúng như §Permission Catalog; không tự chế chuỗi mới
  ngoài bảng catalog.
- **Error shape**: mọi endpoint trả `{ message, details, requestId }` như backend
  hiện tại (§API Contract). Không đổi format lỗi.
- **Secrets/logging**: không log password/token/cookie/authorization/secret/
  presigned URL/R2 credential; audit metadata phải redact (§AuditEvent). Không
  commit secret — dùng placeholder `<REDACTED>` / env var.
- **Lint/format**: chạy `npm run lint` (frontend) trước khi coi phần frontend là
  xong; không disable rule để né lỗi trừ khi có lý do ghi rõ.

## Commands

Lệnh dùng để build / test / verify trong quá trình triển khai spec này (chạy từ
project root nếu không nói khác):

```powershell
# Release gate đầy đủ (chạy trước khi coi một phase là done)
npm run release:verify

# Backend
cd backend
npm ci
npm run prisma:generate         # sau khi đổi schema.prisma
npm test

# Frontend
cd frontend
npm ci
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci

# Worker (chỉ để regression, không đổi code)
cd workers/asset-proxy
npm ci
npm test
```

Migration/seed (Phase 1) chạy trong `backend/` theo script Prisma của repo; xem
§Migration Plan cho thứ tự và điều kiện "done" của từng phase.

## Data Model

### User

```txt
User
- id
- email unique
- username unique nullable
- displayName
- avatarUrl nullable
- passwordHash
- status: ACTIVE | LOCKED | DISABLED | PENDING_PASSWORD_CHANGE
- emailVerifiedAt nullable
- lastLoginAt nullable
- failedLoginCount
- lockedUntil nullable
- createdAt
- updatedAt
```

Notes:

- Login chính bằng email; username optional.
- Password tối thiểu 12 ký tự.
- Password validation chi tiết nên nằm ở Zod/schema helper dùng chung.
- Avatar phase đầu dùng initials; upload avatar để sau.
- `PENDING_PASSWORD_CHANGE` chỉ dùng nếu product chốt temporary password phải
  đổi ở lần login đầu.

### Organization

```txt
Organization
- id
- name
- slug unique internal/admin only
- status: ACTIVE | DISABLED
- publishPolicy: DIRECT | REQUIRE_APPROVAL
- createdByUserId nullable
- createdAt
- updatedAt
```

Notes:

- `slug` dùng nội bộ/admin, không đưa vào public route.
- User client không tự tạo org phase đầu; `SYSTEM_ADMIN` tạo.
- `publishPolicy` có thể thêm ở MVP nhưng UI/approval workflow để phase sau.

### OrganizationMembership

```txt
OrganizationMembership
- id
- userId
- organizationId
- role: ORG_ADMIN | ORG_EDITOR | ORG_VIEWER
- status: ACTIVE | DISABLED
- createdAt
- updatedAt

Unique:
- (userId, organizationId)

Indexes:
- organizationId, role
- organizationId, status
- userId
```

MVP chốt user client chỉ thuộc một org. Ràng buộc đó được **enforce ở
application logic** (từ chối tạo membership thứ hai cho cùng user), KHÔNG bằng
`userId` unique cứng. Dùng composite `@@unique([userId, organizationId])` để
khi multi-org được duyệt sau này thì mở rộng được với **zero migration** thay
vì phá contract schema.

### SystemRoleAssignment

```txt
SystemRoleAssignment
- id
- userId
- role: SYSTEM_ADMIN | SYSTEM_EDITOR
- createdAt
- updatedAt

Unique:
- userId, role

Indexes:
- role
```

### Session

```txt
Session
- id
- userId
- tokenHash unique
- expiresAt
- revokedAt nullable
- ipAddress nullable
- userAgent nullable
- lastUsedAt
- createdAt

Indexes:
- userId, revokedAt, expiresAt
- expiresAt
```

Auth token không lưu plaintext trong DB. Lưu hash để revoke/logout.

### LoginAttempt

```txt
LoginAttempt
- id
- userId nullable
- emailOrUsername
- organizationId nullable
- ipAddress nullable
- userAgent nullable
- success
- failureReason nullable
- createdAt

Indexes:
- emailOrUsername, createdAt
- ipAddress, createdAt
- userId, createdAt
```

Dùng cho lockout, rate-limit analysis và audit.

### Resource Ownership

Thêm ownership/scope vào tài nguyên chính trong MVP:

```txt
Product
- organizationId nullable
- createdByUserId nullable
- deletedAt nullable
- deletedByUserId nullable

Showroom
- organizationId nullable
- createdByUserId nullable
- deletedAt nullable
- deletedByUserId nullable

Asset
- organizationId nullable
- createdByUserId nullable
- visibility: SYSTEM | ORGANIZATION
- deletedAt nullable
- deletedByUserId nullable
```

Semantics:

- `visibility=SYSTEM`, `organizationId=null`: shared/system resource.
- `visibility=ORGANIZATION`, `organizationId=<org>`: org-owned resource.
- Client can use system shared assets but cannot mutate/delete them.
- Org actor có quyền ghi duplicate own/shared Product thì Product mới luôn thuộc
  organization của actor. System actor giữ ownership của source; shared source
  tiếp tục shared. Đổi organization đích cần API riêng có validation và audit.
- Mọi Asset/Product reference được copy hoặc gắn vào resource phải được tái kiểm
  theo organization đích. Same-org/shared được dùng; cross-org/deleted làm
  operation thất bại toàn bộ, không tự bỏ reference khỏi snapshot. Riêng
  duplicate Product là copy của draft, không phải publish: model Asset đã resolve
  phải là `MODEL`; gallery Asset đã resolve phải là `IMAGE`; thumbnail và
  hotspot-media Asset đã resolve chỉ kiểm tenant scope. Gallery/hotspot-media
  chỉ có key nhưng chưa có Asset row được giữ. Duplicate không bắt `READY`;
  publish vẫn là readiness boundary và thực hiện full validation.
- Cross-org root read/reference trả `404`; write trên root đã xác định nhưng
  không đủ quyền trả `403`; kind/status dùng validation error hoặc `409`.
- Existing Product/Showroom/Asset rows must be backfilled as shared/system-owned
  unless a separate default-org migration is approved.
- MVP delete behavior is archive/soft delete only. Hard delete requires phase
  sau with dependency checks against placements/drafts/published configs.

Phase sau hoặc separate spec cần quyết định ownership cho:

- Environment.
- ShowroomTemplate/RoomTemplate.
- Product preset.
- AssetPreviewJob output assets.

MVP guard cho các tài nguyên chưa có ownership: coi là **SYSTEM-only**. Org
actor KHÔNG được mutate Environment, ShowroomTemplate/RoomTemplate, hay Product
preset — chỉ đọc/dùng. Điều này đặc biệt quan trọng với
`backend/src/routes/adminShowroomTemplateRoutes.js` (hiện cho bất kỳ admin nào
sửa template): trong MVP route đó phải yêu cầu system permission, tránh org A
sửa template mà org B phụ thuộc.

### AuditEvent

Audit event should include:

```txt
AuditEvent
- id
- action
- targetType
- targetId nullable
- organizationId nullable
- actorUserId nullable
- actorEmail nullable
- actorSystemRoles json/string[]
- actorOrganizationRole nullable
- success
- requestId
- ipAddress nullable
- userAgent nullable
- metadata redacted
- createdAt

Indexes:
- createdAt, id
- organizationId, createdAt
- actorUserId, createdAt
- action
- targetType, targetId
- success
```

Important: `requestId` should not be globally unique if multiple audit events
can be written for one request. If uniqueness is kept, middleware must guarantee
only one event per request.

Sensitive fields must be redacted:

- password
- token
- cookie
- authorization
- secret
- presigned upload URLs
- R2 credentials

Migration safety (KHÔNG thuần additive):

- Bảng `AuditEvent` hiện có cột `actor String` NOT NULL đang được ghi bởi
  `backend/src/middleware/audit.js`. Đổi sang `actorUserId`/`actorEmail` + thêm
  `organizationId`/`ipAddress`/`userAgent` không phải additive: cột mới phải
  **nullable** (hoặc kèm backfill), giữ `actor` cũ nullable cho tới khi
  write-path đã chuyển hẳn, rồi mới cân nhắc bỏ ở phase cleanup.
- Phải sửa write-path trong `audit.js` (đang set `actor: req.adminActor`) sang
  lấy từ `req.actor`.
- `requestId @unique` hiện an toàn vì middleware ghi đúng 1 event/request
  (`res.once("finish")`). Chỉ bỏ unique nếu MVP bắt đầu ghi nhiều
  event/request; nếu giữ, phải đảm bảo bất biến 1-event/request.

### PublishReview

`PublishReview` is phase sau, not MVP.

If implemented later:

```txt
PublishReview
- id
- targetType: PRODUCT | SHOWROOM
- targetId
- organizationId
- requestedByUserId
- reviewedByUserId nullable
- status: PENDING | APPROVED | REJECTED | CANCELLED
- draftVersion nullable
- draftUpdatedAt nullable
- requestNote nullable
- reviewNote nullable
- createdAt
- reviewedAt nullable
- updatedAt
```

Constraints:

- Only one active `PENDING` review per target.
- Review must reference draft version/hash or `draftUpdatedAt`.
- If draft changes while review is pending, invalidate/cancel review before
  approval.
- Approval must run publish validation and publish transaction atomically.

## Auth And Session Design

MVP dùng httpOnly cookie + server-side session, với thuộc tính cookie **tham
số hoá bằng env** để cùng một code chạy được cả demo cross-site lẫn VPS
same-site về sau.

Hosting context (đã xác nhận): demo hiện tại là frontend Vercel
(`*.vercel.app`) + backend Render (`*.onrender.com`) — **cross-site** (khác
registrable domain, đều trên Public Suffix List, nên `SameSite=Lax` sẽ KHÔNG
gửi cookie qua request cross-site). Về sau chuyển sang VPS riêng, có thể đặt
frontend/backend same-site (ví dụ `app.` + `api.` cùng một domain) và nới
cấu hình.

Cookie (env-driven):

- `HttpOnly` luôn bật.
- `Secure` bật ngoài local dev.
- `SameSite` lấy từ `SESSION_COOKIE_SAMESITE`:
  - Demo cross-site: `None` (bắt buộc kèm `Secure`).
  - VPS same-site: `Lax`.
- `Domain` lấy từ `SESSION_COOKIE_DOMAIN` (bỏ trống ở demo cross-site).
- Session duration default 24h; remember-me 7 ngày chỉ khi bật rõ ràng.
- `Session.lastUsedAt` cập nhật mỗi request; chốt sliding-vs-fixed expiry
  trước khi code (đề xuất: fixed 24h cho MVP, đơn giản).
- Cần một job/định kỳ dọn session hết hạn (`expiresAt < now` hoặc `revokedAt`
  đã set).

CSRF:

- **Bắt buộc trong MVP** vì demo hiện tại là cookie cross-site. Thêm CSRF token
  cho mọi method unsafe (`POST`, `PATCH`, `PUT`, `DELETE`).
- Không dựa vào CORS làm CSRF protection.
- Trên VPS same-site (`SameSite=Lax`) sau này có thể nới, nhưng giữ CSRF là mặc
  định an toàn.

CORS/fetch (hiện trạng cần đổi):

- CORS hiện tại (`backend/src/server.js`) chưa có `credentials: true` và
  `exposedHeaders` chỉ có `x-request-id`; backend chưa có `cookie-parser`.
  Phase 2 phải: bật `credentials: true` cho origin trong allowlist, thêm cookie
  parsing, và expose header CSRF nếu cần.
- Frontend admin API phải dùng `credentials: "include"`.
- Frontend phải bỏ lưu auth token trong `localStorage`
  (`frontend/src/admin/adminAuth.js`).

Considered and rejected — bearer-session (token opaque qua `Authorization`,
hash trong DB): né được CSRF/SameSite hoàn toàn và chạy như nhau ở mọi hosting,
nhưng token phải nằm ở JS-accessible storage nên yếu hơn trước XSS. Vì
end-state là VPS same-site (nơi httpOnly cookie là lựa chọn an toàn nhất), chọn
cookie env-driven làm primary. Giữ ghi chú này để quyết định truy vết được; nếu
timeline demo quá gấp cho CSRF, bearer-session là fallback đã được cân nhắc,
không phải hướng mới.

Login:

1. User nhập email/username + password.
2. Backend kiểm tra rate limit/lockout.
3. Verify password hash.
4. Tạo `Session`.
5. Set session cookie.
6. Ghi `LoginAttempt` và audit event.
7. Return sanitized `me` payload or success body without token.

Logout:

- Revoke current session.
- Clear cookie.

Logout all devices:

- Backend endpoint có thể có trong MVP.
- UI có thể để phase sau nếu chưa cần.

Lockout:

- Ngưỡng: 5 lần sai trong 15 phút → lock 15 phút.
- **Cơ chế chính là per-user** (`User.failedLoginCount` + `User.lockedUntil`),
  đặt cạnh một throttle **per-IP** riêng (từ `LoginAttempt`) để chặn spray
  nhiều account từ một IP. Hai cơ chế độc lập, đừng để chồng lấn mơ hồ.
- Rủi ro DoS khóa-chủ-đích (kẻ tấn công cố tình khóa email admin đã biết): MVP
  chấp nhận nhưng giảm thiểu bằng backoff lũy tiến thay vì hard-lock cứng, và
  bằng throttle per-IP để lockout chỉ thật sự kích hoạt bởi lưu lượng tập
  trung. Không dùng lockout per-user làm hàng rào duy nhất.
- Ghi `LoginAttempt` + audit cho mọi lần.
- Error message không tiết lộ user có tồn tại hay không.

Session expiry:

- Frontend redirect login.
- Product/showroom editor phải giữ local draft/recovery state nếu có thể, không
  reset scene hoặc xoá autosave state khi gặp 401/403.

Organization disable:

- `resolveSessionActor` không derive role/permission từ membership có
  `organization.status=DISABLED`.
- Disable organization revoke active session của member chỉ có org role.
- User có system role giữ session và system permissions, nhưng mất toàn bộ
  org-derived permissions từ organization bị disable.
- Enable organization không tự khôi phục session đã revoke.
- Audit ghi số session bị revoke, không ghi token hoặc session secret.

## API Contract

Error format giữ nhất quán với backend hiện tại:

```json
{
  "message": "Human-readable sanitized error",
  "details": [],
  "requestId": "req_..."
}
```

### Auth

```txt
POST /api/admin/auth/login
POST /api/admin/auth/logout
POST /api/admin/auth/logout-all
GET  /api/admin/auth/me
```

`POST /login` request:

```json
{
  "emailOrUsername": "admin@example.com",
  "password": "************",
  "rememberMe": false
}
```

`POST /login` response:

```json
{
  "user": {
    "id": "usr_...",
    "email": "admin@example.com",
    "username": "admin",
    "displayName": "Admin",
    "avatarUrl": null,
    "status": "ACTIVE"
  },
  "systemRoles": ["SYSTEM_ADMIN"],
  "organization": null,
  "organizationRole": null,
  "permissions": ["system.users.manage", "system.organizations.manage"]
}
```

Status codes:

- `200` login success.
- `400` invalid body.
- `401` invalid credentials/session.
- `403` authenticated but not allowed.
- `423` account locked.
- `429` rate limited.

### Organizations

```txt
GET    /api/admin/organizations?limit=&offset=&status=&q=&sort=&order=
POST   /api/admin/organizations
GET    /api/admin/organizations/:id
PATCH  /api/admin/organizations/:id
POST   /api/admin/organizations/:id/disable
POST   /api/admin/organizations/:id/enable
```

`sort` is an allowlist (`name`/`slug`/`status`/`createdAt`, default `createdAt`);
`order` is `asc`/`desc` (default `desc`). Unknown values silently fall back to
the default rather than erroring — same convention as `adminAssetRoutes.js`.

Only `SYSTEM_ADMIN` can create/update/disable/enable organizations.

MVP avoids `DELETE /organizations/:id`; hard delete org is phase sau.

### Users

```txt
GET   /api/admin/users?limit=&offset=&organizationId=&role=&status=&q=&sort=&order=
POST  /api/admin/users
GET   /api/admin/users/:id
PATCH /api/admin/users/:id
POST  /api/admin/users/:id/disable
POST  /api/admin/users/:id/enable
POST  /api/admin/users/:id/logout-all
```

`sort` is an allowlist (`email`/`displayName`/`status`/`createdAt`, default
`createdAt`); `order` is `asc`/`desc` (default `desc`). `organizationRole` and
organization name are intentionally not sortable here — they live on the
related membership/organization row, not a plain column on `User`.

Scope:

- `SYSTEM_ADMIN`: all users.
- `ORG_ADMIN`: users in own organization only.

`POST /users` request:

```json
{
  "email": "editor@client.com",
  "displayName": "Client Editor",
  "temporaryPassword": "************",
  "organizationId": "org_...",
  "organizationRole": "ORG_EDITOR",
  "systemRoles": []
}
```

Validation:

- Email normalized and unique.
- Password policy enforced server-side.
- `ORG_ADMIN` cannot assign system roles.
- `ORG_ADMIN` cannot create users outside own organization.
- Disabled organization cannot receive new active users.

### Existing Admin Resource APIs

All existing `/api/admin/products/*`, `/api/admin/showrooms/*`,
`/api/admin/assets/*`, `/api/admin/uploads/*`, `/api/admin/environments/*`,
and `/api/admin/audit-events` must use `req.actor`.

Rules:

- System actors can see shared/system resources and org resources according to
  permission.
- Org actors can see own org resources plus shared/system resources that are
  explicitly usable.
- Org actors cannot mutate shared/system resources.
- Org actors cannot access another org's private Product/Showroom/Asset.
- Public APIs must continue to return only published public data and must not
  leak org internals.

### Publish Review API

Deferred to phase sau. Do not add these endpoints in MVP:

```txt
POST /api/admin/products/:id/submit-publish
POST /api/admin/products/:id/reviews/:reviewId/approve
POST /api/admin/products/:id/reviews/:reviewId/reject
POST /api/admin/products/:id/reviews/:reviewId/cancel
POST /api/admin/showrooms/:id/submit-publish
POST /api/admin/showrooms/:id/reviews/:reviewId/approve
POST /api/admin/showrooms/:id/reviews/:reviewId/reject
POST /api/admin/showrooms/:id/reviews/:reviewId/cancel
```

Existing publish endpoints remain direct-publish in MVP, protected by
permission and resource scope:

```txt
POST /api/admin/products/:id/publish
PATCH/POST /api/admin/showrooms/:id/publish
```

## Backend Middleware

New middleware/helpers:

```txt
requireAuth
requireSystemRole(role)
requireOrgRole(role)
requirePermission(permission)
resolveResourceScope(resourceType, id)
requireResourceAccess(resourceType, id, action)
```

`req.actor`:

```js
{
  userId,
  email,
  systemRoles,
  organizationId,
  organizationRole,
  permissions,
  sessionId
}
```

Migration rule:

- The middleware actually mounted on every admin router today is
  `requireAdminApiKeyForAllMethods` (`backend/src/middleware/auth.js`), which
  does JWT Bearer verification — replace THAT in runtime admin paths with
  session-based `requireAuth` + actor resolution. (The `requireAdminApiKey`
  variant that only gates POST/PATCH/DELETE is currently unused by any router.)
- Test-only auth helper may remain only under `NODE_ENV=test`.
- Do not extend `x-admin-api-key` into staging/production.

## Frontend UX

### Admin Shell

- On app boot, call `GET /api/admin/auth/me`.
- If unauthenticated, show login screen.
- Topbar shows user display name/avatar initials.
- User menu:
  - Profile summary.
  - Logout.
  - Logout all devices only if implemented.
- Sidebar items permission-aware.
- Unauthorized routes show a permission message, not a generic failure.
- Hidden UI actions are not security; backend remains source of truth.

### Login Screen

- Use email/username label that matches API.
- Show loading, invalid credentials, locked account, rate limited, and generic
  server error states.
- Do not persist auth token in localStorage/sessionStorage.

### User Management

Routes:

```txt
/admin/users
/admin/organizations
```

For `SYSTEM_ADMIN`:

- Manage organizations.
- Create system/org users.
- Assign system roles.
- Assign organization role.
- Disable/enable users.
- Revoke sessions/logout all devices.

For `ORG_ADMIN`:

- Manage users only within own org.
- Assign `ORG_ADMIN`, `ORG_EDITOR`, `ORG_VIEWER` only within own org.
- Disable org users.
- Cannot create system users or move users to another org.

### Product/Showroom Editor

- 401: redirect login, preserve local draft/recovery state.
- 403: show permission message and disable mutation controls.
- Publish buttons must reflect direct-publish permission.
- Do not add approval queue UI in MVP.
- Do not couple auth/session state into Three.js scene stores.

### Audit Log

System admin:

- Full audit.
- Filter by organization, user, action, target.

Org admin/editor:

- Org-scoped audit only.
- Login events for users in org can be included if product approves.
- Advanced per-role audit visibility is phase sau.

## Migration Plan

### Phase 0 - Spec/Contract Lock

Output:

- This spec accepted.
- Open decisions answered (xong 2026-07-08 — xem §Resolved Decisions Before
  Coding).
- Route-action permission matrix reviewed (xem §Permission Catalog).
- Cookie/CORS/CSRF decision documented (xem §Auth And Session Design).

Done when dev can implement without guessing auth, scoping, or migration
semantics.

### Phase 1 - Additive Schema And Seed

1. Add user/org/session/login-attempt/audit ownership schema.
2. Add ownership fields to Product/Showroom/Asset.
3. Generate migration.
4. Backfill existing Product/Showroom/Asset as shared/system-owned.
5. Add seed script:
   - Read current `ADMIN_USERNAME`.
   - Use current `ADMIN_PASSWORD_HASH`.
   - Create first `User`.
   - Assign `SYSTEM_ADMIN`.
6. Keep old env auth temporarily only as migration fallback if explicitly needed.

Done when local migration + seed preserves current Admin/Public behavior.

### Phase 2 - Auth Runtime

1. Implement login/logout/me with session cookie (env-driven cookie attrs).
2. Add session lookup middleware + session pruning.
3. Add login attempts and lockout (per-user + per-IP throttle).
4. Configure CORS `credentials: true`, cookie parsing, and CSRF (**required**
   for the current cross-site demo, not optional).
5. Replace frontend token storage with cookie-based auth.
6. Update tests/smoke client.

Non-atomic deploy: frontend (Vercel) và backend (Render) deploy độc lập, nên
phải giữ **cả hai auth path (Bearer cũ + session mới) cùng hoạt động qua ít
nhất một chu kỳ deploy**. Đây là bắt buộc cho hosting tách rời hiện tại, không
phải "nếu được duyệt". Bỏ Bearer cũ chỉ ở Phase 6 sau khi cả hai service đã ổn.

Done when Admin can login/logout, refresh page, and call existing admin APIs
without Bearer token/localStorage token.

### Phase 3 - Authorization And Scoping

1. Add `req.actor`.
2. Scope admin list/detail queries by actor permission.
3. Protect write/archive/publish/upload actions by permission.
4. Add shared asset read/use behavior.
5. Keep public APIs unchanged.

Done when cross-org access tests pass and public routes still pass.

### Phase 4 - Minimal User/Organization UI

1. Add `/admin/users`.
2. Add `/admin/organizations`.
3. Add create/edit/disable/enable flows.
4. Add permission-aware nav/actions.
5. Add 401/403 UI states.

Done when `SYSTEM_ADMIN` can create an org admin and that org admin only sees
own org data.

### Phase 5 - Audit Attribution

1. Extend AuditEvent write path.
2. Include actor user/org/IP/User-Agent.
3. Add org/user filters.
4. Preserve sensitive metadata redaction.

Done when audit entries identify the real user and do not leak auth/storage
secrets.

### Phase 6 - Cleanup

1. Remove legacy env-only admin login from runtime after staging verification.
2. Keep test-only helper only under `NODE_ENV=test`.
3. Update docs and deployment env docs.
4. Update staging read/write smoke scripts.

Done when staging smoke passes without old JWT/localStorage flow.

### Phase 7 - Deferred Publish Approval

Separate phase/spec after account MVP is stable:

1. Add `PublishReview`.
2. Add submit/approve/reject/cancel endpoints.
3. Add draft version/hash invalidation.
4. Add approval queue UI.
5. Update product/showroom publish UX.

Do not start this phase until account/session/org scoping has passed staging.

## Rollout And Rollback

Rollout:

1. Deploy additive migration first.
2. Seed first `SYSTEM_ADMIN`.
3. Deploy backend với **dual-compatible auth (Bearer cũ + session mới cùng
   chạy)** — bắt buộc vì frontend/backend deploy không atomic trên hosting tách
   rời, không phải tuỳ chọn.
4. Deploy frontend cookie auth.
5. Verify login, `/me`, admin list reads, one safe write on staging.
6. Remove legacy runtime auth only after staging passes.

Rollback:

- Prefer application rollback before database restore.
- Additive user/session/org tables can remain if runtime rolls back.
- Do not drop ownership columns immediately after rollback.
- If auth breaks, approved temporary fallback may allow env admin login only for
  recovery; do not expose `x-admin-api-key` outside test.
- Database restore requires explicit operator approval and fresh backup.

## Testing Plan

Backend:

- Login success/failure/lockout.
- Cookie flags in local vs production-like env.
- CSRF behavior if cookie is cross-origin.
- Session revoke/logout/logout all.
- `GET /me` for system admin and org users.
- Disabled user cannot login.
- Disabled org user cannot access admin resources.
- User cannot access other org resources.
- Org actor can use but cannot mutate shared/system assets.
- Publish direct respects permission and scope.
- Audit writes include user/org/IP/User-Agent.
- Audit metadata redacts sensitive fields.

API integration:

- Product/showroom/asset list scoped by actor.
- Detail endpoint 404/403 behavior for other-org resource.
- Upload reservation/complete scoped correctly.
- Public products/showrooms remain unchanged and do not leak org data.
- Existing preview token behavior remains unchanged.

Frontend:

- Login redirect when unauthenticated.
- Refresh keeps authenticated session.
- Session expiry redirects login without losing editor recovery state.
- Topbar user info renders.
- Permission-gated nav/actions.
- Unauthorized route shows permission message.
- User management CRUD smoke.
- Organization management smoke.
- Existing product/showroom editor smoke still passes.

Regression:

- Public catalog/product/showroom smoke.
- Asset upload/preview generation smoke.
- Product publish validation.
- Showroom publish validation.
- Worker public asset reads unchanged.

Local/staging:

- Local migration + seed.
- Staging cookie/CORS auth from Vercel to Render.
- Staging read smoke.
- Staging write smoke on non-production target.
- Verify no `localStorage` admin token is required.

Suggested commands: xem §Commands cho danh sách build/test/verify đầy đủ. Gate
tổng: `npm run release:verify` từ project root.

## Acceptance Criteria

MVP is complete only when:

- A seeded `SYSTEM_ADMIN` can login through the new session flow.
- Auth token is not stored in frontend localStorage/sessionStorage.
- `GET /api/admin/auth/me` returns user, roles, organization and permissions.
- `SYSTEM_ADMIN` can create organization and org users.
- `ORG_ADMIN` can manage only users/resources in own org.
- Cross-org Product/Showroom/Asset access is blocked server-side.
- Public routes still work with existing URLs.
- Existing product/showroom publish smoke still works for authorized actors.
- Audit events show real actor user and request id.
- Staging smoke scripts use the new login flow.
- Rollback instructions are documented and tested at least locally.

## Risks And Mitigations

| Risk | Severity | Why it matters | Mitigation |
| --- | --- | --- | --- |
| Scope creep account + approval + hard delete | High | Large blast radius across auth, data, UI, publish | MVP excludes approval and hard delete |
| Cookie auth without CSRF decision | High | Admin mutations may be vulnerable or broken cross-origin | Đã chốt: cookie env-driven, CSRF bắt buộc cho demo cross-site (§Auth And Session Design) |
| Ownership backfill wrong | High | Existing resources disappear or leak to wrong org | Backfill existing rows as system/shared unless approved otherwise |
| Hard delete breaks 3D references | High | Asset/Product deletion can break placements/drafts/public scenes | MVP soft delete/archive only |
| Public URL changes bundled with auth | Medium | Breaks share URLs and public smoke tests | No public route migration in MVP |
| `SYSTEM_EDITOR` semantics unclear | Medium | Dev may grant too much cross-org write access | Default no org-owned writes for `SYSTEM_EDITOR` |
| Audit `requestId` unique conflict | Medium | Multiple events/request can fail audit writes | Remove uniqueness or guarantee one event/request |
| Frontend auth state coupled to scene stores | Medium | Session errors can reset editor scene/draft | Keep auth in Admin shell/API layer |

## Deferred Phase Backlog

- Publish approval workflow.
- Hard delete with dependency graph and cleanup policy.
- Public user account flow.
- Email provider for invite/reset.
- MFA.
- SSO Google/Microsoft.
- Avatar/profile management.
- Advanced org audit permissions.
- Audit retention/export.
- Public URL/public id migration.
- Multi-org membership.
- Asset storage purge policy for deleted org assets.
