# Account System Spec

Last revised: 2026-07-06.

## Review Verdict

Verdict: `NEEDS REVISION` before implementation.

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

MVP không làm public user account, SSO, MFA, email invite/reset, billing,
public URL migration, publish approval queue, hard delete thật cho org resource,
hoặc advanced audit permissions.

## Non-Goals Phase Đầu

- Không làm public user lưu favorite/history.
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
| Public URL | Không đổi public URL trong MVP; organization không xuất hiện trên public URL. |
| Publish approval | Phase sau. MVP chỉ giữ direct publish theo permission. |
| Delete behavior | MVP chỉ archive/soft delete cho org resources. Hard delete để phase sau. |
| Client audit log | Phase đầu có org-scoped audit cơ bản; advanced permissions để sau. |
| Email service | Chưa có; phase đầu không phụ thuộc email invite/reset. |
| MFA/SSO | Không làm phase đầu; có thể thêm sau. |
| Billing/subscription | Không nằm trong phạm vi. |

## Open Decisions Before Coding

Các câu hỏi sau phải được chốt trước khi implement:

1. Dữ liệu cũ sau migration có phải tất cả là system-owned/shared không?
2. Có cần một default organization cho dữ liệu cũ không, hay để
   `organizationId=null`?
3. `SYSTEM_EDITOR` có được sửa org-owned content hay chỉ được sửa shared/system
   content?
4. Cookie auth trên Vercel frontend + Render backend dùng domain/SameSite nào?
5. Có cần CSRF token ngay trong MVP nếu dùng cookie cross-origin không?
6. User tạo bằng temporary password có bắt đổi mật khẩu lần đầu không?
7. Audit retention/export có yêu cầu sản phẩm hoặc vận hành nào không?
8. Staging/production smoke scripts sẽ đăng nhập bằng user nào sau migration?

Nếu các câu hỏi này chưa chốt, không bắt đầu code migration/runtime auth.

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
- userId unique

Indexes:
- organizationId, role
- organizationId, status
```

Vì MVP chốt user client không thuộc nhiều org, `userId` là unique trong
membership. Nếu sau này cần multi-org user, đây là migration phá contract và
phải có spec riêng.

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
- Existing Product/Showroom/Asset rows must be backfilled as shared/system-owned
  unless a separate default-org migration is approved.
- MVP delete behavior is archive/soft delete only. Hard delete requires phase
  sau with dependency checks against placements/drafts/published configs.

Phase sau hoặc separate spec cần quyết định ownership cho:

- Environment.
- ShowroomTemplate/RoomTemplate.
- Product preset.
- AssetPreviewJob output assets.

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

MVP dùng httpOnly cookie + server-side session.

Cookie:

- `HttpOnly`.
- `Secure` outside local dev.
- `SameSite=Lax` if frontend/backend same-site.
- If frontend/backend are cross-site in staging/production, product/ops must
  explicitly approve `SameSite=None; Secure` plus CSRF protection.
- Session duration default 24h; remember-me 7 days only if explicitly enabled.

CSRF:

- If Admin API uses cookie auth cross-origin, add CSRF token for unsafe methods
  (`POST`, `PATCH`, `PUT`, `DELETE`) or keep frontend/backend same-site.
- Do not rely on CORS alone as CSRF protection.

CORS/fetch:

- Backend must enable `credentials: true` only for allowlisted origins.
- Frontend admin API must use `credentials: "include"`.
- Frontend must stop storing auth token in `localStorage`.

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

- 5 lần sai trong 15 phút.
- Lock 15 phút.
- Ghi audit/login attempt.
- Error message không được tiết lộ email/user có tồn tại hay không.

Session expiry:

- Frontend redirect login.
- Product/showroom editor phải giữ local draft/recovery state nếu có thể, không
  reset scene hoặc xoá autosave state khi gặp 401/403.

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
GET    /api/admin/organizations?limit=&offset=&status=&q=
POST   /api/admin/organizations
GET    /api/admin/organizations/:id
PATCH  /api/admin/organizations/:id
POST   /api/admin/organizations/:id/disable
POST   /api/admin/organizations/:id/enable
```

Only `SYSTEM_ADMIN` can create/update/disable/enable organizations.

MVP avoids `DELETE /organizations/:id`; hard delete org is phase sau.

### Users

```txt
GET   /api/admin/users?limit=&offset=&organizationId=&role=&status=&q=
POST  /api/admin/users
GET   /api/admin/users/:id
PATCH /api/admin/users/:id
POST  /api/admin/users/:id/disable
POST  /api/admin/users/:id/enable
POST  /api/admin/users/:id/logout-all
```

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

- Existing `requireAdminApiKey` naming should be replaced in runtime admin
  paths.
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
- Open decisions answered.
- Route-action permission matrix reviewed.
- Cookie/CORS/CSRF decision documented.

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

1. Implement login/logout/me with session cookie.
2. Add session lookup middleware.
3. Add login attempts and lockout.
4. Configure CORS credentials and CSRF if required.
5. Replace frontend token storage with cookie-based auth.
6. Update tests/smoke client.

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
3. Deploy backend with dual-compatible auth only if fallback is approved.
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

Suggested commands:

```powershell
cd backend
npm test

cd ../frontend
npm run test:unit
npm run lint
npm run build
npm run check:bundle
npm run test:e2e:ci

cd ../workers/asset-proxy
npm test

cd ..
npm run release:verify
```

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
| Cookie auth without CSRF decision | High | Admin mutations may be vulnerable or broken cross-origin | Chốt SameSite/CORS/CSRF before code |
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
