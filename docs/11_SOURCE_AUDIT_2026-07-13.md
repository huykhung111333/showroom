# Đánh giá toàn diện source Showroom

## Thông tin tài liệu

- Ngày đánh giá: 2026-07-13
- Phạm vi: frontend React/Vite/React Three Fiber, backend Node.js/Express/Prisma/PostgreSQL, Cloudflare Worker phục vụ asset public từ R2, CI/CD, tài liệu và test liên quan
- Loại tài liệu: audit snapshot, không phải ADR và không tự động tạo quyết định kiến trúc mới
- Trạng thái source: worktree có nhiều thay đổi chưa commit và tiếp tục biến động trong quá trình đánh giá
- Thay đổi code trong quá trình audit: không có

Tài liệu này phản ánh source trong workspace tại thời điểm audit. Các phát hiện không mặc nhiên đồng nghĩa rằng cùng vấn đề đang tồn tại trên `main`, staging hoặc production. Trạng thái provider dashboard, R2, Render và Vercel chưa được xác minh trực tiếp.

## Cập nhật sau rà soát local lần 2

Ngày rà soát lại: 2026-07-13, sau khi code local có thêm thay đổi chưa commit. Phạm vi rà soát lại tập trung vào việc đối chiếu các phát hiện trong audit này với source hiện tại, không phải audit lại toàn bộ từ đầu.

Kết luận cập nhật:

| Nhóm phát hiện | Trạng thái sau rà soát lại | Bằng chứng chính |
|---|---|---|
| Cross-tenant Product duplicate | Vẫn còn mở | `adminProductEditorRoutes.js` route `/:id/duplicate` vẫn gọi `duplicateProduct(req.params.id, body.name)` mà không gọi `requireProductExists`/`assertResourceAccess`; `productDraftService.js` vẫn `findUnique` source không scope và product mới chưa set `organizationId`. |
| Referenced-resource authorization | Vẫn còn mở | Product create/publish vẫn tìm Asset bằng `findUnique` hoặc `findMany` theo ID/key và kiểm kind/status, chưa kiểm tenant scope; gallery/thumbnail validation cũng chưa scope theo actor. |
| Disabled organization session | Vẫn còn mở | `resolveSessionActor` chỉ filter membership `status: "ACTIVE"`, chưa loại membership có `organization.status === "DISABLED"`; route disable organization vẫn chỉ update organization status, chưa revoke session member. |
| Product autosave lost-update | Vẫn còn mở | `_doAutosave()` vẫn lấy `state` trước request rồi response thành công set `isDirty: false` vô điều kiện, nên edit mới trong lúc request đang bay có thể bị đánh dấu đã lưu. |
| Preview token lifecycle | Vẫn còn mở | Các đường tạo draft vẫn đặt `previewToken: randomUUID()` nhưng không set `previewTokenExpiresAt`; public route chỉ kiểm expiry nếu field không null. |
| Public product/showroom catalog | Đã thay đổi một phần | Public `/products` và `/showrooms` hiện dùng server-side search/sort/filter pagination và envelope `{ data, total, limit, offset }`; frontend có `MAX_CATALOG_PAGE = 50`, nên deep-link batch loading đã được chặn trần nhưng vẫn có thể tải nhiều batch khi mở trực tiếp `?page=N`. |
| Asset admin unbounded list/reference scan | Vẫn còn mở | `adminAssetRoutes.js` vẫn chỉ paginate khi caller truyền `limit/offset`; admin list mặc định fetch all và luôn gọi `buildExtraAssetReferenceMap()`, hàm này vẫn scan toàn bộ draft/published Product/Showroom JSON snapshot. |
| Status count tenant scope | Vẫn còn mở | `statusCounts()` chưa nhận `where`; Product/Showroom status-count endpoint vẫn gọi global groupBy. |
| Audit action registry drift | Vẫn còn mở | `AUDIT_ACTIONS` vẫn chưa chứa các action `publish_review.*`; filter audit vẫn validate theo registry này. |
| CI smoke auth | Đã sửa một phần | `scripts/smoke-read.js` đã dùng `ADMIN_USERNAME`/`ADMIN_PASSWORD`, nhưng `.github/workflows/ci.yml` và `smoke-write.yml` vẫn truyền `ADMIN_API_KEY`, nên workflow wiring còn lệch. |
| Product approval atomicity | Vẫn còn residual risk | Code hiện ghi rõ `publishProductDraft` mở transaction riêng rồi mới update `PublishReview`; đây có thể là quyết định chấp nhận gap nhỏ, nhưng không phải atomic DB transaction đúng nghĩa như audit/plan ban đầu yêu cầu. |
| Public viewer lazy loading | Vẫn còn mở | `PublicWebsite.jsx` vẫn static import `ProductViewerExperience` và `ShowroomV2Viewer`, nên public site module graph vẫn kéo viewer path sớm. |

Các thay đổi local mới đáng ghi nhận nhưng không đóng các P0 chính:

- Public catalog đã chuyển từ client-side filter sang server-side query có envelope và test riêng.
- `smoke-read.js` đã tiến gần hơn tới session auth thật.
- Preview thumbnail renderer được cải thiện ánh sáng/framing, không liên quan trực tiếp đến preview token lifecycle.
- Product Editor đã bỏ Tour tab khỏi `EDITOR_MODES`; legacy tour data vẫn cần migration/runtime policy riêng.
- CSS public/admin đã được dọn đáng kể, nhưng `.pe-*`/`.v2-*` selector và public viewer import graph vẫn cần tách có kiểm chứng.

## Mục tiêu và phương pháp

Mục tiêu của đợt đánh giá là xem xét toàn diện:

- Cấu trúc repo và ranh giới module.
- Kiến trúc tổng thể và trách nhiệm của từng deploy unit.
- Correctness và tính nhất quán của business flow.
- Security, authentication, authorization và tenant isolation.
- Hiệu năng frontend, backend, database và Three.js/R3F.
- Asset lifecycle, storage contract và Cloudflare Worker.
- Khả năng bảo trì, mở rộng và vận hành.
- Chất lượng test, CI/CD và tài liệu.

Các nguồn được ưu tiên theo thứ tự:

1. Code và schema hiện tại.
2. Test gần code.
3. Package scripts và workflow CI.
4. README, `CLAUDE.md`, tài liệu trong `docs/`, spec và task plan.
5. Build artifact và kết quả test thực tế.

Các checklist review được áp dụng gồm code quality, frontend, backend, React Three Fiber, deployment, security và performance. Không có thay đổi source nào được thực hiện trong quá trình đánh giá.

## Kết luận điều hành

Showroom hiện là một nền tảng MVP có định hướng production khá rõ, không phải prototype chắp vá. Những điểm mạnh nổi bật gồm:

