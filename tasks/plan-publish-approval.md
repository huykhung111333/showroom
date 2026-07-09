# Implementation Plan — Phase 7 Publish Approval

Nguồn: [docs/10_PUBLISH_APPROVAL_SPEC.md](../docs/10_PUBLISH_APPROVAL_SPEC.md).
Kế hoạch này diễn giải spec thành task thực thi — không đổi quyết định kiến
trúc trong spec. Tạo 2026-07-09, sau khi Checkpoint F (account-system MVP)
xanh trên staging và spec đã có đủ Decisions.

## Nguyên tắc

- **Cắt dọc theo resource**: Product xong trọn vẹn (schema→permission→API→
  test) trước, Showroom tái dùng đúng bảng/endpoint đó.
- **Additive-first**: `PublishReview` là bảng mới hoàn toàn; không đổi cột
  hiện có ngoài việc thêm gate permission mới.
- **Org policy là công tắc**: `organization.publishPolicy = DIRECT` (mặc định)
  ⇒ không route nào trong plan này áp dụng, hành vi y hệt hôm nay. Chỉ org có
  `REQUIRE_APPROVAL` mới đi qua workflow.
- **Checkpoint là cổng người duyệt**: không sang phase khi checkpoint chưa
  xanh.

## Phát hiện khi khảo sát code (quan trọng cho task breakdown)

- `Organization.publishPolicy` (`DIRECT|REQUIRE_APPROVAL`) đã có sẵn từ Phase 1
  (`schema.prisma:476`), đã expose qua Organizations API, nhưng chưa được dùng
  ở đâu cả. Phase 7 là nơi đầu tiên đọc field này.
- `org.content.publish` (`ORG_CONTENT_PUBLISH`) **đã tồn tại** trong
  `permissions.js`, hiện gán **vô điều kiện** cho cả `ORG_ADMIN` và
  `ORG_EDITOR`. Sau Phase 7, `ORG_EDITOR` chỉ giữ quyền này khi
  `publishPolicy=DIRECT`.
- `derivePermissions(systemRoles, orgRole)` là hàm thuần, không nhận
  `publishPolicy`. Hai call site (`authService.js:136` buildMePayload,
  `sessionService.js:58` resolveSessionActor) đều **đã** `include:
  { organization: true }` trong Prisma include — tức `publishPolicy` đã có sẵn
  ở object, không cần thêm query.
- `canAccessResource(actor, resource, action)` trong `authz.js` mới có 2
  action ("read"/"write" gộp với "delete"); "write" hiện kiểm
  `ORG_CONTENT_WRITE`. Cần thêm nhánh action `"publish"` kiểm
  `ORG_CONTENT_PUBLISH` riêng, vì sau Phase 7 hai quyền này tách nhau với
  `ORG_EDITOR`.
- Audit không gọi `recordAuditEvent` trực tiếp trong route — toàn bộ đi qua
  pattern-matching tập trung ở `describeAuditedMutation()`
  (`src/middleware/audit.js`). Mọi audit action mới của Phase 7 phải thêm vào
  đúng chỗ này, không gọi rời rạc trong handler.
- **Gap có sẵn phát hiện được (ngoài phạm vi Phase 7 nhưng chạm đúng dòng cần
  sửa)**: `POST /api/admin/products/:id/publish`
  (`adminProductEditorRoutes.js:249-255`) publish trực tiếp qua
  `publishProductDraft(id)` **không hề gọi** `requireProductExists(id, actor,
  "write")` trước — khác với route Showroom song song
  (`adminShowroomRoutes.js:167-174`) có gọi `requireShowroom(...)`. Vì T2.3
  sửa đúng route này để thêm gate quyền publish, tiện thể vá luôn gap scoping
  này (thêm acceptance criterion riêng, không mở rộng phạm vi ra route khác).

## Kiến trúc quyết định cho plan này

1. `derivePermissions(systemRoles, orgRole, publishPolicy = "DIRECT")` — thêm
   tham số thứ 3, mặc định `"DIRECT"` để tương thích ngược 2-arg call hiện có
   trong test. `ORG_EDITOR` chỉ nhận `ORG_CONTENT_PUBLISH` khi
   `publishPolicy === "DIRECT"`; luôn nhận `ORG_CONTENT_SUBMIT_PUBLISH`.
   `ORG_ADMIN` luôn nhận cả `ORG_CONTENT_PUBLISH` và
   `ORG_CONTENT_REVIEW_PUBLISH`, không phụ thuộc policy.
2. `canAccessResource(actor, resource, "publish")` — nhánh mới, giống cấu trúc
   "write" nhưng kiểm `ORG_CONTENT_PUBLISH` thay vì `ORG_CONTENT_WRITE`.
3. 4 permission mới: `ORG_CONTENT_SUBMIT_PUBLISH`
   (`org.content.submit_publish`), `ORG_CONTENT_REVIEW_PUBLISH`
   (`org.content.review_publish`), `SYSTEM_PUBLISH_REVIEW`
   (`system.publish.review`), `SYSTEM_PUBLISH_OVERRIDE`
   (`system.publish.override`). Tái dùng `ORG_CONTENT_PUBLISH` có sẵn.
4. 1 bảng `PublishReview` dùng chung Product/Showroom qua `targetType`; 1 file
   service `publishReviewService.js` chứa logic không phụ thuộc resource type
   (draftHash, stale-check, ràng buộc "tối đa 1 SUBMITTED đang hoạt động").
5. Product implement trước và verify xong; Showroom ở Phase 4 chỉ thêm route
   mỏng gọi lại service chung — không viết lại logic.

## Files chạm vào (đã verify trên code)

- `backend/prisma/schema.prisma` — thêm model `PublishReview` + 2 enum
  (`PublishReviewStatus`, `PublishReviewTargetType`).
- `backend/src/lib/permissions.js` — thêm 4 permission, đổi
  `derivePermissions` nhận `publishPolicy`.
- `backend/src/lib/authz.js` — thêm nhánh `"publish"` trong
  `canAccessResource`.
- `backend/src/lib/authService.js`, `backend/src/lib/sessionService.js` — pass
  `membership.organization.publishPolicy` vào `derivePermissions`.
- `backend/src/lib/publishReviewService.js` — MỚI. Logic chung
  create/list/get/draftHash/stale/approve-atomic.
- `backend/src/routes/adminProductEditorRoutes.js` — thêm route reviews +
  sửa gate route `/publish` hiện có.
- `backend/src/routes/adminPublishReviewRoutes.js` — MỚI, queue endpoint
  `GET /api/admin/publish-reviews`. Mount ở `server.js`.
- `backend/src/middleware/audit.js` — thêm pattern cho 7 action
  `publish_review.*`.
- `backend/src/routes/adminShowroomRoutes.js` — Phase 4: thêm route reviews.
- `frontend/src/admin/adminApi.js`, `ProductVisualEditorPage.jsx`,
  `useProductEditorStore.js` — nút submit/publish theo điều kiện, hiển thị
  trạng thái review.
- `frontend/src/admin/` — trang mới `/admin/publish-reviews`.
- `frontend/src/i18n/locales/{en,vi}/admin.json` — khoá mới.

---

## Phase 1 — Schema & Permission Foundation

**Mục tiêu**: có bảng `PublishReview` + permission mới mà KHÔNG đổi hành vi
publish hiện tại của bất kỳ org nào (mọi org mặc định `publishPolicy=DIRECT`).