- Ba deploy unit có trách nhiệm tương đối rõ.
- Asset key và storage provider được thiết kế đúng hướng.
- Backend có nền request ID, error sanitization, auth, audit và transaction tốt.
- Test suite rộng, đặc biệt ở backend và editor logic.
- Phần Three.js/R3F đã có nhiều tối ưu đúng hướng.
- Tài liệu dự án phong phú và phản ánh nhiều quyết định vận hành thực tế.

Tuy nhiên, hệ thống chưa nên được xem là multi-tenant production-ready. Các lý do quan trọng nhất là:

1. Có đường duplicate Product không kiểm tra quyền truy cập source, tạo nguy cơ copy dữ liệu cross-tenant.
2. Nhiều đường gán Asset/Product reference kiểm tra tồn tại và trạng thái nhưng chưa kiểm tra tenant scope.
3. Disable organization chưa làm session của thành viên mất hiệu lực.
4. Product autosave có race condition và có thể đánh dấu edit chưa lưu là đã lưu.
5. Preview token chưa thực thi TTL/rotation như contract tài liệu.
6. Asset admin và reference scan tăng chi phí theo toàn bộ dataset.
7. Public landing có nguy cơ tải dependency Three.js trước khi người dùng mở trải nghiệm 3D.
8. Một số file rất lớn và nhiều contract đang bị nhân bản giữa snapshot, relational field, backend serializer và frontend validator.

Đánh giá tổng thể: khoảng **6/10 cho trạng thái production-oriented MVP**.

| Trục | Đánh giá | Nhận xét |
|---|---:|---|
| Phân chia hệ thống | 7.5/10 | Frontend, backend và Worker có ranh giới rõ |
| Backend correctness | 6.5/10 | Nhiều transaction/test, nhưng còn gap ownership và atomicity |
| Security | 5/10 | Nền auth tốt, nhưng cross-tenant reference/duplicate là P0 |
| Frontend/R3F | 6/10 | Nhiều tối ưu đúng, còn bundle và GPU lifecycle |
| Hiệu năng tăng trưởng | 5/10 | Asset admin và JSON reference scan sẽ thành nút thắt |
| Bảo trì | 4.5/10 | Một số file 1.000–4.500 dòng, contract bị nhân bản |
| Test | 7.5/10 | 367 backend và 622 frontend unit đều qua |
| Vận hành/CI | 6/10 | Gate khá đầy đủ, nhưng smoke workflow đang lệch auth |
| Tài liệu | 6.5/10 | Tài liệu phong phú nhưng có dấu hiệu drift |

Điểm số trên chỉ để so sánh tương đối giữa các trục, không phải chứng nhận chất lượng hay security.

## Tổng quan cấu trúc và kiến trúc

### Các deploy unit chính

#### Frontend

- React 19 và Vite.
- React Router cho public/admin route.
- Zustand cho editor/viewer state.
- React Three Fiber, Drei và Three.js cho trải nghiệm 3D.
- i18next cho vi/en.
- Playwright cho E2E.

Frontend đang chứa hai nhóm trải nghiệm lớn:

- Public website, product viewer và showroom viewer.
- Admin vận hành asset, product, showroom, account, audit và publish review.

#### Backend

- Node.js và Express.
- Prisma 7 và PostgreSQL.
- Session cookie, CSRF double-submit và permission-based authorization.
- Storage provider abstraction cho local/R2.
- Draft/published snapshot cho Product và Showroom.
- Audit, publish review, upload lifecycle và preview job.

#### Cloudflare Worker

- Chỉ đọc public object từ R2.
- Validate safe relative key và prefix public.
- Hỗ trợ Range/cache behavior.
- Không nên trở thành đường mutation hoặc đường vượt qua backend authorization.

### Đánh giá ranh giới kiến trúc

Ranh giới frontend/backend/Worker là hợp lý. Worker phục vụ asset public giúp backend không phải proxy file lớn và cho phép CDN/R2 xử lý Range/cache. Backend vẫn là authority cho metadata, auth, publish và asset lifecycle.

Mô hình lưu relative asset key thay vì public URL là lựa chọn đúng vì:

- Không khóa database vào một hostname hoặc CDN cụ thể.
- Cho phép đổi public base URL theo environment.
- Giữ storage contract ổn định khi đổi provider.
- Giảm nguy cơ lưu presigned URL hoặc URL tạm vào database.

Điểm cần giữ vững là mọi asset key phải tiếp tục được validate như safe relative path và mọi public URL phải được resolve tại boundary.

## Những điểm đang làm tốt

### 1. Nền backend tốt hơn mức MVP thông thường

Các điểm tích cực đã quan sát:

- Request ID được truyền qua error/audit flow.
- Helmet và CORS được cấu hình rõ ràng.
- Error public được sanitize, không trả raw stack hoặc provider error.
- Logger có redaction cho dữ liệu nhạy cảm.
- Có rate limit cho auth và một số public mutation.
- Có graceful shutdown.
- Prisma schema có index, foreign key và constraint đáng kể.
- Ownership và permission có helper tập trung.
- Audit event lưu actor thật, request ID và organization.
- Publish review có partial unique constraint tránh nhiều active submission.
- Upload completion/cancel có kiểm tra lifecycle và tính idempotent.
- Nhiều publish/upload operation sử dụng transaction.

Helper authorization trong `backend/src/middleware/authz.js` có semantics tốt:

- Cross-tenant read trả 404 để tránh lộ resource tồn tại.
- Write không đủ quyền trả 403.
- Soft-deleted resource bị chặn.
- Shared/system resource và organization resource được phân biệt.

### 2. Asset pipeline có nhiều guard đúng

Các điểm tốt gồm:

- Asset key được normalize và validate.
- Upload kiểm tra kind, extension, size và object metadata.
- Completion/cancel có tính idempotent.
- Asset đang được reference không thể xóa tùy tiện.
- R2 provider không trả credential hoặc raw provider error.
- Duplicate detection được coi là advisory thay vì tự động merge nguy hiểm.
- Public Worker giữ vai trò read-only.

### 3. Test coverage rộng

Backend test hiện bao phủ:

- Session, login, lockout, logout, CSRF.
- Role, permission và resource scoping.
- Asset CRUD, upload, preview, delete và reference.
- R2/local storage provider.
- Product/Showroom ownership và public lifecycle.
- Publish review và audit.
- Environment, preset và shared resource guard.
- Showroom waypoint, placement, room shell, gallery và thumbnail.
- Health endpoint và hotspot analytics.

Frontend unit test bao phủ:

- Editor store và autosave của Showroom.
- Hotspot schema, action, media, layer và navigation.
- Guided tour.
- Room geometry, collision và waypoint graph.
- Scene performance helpers và instancing decision.
- Response validation.
- i18n key parity.
- Auth header và permission-driven navigation.
- Public catalog query và landing page.

Worker test bao phủ key validation, Range và cache-related behavior.

### 4. R3F có nhiều quyết định đúng

Code hiện có các điểm tích cực:

- Giới hạn DPR.
- Dùng `frameloop="demand"` ở editor phù hợp.
- Viewer bình thường không bật `preserveDrawingBuffer`.
- Có instancing cho placement lặp lại.
- Có scene warm-up.
- Có loading/error state.
- Một số vòng `useFrame` cập nhật DOM/ref thay vì đẩy React state liên tục.
- Có cleanup cho texture và geometry tự tạo ở nhiều khu vực.
- Có quản lý Object URL/local capture lifecycle và test liên quan.

Đây là nền đủ tốt để tối ưu tiếp thay vì viết lại renderer.

## Phát hiện ưu tiên

## P0 — Cross-tenant duplicate Product

### Bằng chứng

Route duplicate tại `backend/src/routes/adminProductEditorRoutes.js` gọi thẳng:

```js
const newProduct = await duplicateProduct(req.params.id, body.name);
```

Route không gọi `requireProductExists` hoặc `assertResourceAccess` cho source Product.

Service `duplicateProduct` tại `backend/src/lib/productDraftService.js`:

- Dùng `client.product.findUnique` chỉ theo ID.
- Include toàn bộ draft snapshot.
- Không nhận actor hoặc organization scope.
- Product mới không gán `organizationId`.
- Product mới không gán `createdByUserId`.
- Draft mới copy config snapshot và model reference của source.

### Tác động

- User tổ chức A biết ID Product tổ chức B có thể copy draft config riêng của B.
- Draft có thể chứa model, gallery, thumbnail, hotspot và cấu hình thương mại chưa public.
- Product mới có ownership `null`, có khả năng trở thành system/shared content ngoài ý muốn.
- Duplicate Product của chính tổ chức cũng có thể tạo một Product mà tổ chức đó không còn quyền quản lý.

Đây là lỗi authorization trực tiếp và nên được coi là P0.

### Hướng xử lý

1. Route phải kiểm tra quyền read source Product trước khi duplicate.
2. Service phải nhận actor hoặc ownership context rõ ràng.
3. Product mới phải thuộc organization hợp lệ hoặc ownership của actor theo business rule đã chốt.
4. Mọi Asset/Product reference trong snapshot phải được revalidate theo actor.
5. Thêm integration test cho:
   - Own-org duplicate.
   - Cross-org duplicate.
   - Shared Product duplicate.
   - Duplicate có reference đến Asset cross-tenant.
   - Ownership của Product mới.

## P0 — Có thể gắn Asset/Product của tenant khác bằng ID

### Bằng chứng

Nhiều đường gán reference chỉ kiểm tra tồn tại, kind và status:

- Product create đọc Asset bằng `prisma.asset.findUnique` trong `backend/src/routes/adminProductEditorRoutes.js`.
- Replace Product model asset đọc trực tiếp trong `backend/src/routes/adminProductRoutes.js`.
- Product publish validation đọc Asset trực tiếp trong `backend/src/lib/productDraftService.js`.
- Environment HDR replace đọc Asset trực tiếp trong `backend/src/routes/adminEnvironmentRoutes.js`.
- Showroom placement/gallery/thumbnail validation có pattern tương tự.

Các đường list Asset có scope theo organization, nhưng UI hoặc list endpoint không phải security boundary. Client có thể gửi ID trực tiếp.

### Tác động

- Org A có thể tham chiếu model/image riêng của org B nếu biết ID.
- Content của A có thể publish với tài nguyên của B.
- Showroom của A có thể nhúng Product hoặc Asset riêng của B.
- Khi B thay đổi/xóa tài nguyên, content của A có thể hỏng ngoài ý muốn.
- Metadata và nội dung private có thể bị lộ gián tiếp qua published content.

### Hướng xử lý

Tạo helper thống nhất với semantics tương tự:

```text
assertUsableResource(actor, resource):
  own organization -> cho phép
  system/shared -> cho phép đọc/sử dụng
  organization khác -> 404
  deleted -> 404
  sai kind hoặc không READY -> 409/validation error
```

Helper phải được gọi ở cả hai thời điểm:

- Khi gán reference/lưu draft để feedback sớm.
- Khi publish để chống resource bị đổi status/ownership sau autosave.

Test matrix nên bao phủ Product model, Product gallery/thumbnail, Showroom placement, Showroom gallery/thumbnail, linked Product, Environment HDR và preset/template reference.

## P0/P1 — Disable organization chưa vô hiệu hóa session

### Bằng chứng

`resolveSessionActor` trong `backend/src/lib/sessionService.js`:

- Query membership có `status: ACTIVE`.
- Include organization.
- Chỉ loại user có `user.status === DISABLED`.
- Không kiểm tra `membership.organization.status`.

Route disable organization trong `backend/src/routes/adminOrganizationRoutes.js` chỉ update:

```js
data: { status: "DISABLED" }
```

Không thấy revoke session của member trong cùng operation.

### Tác động

- Session đã tồn tại của thành viên organization disabled vẫn có thể tiếp tục được resolve thành actor.
- Permission organization tiếp tục được derive.
- Điều này mâu thuẫn với account spec: user của organization disabled không được dùng admin resource.

### Hướng xử lý

- Session resolver yêu cầu organization của membership đang `ACTIVE`.
- Disable organization nên transactionally update status và revoke session của các member.
- Thêm test cho session được tạo trước thời điểm disable.
- Chốt rõ semantics với user đồng thời có system role:
  - Giữ system permission nhưng loại organization membership; hoặc
  - Revoke toàn bộ session và buộc đăng nhập lại.
- Ghi quyết định vào account spec/architecture nếu semantics thay đổi.

## P1 — Product autosave có thể mất dữ liệu

### Bằng chứng

`_doAutosave` trong `frontend/src/stores/useProductEditorStore.js`:

1. Đọc toàn bộ state bằng `get()`.
2. Gửi `state.draftConfig` dạng full snapshot.
3. Khi response thành công, luôn chạy:

```js
set({ autosaveStatus: "saved", isDirty: false, lastSavedAt: new Date() });
```

Trong khi request đang chạy, user có thể tạo edit mới. Response của request cũ vẫn clear `isDirty` của state mới.

Nếu hai save chạy đồng thời và response/request xử lý ngược thứ tự, snapshot cũ còn có thể ghi đè snapshot mới ở backend.

Showroom editor đã có lost-update guard và test; Product editor chưa áp dụng cùng pattern.

### Tác động

- UI báo “saved” trong khi edit mới chưa được gửi.
- Người dùng rời trang và mất thay đổi.
- Hai tab hoặc hai editor có thể ghi đè lẫn nhau.
- Full-snapshot update làm blast radius lớn hơn field-level patch.

### Hướng xử lý

Frontend:

- Chụp snapshot/revision tại thời điểm dispatch.
- Chỉ clear `isDirty` nếu state hiện tại vẫn tương ứng snapshot đã gửi.
- Serialize save request hoặc AbortController cho request cũ.
- Không để response cũ chuyển `autosaveStatus` của request mới sang `saved/error`.

Backend:

- Thêm optimistic concurrency bằng revision/version hoặc `updatedAt`.
- Client gửi base revision.
- Backend trả 409 khi revision đã thay đổi.
- Response trả revision mới.

Test cần có:

- Edit mới trong lúc save đang pending.
- Hai save resolve ngược thứ tự.
- Hai client cùng sửa một draft.
- Retry sau lỗi mạng.

## P1 — Preview token gần như không hết hạn

### Bằng chứng

Schema có `previewTokenExpiresAt` và public route có kiểm tra khi field không null. Tuy nhiên các đường tạo draft thường chỉ đặt:

```js
previewToken: randomUUID()
```

Không đặt expiry tại Product create, Product duplicate và một số Showroom draft creation path.

`PREVIEW_TOKEN_TTL_DAYS=7` có trong env example và tài liệu nhưng không thấy được sử dụng trong runtime. Không tìm thấy flow rotate/revoke token đầy đủ.

Tài liệu kiến trúc nói preview response có `Referrer-Policy: no-referrer`, nhưng code runtime không thể hiện header này.

### Tác động

- Preview URL bị chia sẻ hoặc lộ qua history/log/referrer có thể hoạt động vô thời hạn.
- Draft chưa public có thể bị xem lại sau nhiều tháng.
- Product và Showroom có semantics hết hạn/HTTP status không đồng nhất.

### Hướng xử lý

Tạo `previewTokenService` duy nhất:

- Sinh token và expiry cùng lúc.
- Parse TTL env chặt, có min/max hợp lý.
- Rotate token và revoke token cũ.
- Thêm `Referrer-Policy: no-referrer` cho preview response/page.
- Chốt expired preview trả 404 hay 410 nhất quán.
- Backfill hoặc expire token cũ đang có `expiresAt = null`.
- Không log raw preview token trong audit/application log.

## P1 — Asset admin tăng chi phí theo toàn bộ dataset

### Bằng chứng

Admin Asset list chỉ paginate khi client truyền `limit` hoặc `offset`. Comment hiện tại ghi rõ admin page tải tất cả và filter client-side.

Mỗi request list còn chạy `buildExtraAssetReferenceMap()`. Hàm này đọc:

- Tất cả ShowroomDraft config snapshot.
- Tất cả ShowroomPublishedConfig snapshot.
- Tất cả ProductDraft config snapshot.
- Tất cả ProductPublishedConfig snapshot.
- Tất cả ProductPreset có thumbnail.

Sau đó Node.js parse JSON để tìm gallery và thumbnail reference.

Ngay cả khi chỉ cần reference của một Asset, code vẫn phải scan toàn bộ snapshot vì reference trong JSON không có index theo `assetId`.

### Độ phức tạp

Chi phí gần với:

```text
O(toàn bộ assets + toàn bộ content snapshots + toàn bộ reference trong JSON)
```

Mỗi request còn tạo object graph lớn trong memory và tăng DB transfer.

### Tác động

- Trang Asset chậm dần theo dữ liệu.
- Memory và GC pressure trên backend tăng.
- Request detail/list có thể ảnh hưởng nhau.
- Không dễ cache vì draft thay đổi thường xuyên.
- Horizontal scale chỉ nhân bản chi phí scan, không giải quyết gốc vấn đề.

### Hướng xử lý ngắn hạn

- Bắt buộc server-side pagination.
- Thêm server-side search/filter/sort.
- List endpoint trả projection nhẹ.
- Chỉ tải `referencedBy` đầy đủ khi mở detail.
- Không full-scan reference map cho mọi list request.

### Hướng xử lý dài hạn

Tạo bảng như `AssetUsage` hoặc `ContentAssetReference`:

```text
assetId
targetType
targetId
usageType
snapshotKind
organizationId
updatedAt
```

Reference được cập nhật trong transaction khi save/publish hoặc bằng worker/outbox. Cần reconciliation job định kỳ để phát hiện drift giữa snapshot và reference table.

## P1/P2 — Public landing có nguy cơ tải dependency 3D quá sớm

### Bằng chứng

`frontend/src/public/PublicWebsite.jsx` import tĩnh:

- `ProductViewerExperience`.
- `ShowroomV2Viewer`.

Build snapshot hiện tại:

| Chunk | Raw | Gzip |
|---|---:|---:|
| `three-vendor` | 1,341.46 KB | 401.57 KB |
| `react-vendor` | 189.64 KB | 59.65 KB |
| entry `index` | 229.88 KB | 71.46 KB |
| `PublicWebsite` | 96.47 KB | 28.21 KB |
| `ProductViewerExperience` | 51.62 KB | 16.44 KB |
| public/common CSS | 266.81 KB | 44.83 KB |

Static dependency graph cho thấy landing có nguy cơ tải hơn 500 KB gzip JavaScript trước khi người dùng mở trải nghiệm 3D. Đây là kết luận từ build graph, chưa phải browser waterfall đo thực tế.

### Tác động

- TTFB không nhất thiết xấu nhưng parse/compile/execute JS nặng.
- Thiết bị di động yếu bị ảnh hưởng nhiều hơn desktop.
- Landing marketing/catalog trả chi phí Three.js dù người dùng chỉ xem danh sách.
- Bundle gate hiện kiểm từng chunk, có thể pass dù tổng initial route quá lớn.

### Hướng xử lý

- Lazy-load Product viewer theo viewer route hoặc khi mở quick view.
- Lazy-load Showroom viewer khi vào Showroom.
- Prefetch khi hover/focus CTA hoặc browser idle.
- Tách public landing/catalog khỏi 3D runtime dependency graph.
- Đặt budget theo initial route, không chỉ từng chunk.
- Thống nhất limit 500 KB và 600 KB hiện có trong các bundle script.

## P2 — God files làm chi phí thay đổi quá cao

### Các hotspot lớn

| File | Số dòng xấp xỉ | Kích thước |
|---|---:|---:|
| `frontend/src/admin/ShowroomEditorPage.jsx` | 4,570 | 207 KB |
| `frontend/src/admin/AssetPages.jsx` | 1,931 | 83 KB |
| `frontend/src/public/PublicWebsite.jsx` | 1,168 | 45 KB |
| `frontend/src/stores/useProductEditorStore.js` | 1,113 | 37 KB |
| `frontend/src/showroom-v2/ShowroomV2Scene.jsx` | 1,066 | 42 KB |
| `backend/src/lib/showroomService.js` | 987 | 42 KB |
| `backend/src/lib/productDraftService.js` | 665 | 28 KB |
| `backend/prisma/schema.prisma` | 650 | 20 KB |

### Vấn đề

Các file lớn đang trộn nhiều trách nhiệm:

- UI layout và inspector.
- Network orchestration.
- Editing command/history.
- Validation.
- Camera và keyboard interaction.
- Scene lifecycle.
- Serialization.
- Save/publish workflow.

Hệ quả:

- Thay đổi nhỏ có blast radius lớn.
- Merge conflict cao.
- Khó test component/hook riêng.
- Developer phải nạp quá nhiều context.
- Dễ tạo dependency vòng hoặc state coupling ẩn.

### Hướng xử lý

Chia theo capability đang tồn tại, không tạo framework abstraction mới. Ví dụ:

```text
ShowroomEditor
  editor shell/layout
  placement inspector
  room/environment inspector
  media/gallery
  camera/navigation
  save/publish orchestration
```

Nguyên tắc:

- Tách pure helper trước.
- Tách UI section có prop contract rõ.
- Giữ store command tại một nơi.
- Không refactor toàn bộ cùng một PR.
- Mỗi bước phải giữ test và behavior.

Mục tiêu là giảm blast radius và conflict, không phải đạt một số dòng tùy ý.

## P2 — Nhiều nguồn sự thật cho cùng một content

Product và Showroom hiện có nhiều representation:

- Relational/live fields.
- Draft JSON snapshot.
- Published JSON snapshot.
- Một số Asset relation riêng.
- Backend validation/serialization.
- Frontend response validation/normalization.

### Lợi ích hiện tại

- Editor có thể lưu cấu hình linh hoạt.
- Publish snapshot tạo immutable-ish public config.
- Không phải tạo table cho mọi thuộc tính visual mới.

### Chi phí

- Dễ drift giữa relational field và snapshot.
- Một field mới phải sửa nhiều serializer/validator.
- Reference trong JSON khó query/index.
- Asset delete/reference scan trở nên đắt.
- Public response có nguy cơ thiếu field mới do whitelist thủ công.
- Migration snapshot cũ phức tạp.

### Hướng xử lý

Cần chốt rõ:

- Draft snapshot có phải canonical working state không.
- Published snapshot có phải canonical public state không.
- Relational field nào chỉ là projection để query/index.
- Publish có phải phép compile từ draft sang published projection không.
- Serializer nào là public contract duy nhất.
- Snapshot có `schemaVersion` và migration strategy thế nào.

Trong ngắn hạn, nên có roundtrip contract test:

```text
draft -> publish -> public API -> frontend normalization
```

Test phải bảo đảm field mới không bị mất ở bất kỳ boundary nào.

## P2 — Validation chưa đồng đều

### Bằng chứng

Product draft patch chấp nhận:

```js
z.record(z.unknown())
```

Một số hotspot schema dùng `.passthrough()`. Nhiều validation chỉ chạy đầy đủ khi publish.

Environment route dùng normalization thủ công:

- `Boolean(input.isDefault)` khiến chuỗi `"false"` thành `true`.
- `Number(value)` tự coercion.
- Không thấy semantic range chặt cho mọi intensity/blurriness.
- Unknown field có thể bị bỏ qua thay vì báo lỗi.

### Tác động

- API behavior không đồng nhất.
- Autosave có thể lưu malformed hoặc oversized JSON.
- Lỗi chỉ xuất hiện muộn khi publish.
- Client typo field không được phát hiện.
- Full snapshot có thể chạm request body limit không được ghi rõ thành contract.

### Hướng xử lý

- Dùng versioned draft schema đủ linh hoạt nhưng có giới hạn.
- Giới hạn số phần tử collection.
- Giới hạn độ dài string và tổng payload.
- Enum phải strict.
- Asset key phải safe relative path.
- Số phải finite và nằm trong khoảng có nghĩa.
- Unknown field policy phải nhất quán.
- Đặt explicit `express.json({ limit: ... })` phù hợp và test 413.
- Trả validation error có field path nhưng không lộ internal detail.

## P2 — Audit registry bị lệch với event thực tế

### Bằng chứng

`AUDIT_ACTIONS` trong `backend/src/lib/audit.js` chưa chứa một số action mới như:

- `publish_review.*`.
- `showroom.status.*`.

Middleware có thể phát các event này, nhưng Audit API từ chối action filter không nằm trong allowlist.

### Tác động

- Event vẫn được lưu nhưng operator không filter chính xác được.
- UI filter và backend emitter dễ drift tiếp.
- Điều tra incident mất thời gian.

### Hướng xử lý

- Tạo một registry duy nhất dùng cho emitter, API validation và UI.
- Hoặc định nghĩa action constant theo domain module rồi tổng hợp tự động.
- Thêm test: mọi action được emit phải được filter API chấp nhận.

## P2 — Status count làm lộ aggregate cross-tenant

Product và Showroom status-count endpoint gọi generic `statusCounts` nhưng không truyền `resourceScopeWhere(req.actor)`.

### Tác động

- Org user thấy tổng số record của mọi tenant.
- Không lộ nội dung trực tiếp nhưng vẫn là metadata leak.
- Dashboard của tổ chức hiển thị số sai.

### Hướng xử lý

- Cho `statusCounts` nhận `where`.
- Truyền resource scope giống list endpoint.
- Thêm cross-org integration test cho count.

## P2 — Material clone chưa được dispose

### Bằng chứng

`prepareVariantMaterials()` trong `frontend/src/canvas/variantMaterials.js` clone material cho mọi mesh.

Product viewer và editor:

- Clone scene bằng `scene.clone(true)`.
- Clone material cho variant.
- Render `<primitive object={cloned}>`.
- Không thấy cleanup dispose các material clone khi URL/model thay đổi hoặc component unmount.

Geometry và texture từ `useGLTF` đang được share, vì vậy không được dispose toàn bộ scene một cách mù quáng. Nhưng material clone là resource riêng và cần cleanup.

Ngoài ra có `camera.position.clone()` trong một số `useFrame`, tạo allocation mỗi frame.

### Tác động

- GPU material/program tăng sau nhiều lần đổi model hoặc navigation.
- WebGL context có thể bị pressure trên session dài.
- Allocation mỗi frame tạo GC micro-jank trên thiết bị yếu.

### Hướng xử lý

- Tạo helper dispose chỉ các material do variant layer clone.
- Không dispose shared geometry/texture từ GLTF cache.
- Dùng Vector3 tái sử dụng trong per-frame loop.
- Đo `renderer.info.memory` và program count trước/sau nhiều vòng mount/unmount.
- Thêm browser regression test hoặc ít nhất debug instrumentation ở development.

## P2 — Publish approval Product không thực sự atomic

### Bằng chứng

Code Product approval ghi rõ `publishProductDraft` mở transaction riêng, nên publish và update PublishReview status được gọi tuần tự thay vì trong cùng transaction.

### Tác động

Nếu process chết giữa hai bước:

- Product có thể đã `PUBLISHED`.
- PublishReview vẫn `SUBMITTED`.
- Active-review constraint có thể chặn submission tiếp theo.
- UI/audit hiển thị state mâu thuẫn.

Điều này khác với contract trong publish approval spec: approve và publish phải atomic.

### Hướng xử lý

- Cho publish service nhận transaction client.
- Tạo orchestration service chạy trong một transaction:
  - Lock/load review.
  - Validate current draft hash.
  - Publish projection.
  - Update review thành `PUBLISHED`.