### T1.1 — Schema PublishReview (additive)
- Thêm enum `PublishReviewTargetType { PRODUCT SHOWROOM }`, enum
  `PublishReviewStatus { SUBMITTED REJECTED CANCELED STALE PUBLISHED }`
  (không có `APPROVED` — approve atomic với publish, theo Decision #5).
- Model `PublishReview`: `id`, `targetType`, `targetId`, `organizationId`
  (bắt buộc, không nullable — theo Decision #4), `submittedByUserId`,
  `reviewedByUserId?`, `status`, `draftHash`, `draftVersion?`,
  `checklistSnapshot Json`, `submitComment?`, `reviewComment?`, `createdAt`,
  `updatedAt`, `reviewedAt?`, `publishedAt?`.
- Index: `(targetType, targetId, status)`, `(organizationId, status,
  createdAt)`, `(submittedByUserId, createdAt)`.
- **AC**: `prisma validate` pass; migration chỉ CREATE TABLE/TYPE, không đụng
  bảng khác; không có ràng buộc unique nào chặn nhiều review lịch sử (chỉ
  logic tầng service chặn nhiều SUBMITTED đang hoạt động, không phải DB
  constraint — vì cần giữ lịch sử append-only).
- **Verify**: `cd backend && npm run prisma:generate` + review migration SQL.

### T1.2 — Permission catalog + publishPolicy-aware derivePermissions
- `permissions.js`: thêm `ORG_CONTENT_SUBMIT_PUBLISH`,
  `ORG_CONTENT_REVIEW_PUBLISH`, `SYSTEM_PUBLISH_REVIEW`,
  `SYSTEM_PUBLISH_OVERRIDE`. `SYSTEM_ADMIN` nhận cả 4 permission mới (đã có
  `ALL_ORG_PERMISSIONS` cross-org). `SYSTEM_EDITOR` nhận thêm
  `SYSTEM_PUBLISH_REVIEW` + `SYSTEM_PUBLISH_OVERRIDE`.
- Đổi signature: `derivePermissions(systemRoles = [], orgRole = null,
  publishPolicy = "DIRECT")`. `ORG_ADMIN`: luôn `ORG_CONTENT_PUBLISH` +
  `ORG_CONTENT_REVIEW_PUBLISH` (cộng permission cũ). `ORG_EDITOR`: luôn
  `ORG_CONTENT_SUBMIT_PUBLISH`; chỉ thêm `ORG_CONTENT_PUBLISH` khi
  `publishPolicy === "DIRECT"`.
- `authService.js:136`, `sessionService.js:58`: truyền
  `membership?.organization?.publishPolicy` vào `derivePermissions` (dữ liệu
  đã có sẵn trong include, không cần query thêm).
- `authz.js`: thêm nhánh `action === "publish"` trong `canAccessResource` —
  cấu trúc giống "write" nhưng kiểm `ORG_CONTENT_PUBLISH`.
- **AC**: test cũ (`ORG_EDITOR` có `org.content.publish` khi không truyền
  `publishPolicy`, tức mặc định DIRECT) vẫn xanh không sửa — chỉ thêm test
  mới cho case `REQUIRE_APPROVAL`. Actor derive đúng permission theo policy
  của org actor đó (không phải policy toàn cục).
- **Verify**: `cd backend && npm test` (đặc biệt `authPrimitives.test.js`,
  `authz.test.js`).

> **CHECKPOINT A** — `prisma validate` pass; toàn bộ test cũ xanh không sửa
> assertion; test mới cho `derivePermissions`/`canAccessResource` case
> REQUIRE_APPROVAL xanh. Cần người duyệt trước Phase 2.

---

## Phase 2 — Product Review Workflow (Backend)

**Mục tiêu**: `ORG_EDITOR` trong org `REQUIRE_APPROVAL` phải submit-for-review;
`ORG_ADMIN`/`SYSTEM_ADMIN` không đổi hành vi; org `DIRECT` không đổi gì.

### T2.1 — `publishReviewService.js`: create/list/draftHash/stale
- Hàm resource-agnostic: `computeDraftHash(configSnapshot)` (hash ổn định,
  vd sha256 của JSON.stringify đã sort key); `createReview({targetType,
  targetId, organizationId, submittedByUserId, draftHash, checklistSnapshot,
  submitComment})` — chặn tạo mới nếu đã có 1 review `SUBMITTED` active cho
  đúng target (đọc trước, ném `ApiError(409)` nếu có, tránh race đơn giản
  bằng transaction+check).
- `markStaleIfDraftChanged(targetType, targetId, newDraftHash)` — helper gọi
  khi draft bị sửa sau khi đã submit (đánh dấu review đang SUBMITTED thành
  STALE nếu hash lệch).
- **AC**: unit test create/list/draftHash/stale cho input giả lập, không cần
  route thật.
- **Verify**: `cd backend && npm test -- publishReviewService` (hoặc file
  test tương ứng theo `runBackendTests.js`).

### T2.2 — Product submit-for-review `POST /:id/reviews`
- `adminProductEditorRoutes.js`: route mới, gate
  `requirePermission(ORG_CONTENT_SUBMIT_PUBLISH)` + `requireProductExists(id,
  actor, "read")` (org.content.submit_publish tự giới hạn trong org của
  actor). Chỉ hợp lệ khi `product.organizationId != null` VÀ
  `organization.publishPolicy === "REQUIRE_APPROVAL"`; ngược lại 400 ("org
  không dùng workflow duyệt" / content system-shared).
- Snapshot draft hiện tại (`ProductDraft.configSnapshot`) thành
  `checklistSnapshot` + `draftHash` qua `validateProductDraftForPublish` (tái
  dùng, không viết lại validate).
- **AC**: `ORG_EDITOR` org `REQUIRE_APPROVAL` submit thành công → review
  `SUBMITTED`; gọi lại khi đã có review active → 409; `ORG_ADMIN` gọi endpoint
  này → 403 (không có `submit_publish`, theo spec Roles — ORG_ADMIN chỉ dùng
  publish trực tiếp).
- **Verify**: integration test `backend/test/publishReviewProduct.integration.test.js`
  (mới).

### T2.3 — Product approve (atomic publish) + vá gap scoping route publish
- `POST /:id/reviews/:reviewId/approve`: gate
  `requirePermission(ORG_CONTENT_REVIEW_PUBLISH)`, validate `draftHash` vẫn
  khớp draft hiện tại (nếu lệch → 409 "stale", đổi status → `STALE`); nếu khớp
  → transaction: gọi `publishProductDraft(id)` (tái dùng nguyên hàm hiện có,
  không viết lại publish logic) + set review `status=PUBLISHED`,
  `reviewedByUserId`, `reviewedAt`, `publishedAt`.
- **Route `/publish` hiện có** (`adminProductEditorRoutes.js:249-255`): thêm
  `await requireProductExists(req.params.id, req.actor, "publish")` trước khi
  gọi `publishProductDraft` — (a) vá gap thiếu authz check có sẵn từ trước,
  (b) tự động chặn `ORG_EDITOR` trong org `REQUIRE_APPROVAL` khỏi publish
  trực tiếp (403, vì actor đó không còn `ORG_CONTENT_PUBLISH`) mà không cần
  logic if/else thêm trong route.
- **AC**: approve với draftHash khớp → publish thành công, review
  `PUBLISHED`; draftHash lệch (draft bị sửa sau submit) → 409 + review chuyển
  `STALE`; `ORG_EDITOR` gọi `/publish` trực tiếp trong org REQUIRE_APPROVAL →
  403 (trước đây route này không check gì); org `DIRECT` không bị ảnh hưởng
  (test regression cho case này).
- **Verify**: integration test, bao gồm 1 case regression xác nhận route
  `/publish` cũ vẫn hoạt động bình thường cho `ORG_ADMIN`/org `DIRECT`.

### T2.4 — Reject / Cancel
- `POST /:id/reviews/:reviewId/reject` (gate `review_publish`, optional
  `reviewComment`, status→`REJECTED`).
- `POST /:id/reviews/:reviewId/cancel` (submitter chính họ, hoặc actor có
  `review_publish`/system — theo Workflow bước 7 trong spec).
- **AC**: reject/cancel đúng permission theo actor; audit ghi đúng actor.
- **Verify**: integration test.

### T2.5 — Queue endpoint
- MỚI `backend/src/routes/adminPublishReviewRoutes.js`:
  `GET /api/admin/publish-reviews?status=&targetType=&organizationId=&limit=&cursor=`.
  Scope: org actor chỉ thấy org mình; system actor thấy tất cả (yêu cầu
  `system.publish.review` hoặc là `SYSTEM_ADMIN`).
  Mount ở `server.js`.
- **AC**: org actor không thấy review org khác (404/lọc khỏi list); filter
  hoạt động đúng.
- **Verify**: integration test.

### T2.6 — Override-publish
- `POST /:id/reviews/:reviewId/override-publish`: gate
  `requirePermission(SYSTEM_PUBLISH_OVERRIDE)`, cho phép force-approve+publish
  review đang `STALE`/`REJECTED`/`SUBMITTED` bị kẹt.
- **AC**: chỉ actor có `system.publish.override` gọi được; publish thành công
  bất kể trạng thái review trước đó (trừ đã `PUBLISHED`/`CANCELED`).
- **Verify**: integration test.

### T2.7 — Audit wiring
- `middleware/audit.js` `describeAuditedMutation()`: thêm 7 pattern cho
  `publish_review.{submit,approve,reject,cancel,stale,publish,
  override_publish}`, theo đúng style regex-match hiện có (không gọi
  `recordAuditEvent` rời rạc trong route).
- **AC**: mỗi action ghi đúng `targetType/targetId`, actor thật, requestId;
  redaction sẵn có (password/token/cookie/...) không bị phá.
- **Verify**: `backend/test/audit.integration.test.js` mở rộng + test mới cho
  publish_review actions.

> **CHECKPOINT B** — Full Product review lifecycle
> (submit→approve/reject/cancel→audit) integration test xanh; cross-org
> scoping test xanh; test "org DIRECT / system-shared content không tạo
> PublishReview, hành vi y hệt trước Phase 7" xanh; regression `/publish` cũ
> cho `ORG_ADMIN` vẫn qua. `cd backend && npm test` toàn bộ xanh. Cần người
> duyệt trước Phase 3.

---

## Phase 3 — Product Frontend

**Mục tiêu**: `ORG_EDITOR` trong org `REQUIRE_APPROVAL` thấy nút "Gửi duyệt"
thay vì "Publish"; có trang queue duyệt.

### T3.1 — `adminApi.js` client functions
- `submitProductReview`, `listProductReviews`, `approveProductReview`,
  `rejectProductReview`, `cancelProductReview`, `listPublishReviews`
  (queue), theo pattern `fetchJson` hiện có (credentials + CSRF tự động qua
  `authHeaders.js`).
- **AC**: unit test cho các hàm mới (nếu adminApi có test tương ứng; nếu
  không, verify qua integration/e2e ở T3.4).
- **Verify**: `cd frontend && npm run test:unit`.

### T3.2 — Nút submit/publish điều kiện + trạng thái review
- `ProductVisualEditorPage.jsx` / `useProductEditorStore.js`: đọc
  `me.permissions` để quyết định hiển thị nút "Gửi duyệt"
  (`org.content.submit_publish`, không có `org.content.publish`) hay
  "Publish" (có `org.content.publish`). Hiện trạng thái review hiện tại
  (submitted/stale/rejected), comment reviewer, nút resubmit khi stale.
- **AC**: `ORG_EDITOR` org REQUIRE_APPROVAL thấy nút Gửi duyệt; `ORG_ADMIN`/
  org DIRECT thấy nút Publish y như trước (không đổi UI cho trường hợp này).
- **Verify**: `cd frontend && npm run test:unit && npm run build`.

### T3.3 — Trang `/admin/publish-reviews`
- List + filter (status/targetType/org/submitter) + detail panel
  (checklist snapshot, draft metadata, comment, approve/reject/cancel).
- Nav permission-aware (`org.content.review_publish` hoặc
  `system.publish.review`), theo pattern `accountNav.js` có sẵn.
- **AC**: chỉ actor có quyền review thấy nav item; org actor chỉ thấy review
  org mình.
- **Verify**: `cd frontend && npm run test:unit && npm run lint && npm run build`.

### T3.4 — i18n + e2e smoke
- Thêm khoá `en`/`vi` cho toàn bộ UI mới.
- Playwright smoke: submit → approve (auto-publish) qua cookie+CSRF thật,
  theo pattern `productEditor.e2e.spec.js` có sẵn.
- **AC**: `check:i18n` xanh; e2e smoke pass.
- **Verify**: `cd frontend && npm run test:e2e:ci`.

> **CHECKPOINT C** — `npm run release:verify` xanh toàn bộ (backend + frontend
> unit/lint/build/e2e). Cần người duyệt trước Phase 4.

---

## Phase 4 — Showroom (tái dùng PublishReview)

**Mục tiêu**: Showroom dùng lại đúng bảng/service/queue của Product, chỉ thêm
route mỏng.

### T4.1 — Showroom backend endpoints
- `adminShowroomRoutes.js`: mirror `POST /:id/reviews`,
  `.../reviews/:reviewId/{approve,reject,cancel,override-publish}`, gọi lại
  `publishReviewService.js` với `targetType=SHOWROOM`. Vá tương tự nếu route
  `/publish` hiện có (đã có `requireShowroom` sẵn, khác Product — chỉ cần
  đổi action check từ `"write"` sang `"publish"`).
- Audit: thêm pattern showroom vào `describeAuditedMutation()` (tái dùng
  cùng action name `publish_review.*`, khác `targetType`).
- **AC**: cross-org scoping + DIRECT-bypass + audit test xanh, giống Product.
- **Verify**: integration test mirror T2.2–T2.7.

### T4.2 — Showroom frontend mirror
- Áp UI pattern giống Product (T3.2) vào Showroom editor; queue page
  `/admin/publish-reviews` đã dùng chung, chỉ cần filter `targetType` hoạt
  động đúng cho Showroom (đã có từ T3.3, verify lại).
- **Verify**: `cd frontend && npm run test:unit && npm run test:e2e:ci`.

> **CHECKPOINT D** — `npm run release:verify` xanh full. Staging read/write
> smoke lại (theo Success Criteria trong spec). Cần người duyệt.

---

## Gate

Task "done" khi code + test liên quan xanh. Phase "done" khi checkpoint xanh
qua verify tương ứng + người duyệt. Không nhảy phase khi checkpoint đỏ.