- Giữ audit idempotent bằng request ID.
- Thêm failure-injection test giữa publish và review update.

## P2 — CI smoke workflow lệch với auth hiện tại

### Bằng chứng

Smoke scripts hiện yêu cầu:

- `ADMIN_USERNAME`.
- `ADMIN_PASSWORD`.

Workflow lại truyền:

- `ADMIN_API_KEY` cho production read smoke.
- `STAGING_ADMIN_API_KEY` cho staging write smoke.

Runtime API key theo contract chỉ là test-only, không nên mở rộng thành production auth.

### Tác động

- Read smoke có thể âm thầm skip admin checks.
- Write smoke từ chối chạy vì thiếu username/password.
- CI tạo cảm giác đã kiểm tra production/staging trong khi phần authenticated path chưa chạy.

### Hướng xử lý

- Đổi GitHub secret mapping sang username/password dành riêng cho smoke account.
- Smoke account có permission tối thiểu.
- Read smoke phải fail hoặc báo rõ số check bị skip.
- Write smoke chỉ chạy manual trên staging và cleanup resource sau test.
- Không bật `x-admin-api-key` trong production/staging.

## P2 — Public catalog pagination tạo nhiều request khi mở deep link

Hook catalog hiện tải từng batch và khi mở trực tiếp `?page=N` có thể dùng `Promise.all` để tải mọi page từ 1 đến N.

### Tác động

- Deep link page lớn tạo N request đồng thời.
- Mỗi response có thể lặp total/count work.
- Backend và browser chịu burst không cần thiết.

### Hướng xử lý

- Backend hỗ trợ offset/limit đủ để lấy trực tiếp page hoặc accumulated range cần thiết.
- Cân nhắc cursor pagination nếu catalog lớn/thay đổi thường xuyên.
- Không cần reconstruct mọi page trước nếu UI chỉ cần page hiện tại.
- Nếu UX là “load more”, URL state nên lưu loaded count/cursor rõ ràng.

## P2/P3 — Health endpoint gắn readiness với storage ngoài

`/api/health` kiểm tra cả database và storage. Storage lỗi tạm thời làm endpoint trả 503.

### Rủi ro

Nếu platform dùng cùng endpoint cho liveness, lỗi R2 tạm thời có thể khiến backend bị restart dù process vẫn khỏe và nhiều API vẫn phục vụ được.

### Hướng xử lý

- `/live`: chỉ kiểm process/event loop cơ bản.
- `/ready`: database và dependency bắt buộc.
- `/health/details`: dependency chi tiết cho operator, được bảo vệ phù hợp.
- Xác định storage failure có thực sự làm toàn bộ backend unready hay chỉ degrade một số capability.

## P2/P3 — Login lock state có thể lộ trạng thái account

Unknown user và wrong password trả generic 401 là đúng. Tuy nhiên account đang lock trả 423 trước password verification, nên caller biết identifier nào đang tồn tại và bị lock.

### Hướng xử lý

- Chốt trade-off giữa UX và chống enumeration.
- Nếu yêu cầu không lộ account state, public login response nên generic hơn.
- Audit nội bộ vẫn ghi lock reason.
- Rate limit và alert lockout cần độc lập với response public.

## P3 — Dữ liệu vận hành có khả năng tăng vô hạn

Không thấy rõ cleanup/scheduled retention cho:

- LoginAttempt.
- Expired/revoked Session.
- Một số job/event cũ tùy retention policy.

### Tác động

- Table/index tăng theo thời gian.
- Login/session query và maintenance chậm dần.
- Backup lớn hơn.

### Hướng xử lý

- Ghi retention policy rõ trong deployment/operations docs.
- Scheduled cleanup theo batch.
- Giữ audit theo policy riêng, không xóa chung với operational log.
- Theo dõi row count và cleanup duration.

## P3 — Hotspot click analytics dễ bị làm sai lệch

Public click endpoint tăng aggregate DB counter cho mỗi click. Có rate limit theo IP nhưng số liệu vẫn có thể bị spam phân tán.

Đây không phải security blocker nếu số liệu chỉ mang tính advisory và không dùng để thanh toán/ra quyết định quan trọng.

Khuyến nghị:

- Ghi rõ số liệu không phải unique visitor.
- Có bot filtering cơ bản hoặc async aggregation nếu volume tăng.
- Không thêm PII chỉ để tăng độ chính xác nếu chưa có yêu cầu pháp lý/privacy rõ.

## Đánh giá theo lĩnh vực

## Security và tenant isolation

### Điểm tốt

- Session token được hash trong database.
- Cookie `httpOnly`, config `SameSite`/`Secure` theo environment.
- CSRF double-submit cho unsafe cookie request.
- Bearer legacy bị từ chối.
- Test-only admin API key bị giới hạn theo environment.
- Password policy và lockout tồn tại.
- Permission được derive tập trung.
- Cross-org read có định hướng trả 404.
- Audit metadata được sanitize/redact.
- Rich body không dùng raw HTML/dangerouslySetInnerHTML.

### Điểm cần ưu tiên

- Resource ownership phải kiểm ở mọi relation boundary, không chỉ root object.
- Disable organization phải cắt quyền ngay.
- Preview URL phải hết hạn và rotate được.
- Duplicate/publish/replace asset phải có integration test cross-tenant.
- Login/account-state leakage cần được chốt theo threat model.

### Đánh giá

Nền security tốt nhưng có gap nằm đúng ở authorization boundary. Vì authorization bug thường nghiêm trọng hơn thiếu header hoặc hardening nhỏ, hệ thống chưa nên mở rộng multi-tenant production trước khi xử lý P0.

## Backend và API design

### Điểm tốt

- Route/service separation đã hình thành.
- Zod được dùng ở nhiều route.
- Error format và request ID nhất quán ở phần lớn backend.
- Prisma transaction được sử dụng ở nhiều lifecycle quan trọng.
- Public response được serialize thay vì trả raw Prisma object tùy tiện.

### Điểm yếu

- Một số route tự query resource và bỏ qua authz helper.
- Validation strictness khác nhau giữa domain.
- Snapshot contract quá rộng và cập nhật full object.
- Manual response whitelist dễ làm mất field mới.
- Một số service quá lớn và vừa validate vừa mutate vừa serialize.

### Khuyến nghị

- Chuẩn hóa route flow:

```text
authenticate
authorize root resource
validate body
authorize every referenced resource
execute transaction/service
serialize response
audit
```

- Không cho service nhạy cảm nhận mỗi ID nếu nó cần actor scope.
- Dùng input object rõ ràng thay vì positional args khi service cần actor/owner/client.
- Giữ sanitized error và request ID hiện có.

## Database và dữ liệu

### Điểm tốt

- PostgreSQL phù hợp relational ownership/audit/review.
- Prisma migration có lịch sử rõ.
- Có index và DB constraint cho nhiều lifecycle.
- Partial unique constraint cho active review là quyết định tốt.

### Điểm yếu

- Reference quan trọng nằm sâu trong JSON snapshot, không index được.
- Dual source of truth giữa column và snapshot.
- Full snapshot update chưa có optimistic version.
- Operational table retention chưa rõ.

### Khuyến nghị

- Không bỏ JSON snapshot nếu editor cần linh hoạt, nhưng projection/reference phải được model hóa.
- Thêm `schemaVersion` và revision.
- Dùng relational index cho các query/list/report quan trọng.
- Xây reconciliation command trước khi chuyển hoàn toàn sang reference table.

## Frontend architecture

### Điểm tốt

- Route-level admin chunking tương đối tốt.
- Zustand phù hợp editor state phức tạp.
- Có pure helper và unit test đáng kể.
- Loading/error/empty state nhìn chung được quan tâm.
- i18n vi/en có automated parity check.

### Điểm yếu

- PublicWebsite và admin editor file quá lớn.
- Product store trộn network, state, validation và autosave.
- Static viewer import ảnh hưởng public initial graph.
- Một số test kiểm source string thay vì runtime behavior, dễ pass giả hoặc gãy vì refactor vô hại.

### Khuyến nghị

- Tách orchestration hook khỏi presentational component.
- Store giữ command/state; API client giữ request contract.
- Dùng component/runtime test cho behavior quan trọng thay vì chỉ `source.includes`.
- Route/feature lazy loading cho 3D.

## React Three Fiber và hiệu năng 3D

### Điểm tốt

- Instancing decision có helper/test.
- DPR được giới hạn.
- Demand render loop ở editor.
- Scene warmup.
- Loading overlay và error fallback.
- Collision/navigation helper tách tương đối tốt.
- Không bật preserve drawing buffer trên viewer bình thường.

### Rủi ro

- Material clone cleanup.
- Per-frame allocation.
- Bundle tải Three.js sớm.
- Chưa có GPU memory regression measurement.
- Asset budget mới chủ yếu được validate theo file size, chưa theo polygon/texture/material cost.

### Khuyến nghị

Thiết lập scene budget theo cấp:

- Số placement/model visible.
- Số triangle và draw call.
- Số material/texture.
- Texture dimension và estimated GPU memory.
- Shader/program count.
- LCP/interaction budget cho viewer entry.

Editor nên cảnh báo scene nặng trước publish thay vì chỉ xử lý khi viewer chậm.

## Cloudflare Worker, R2 và asset delivery

### Điểm tốt

- Worker read-only.
- Safe key validation.
- Prefix allowlist.
- Range request.
- Cache behavior có test.
- Backend giữ private credential và presigned upload responsibility.

### Điểm cần xác minh ngoài source

- Bucket CORS thực tế.
- Cache-Control metadata của object hiện có.
- Custom domain/cache rule.
- Worker binding/environment đúng production.
- R2 lifecycle rule cho orphan/temp object.
- Provider dashboard có khớp deployment docs không.

Không nên kết luận production R2 đúng chỉ từ code/config trong repo.

## CI/CD và vận hành

### Điểm tốt

CI có phạm vi khá rộng:

- Disposable database.
- Prisma migration/schema check.
- Backend tests.
- Worker tests.
- Frontend unit/i18n/lint/build.
- Bundle gate.
- E2E trong release flow.
- Secret scan và artifact retention.

### Điểm yếu

- Smoke workflow lệch session auth.
- Bundle budget không nhất quán giữa script.
- Read smoke có thể skip admin check mà pipeline vẫn xanh.
- Chưa xác minh staging smoke thật.

### Khuyến nghị

- Smoke output phải báo `passed/skipped/failed` và fail nếu required check bị skip ở release.
- Dùng smoke user permission tối thiểu.
- Tách liveness/readiness.
- Có rollback/runbook cho backend migration và frontend/backend deploy không atomic.

## Tài liệu và tính nhất quán

Tài liệu dự án phong phú, nhưng có một số dấu hiệu drift:

- Kiến trúc thumbnail Showroom từng mô tả không có `thumbnailAssetId`, trong khi schema/code hiện có.
- Public behavior của `UNLISTED` có mô tả khác nhau giữa tài liệu cũ và code/decision mới.
- Preview token được mô tả có TTL/rotation/header nhưng runtime chưa thực thi đầy đủ.
- Một số tài liệu deployment nói session credential trong khi workflow còn dùng API key.
- Trạng thái account feature trong docs có thể không khớp branch/worktree hiện tại.

Khuyến nghị:

- `03_CURRENT_STATE.md` chỉ mô tả trạng thái đã xác minh.
- Contract lâu dài đặt ở architecture/spec.
- Decision đã chốt đặt ở decisions/ADR.
- Known issue phải liên kết đến evidence/test/task.
- Không ghi provider state là đúng nếu chưa smoke/verify.

## Khả năng mở rộng

Ở mức hiện tại, hệ thống có thể tăng feature nhanh hơn tăng dataset. Các giới hạn chính:

1. JSON snapshot làm reference query không index được.
2. Admin list tải và xử lý client-side.
3. Full snapshot autosave/publish chưa có revision concurrency.
4. God file làm tốc độ phát triển giảm khi nhiều người cùng sửa.
5. Public bundle gánh chi phí 3D quá sớm.

### Khi số tenant tăng

Rủi ro lớn nhất là authorization gap tại referenced resource. Root object scoping hiện có nhưng mọi foreign/reference ID cũng phải được kiểm tra.

### Khi số asset tăng

Asset list và JSON reference scan sẽ là bottleneck đầu tiên. Cần server pagination và AssetUsage projection trước khi lên hàng chục nghìn asset/content.

### Khi số editor đồng thời tăng

Full snapshot autosave không revision sẽ gây conflict. Cần optimistic concurrency trước collaborative editing hoặc nhiều tab.

### Khi scene phức tạp tăng

File size không đủ để dự báo GPU cost. Cần scene budget dựa trên draw call, triangle, texture và material.

### Khi team phát triển tăng

God file và contract duplication tạo merge conflict, review khó và regression. Cần incremental module split và contract test.

## Roadmap đề xuất

## Giai đoạn 0 — Xác nhận và khóa release

Mục tiêu: xác nhận P0 trên branch mục tiêu trước khi sửa.

- Reproduce cross-tenant duplicate bằng integration test.
- Reproduce cross-tenant Asset/Product reference.
- Reproduce session còn hoạt động sau disable organization.
- Reproduce Product autosave lost update.
- Chốt source branch/commit dùng làm baseline.

Không nên triển khai feature multi-tenant mới trước khi hoàn tất nhóm này.

## Giai đoạn 1 — Correctness và security

- Fix duplicate ownership/scope.
- Tạo referenced-resource authorization helper.
- Enforce disabled organization.
- Product autosave revision/guard.
- Preview token TTL/rotation/header.
- Cross-tenant matrix tests.

Exit criteria:

- Không có đường root/reference cross-org chưa được test.
- Autosave không mất edit mới.
- Preview token mới luôn có expiry.
- Disable org cắt quyền ngay.

## Giai đoạn 2 — Làm rõ content contract

- Chốt canonical draft/published representation.
- Thêm snapshot schema version.
- Thêm optimistic revision.
- Chuẩn hóa publish projection.
- Shared contract fixtures backend/frontend.
- Atomic Product publish review.

Exit criteria:

- Roundtrip test không mất field.
- Publish review không thể để state nửa chừng.
- Snapshot cũ có migration path.

## Giai đoạn 3 — Scale dữ liệu

- Server-side Asset pagination/filter/sort.
- AssetUsage/ContentAssetReference projection.
- Background reconciliation.
- Retention job cho session/login attempt/job cũ.
- Cache public catalog/config phù hợp.

Exit criteria:

- Asset list không scan toàn bộ content.
- Asset detail lookup reference dùng index.
- Load test ở dataset mục tiêu đạt SLO.

## Giai đoạn 4 — Scale frontend và 3D

- Lazy-load viewer.
- Initial-route JS budget.
- Dispose cloned material.
- Loại per-frame allocation dễ thấy.
- Scene complexity budget và publish warning.
- Browser/GPU memory regression test.

Exit criteria:

- Landing không tải Three.js trước khi cần.
- Mount/unmount/đổi model không làm GPU resource tăng không giới hạn.
- Viewer đạt budget trên thiết bị mục tiêu.

## Giai đoạn 5 — Scale đội phát triển và vận hành

- Tách god file theo capability.
- Chuẩn hóa validation boundary.
- Một registry audit action.
- Sửa smoke workflow.
- Tách liveness/readiness.
- Viết ADR cho snapshot/projection, tenant reference và preview security.

## Ma trận ưu tiên đề xuất

| Hạng mục | Mức độ | Công sức tương đối | Thứ tự |
|---|---|---:|---:|
| Cross-tenant Product duplicate | P0 | Nhỏ–vừa | 1 |
| Cross-tenant referenced resource | P0 | Vừa–lớn | 2 |
| Disabled organization session | P0/P1 | Nhỏ–vừa | 3 |
| Product autosave lost update | P1 | Vừa | 4 |
| Preview token TTL/rotation | P1 | Vừa | 5 |
| Product approval atomicity | P2 | Vừa | 6 |
| Asset server pagination | P1 | Vừa | 7 |
| AssetUsage projection | P1/P2 | Lớn | 8 |
| Lazy-load 3D viewer | P1/P2 | Vừa | 9 |
| Audit/status-count scope | P2 | Nhỏ | 10 |
| Smoke workflow auth | P2 | Nhỏ | 11 |
| Material cleanup | P2 | Nhỏ–vừa | 12 |
| God-file split | P2 | Lớn, incremental | Sau khi correctness ổn định |

## Kết quả kiểm tra

### Lệnh và kết quả

- Backend `npm test`: **367/367 pass**.
- Backend test runner tạo PostgreSQL test database sạch và apply đủ 35 migration.
- Frontend `npm run test:unit`: **622/622 pass**.
- Frontend `npm run test:landing`: **7/7 pass**.
- Frontend `npm run test:editor-modes`: **2/2 pass**.
- Frontend `npm run lint`: pass trên snapshot cuối.
- Frontend `npm run check:i18n`: 6 namespace vi/en khớp.
- Frontend `npm run build`: pass.
- Frontend `npm run check:bundle`: 47 chunk đều dưới limit 600 KB gzip.
- Cloudflare Worker tests: **12/12 pass**.
- Prisma validation: pass.
- `git diff --check`: không có whitespace error; có cảnh báo line-ending LF/CRLF trên các file đang sửa.

### Dependency audit

- Frontend production dependency audit: không có advisory được báo.
- Worker dependency audit: không có advisory được báo.
- Backend báo 3 moderate trong dependency chain liên quan Prisma tooling, không có high/critical.
- Advisory backend quan sát được nằm trong tooling chain, chưa thấy bằng chứng là reachable qua Express runtime. Không nên áp dụng auto-fix downgrade major chỉ để làm audit xanh; cần theo dõi bản Prisma/dependency patch phù hợp.

### Điểm cần lưu ý về build gate

Bundle gate hiện pass vì từng chunk dưới 600 KB gzip. Điều này không chứng minh initial public route nhẹ vì tổng dependency graph của landing có thể vượt budget trải nghiệm.

## Những phần chưa kiểm tra được

- Full Playwright E2E suite trên snapshot cuối.
- Browser waterfall và Core Web Vitals thực tế.
- WebGL/GPU memory qua nhiều vòng navigation và thay model.
- Load test với lượng Asset/Product/Showroom lớn.
- Concurrency test với nhiều client sửa cùng draft.
- Production/staging smoke bằng credential thật.
- Trạng thái R2 bucket, binding, CORS, cache rule và lifecycle rule trên dashboard.
- Trạng thái Render/Vercel deployment hiện tại.
- Backup/restore drill và migration rollback thực tế.
- Security penetration test hoặc dependency reachability analysis đầy đủ.

## Rủi ro còn lại của chính báo cáo

- Worktree đang dirty và biến động trong lúc audit, nên line number và một số implementation detail có thể tiếp tục thay đổi.
- Một số nhận định performance dựa trên static code/build graph, chưa được xác nhận bằng production telemetry.
- Không có quyền xác minh external provider state.
- Điểm số là đánh giá kỹ thuật tương đối, không phải metric khách quan.
- Các đề xuất chưa phải quyết định kiến trúc được chấp nhận; thay đổi lớn cần spec/ADR và kế hoạch migration riêng.

## Kết luận cuối

Showroom đã có nền móng tốt cho một công cụ vận hành và trải nghiệm sản phẩm 3D thực tế:

- Kiến trúc deploy hợp lý.
- Storage contract đúng hướng.
- Backend lifecycle và test khá trưởng thành.
- R3F có nhiều tối ưu nền tảng.
- Tài liệu và CI tốt hơn nhiều MVP cùng quy mô.

Ưu tiên hiện tại không nên là thêm abstraction hoặc viết lại hệ thống. Hướng hiệu quả nhất là:

1. Khóa các lỗ hổng tenant isolation.
2. Bảo vệ autosave và publish bằng concurrency/transaction contract.
3. Thực thi preview security đúng như tài liệu.
4. Loại các đường O(N toàn hệ thống) ở Asset admin.
5. Lazy-load 3D runtime và quản lý GPU lifecycle.
6. Sau khi correctness ổn định, tách dần các god file và chuẩn hóa snapshot contract.

Nếu xử lý đúng thứ tự này, hệ thống có thể tiến từ production-oriented MVP sang một nền tảng multi-tenant bền vững mà không cần tái kiến trúc toàn bộ.
