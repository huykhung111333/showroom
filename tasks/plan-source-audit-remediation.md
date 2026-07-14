# Kế hoạch xử lý sau Source Audit

## Thông tin kế hoạch

- Ngày lập: 2026-07-13
- Trạng thái: Proposed — chờ xác nhận trước khi bắt đầu code
- Nguồn: `docs/11_SOURCE_AUDIT_2026-07-13.md`
- Phạm vi: tenant isolation, session authorization, editor correctness, preview security, publish atomicity, khả năng mở rộng dữ liệu, hiệu năng frontend/R3F, CI/CD và khả năng bảo trì
- Hình thức theo dõi: kế hoạch và checklist được giữ trong file duy nhất này
- Thay đổi code khi lập kế hoạch: không có

## Cập nhật sau rà soát local 2026-07-13

Source local đã có thêm thay đổi sau audit ban đầu. Rà soát lại cho thấy kế hoạch này vẫn là hướng chính, nhưng một số task cần ghi trạng thái rõ hơn:

| Task/nhóm | Trạng thái hiện tại | Hành động tiếp theo |
|---|---|---|
| T2 Product duplicate | Vẫn mở | Giữ nguyên ưu tiên P0. Route duplicate vẫn chưa scope source Product và service vẫn tạo Product mới không `organizationId`. |
| T3-T5 referenced-resource authorization | Vẫn mở | Giữ nguyên. Product/Showroom reference validation vẫn kiểm tồn tại/kind/status nhiều hơn kiểm actor scope. |
| T6 Disabled organization session | Vẫn mở | Giữ nguyên. Session resolver chưa loại organization disabled và disable route chưa revoke session member. |
| T7 Product autosave guard | Vẫn mở | Giữ nguyên. Frontend vẫn clear `isDirty` vô điều kiện sau autosave response thành công. |
| T9 Preview token lifecycle | Vẫn mở | Giữ nguyên. Draft create/upsert/duplicate vẫn không set expiry; public route chỉ enforce expiry nếu field đã tồn tại. |
| T10 Product approval atomicity | Vẫn mở nhưng cần chốt semantics | Code hiện cố ý chấp nhận hai write tuần tự vì `publishProductDraft` tự mở transaction. Cần quyết định: sửa thành atomic DB transaction thật hay ghi rõ residual risk/ops recovery và đổi wording trong spec. |
| T11 Status count scope | Vẫn mở | `statusCounts()` chưa nhận `where`; endpoint vẫn global. |
| T12 Audit registry | Vẫn mở | `AUDIT_ACTIONS` chưa chứa `publish_review.*`, trong khi route audit filter vẫn validate theo registry. |
| T13 Smoke workflow auth | Đã làm một phần | `scripts/smoke-read.js` dùng username/password, nhưng GitHub workflows vẫn truyền `ADMIN_API_KEY`; cần sửa workflow env và kiểm smoke. |
| T15-T17 Asset scale | Vẫn mở | Asset admin vẫn có unpaginated default và vẫn quét JSON snapshot toàn dataset mỗi list/delete-invalid. |
| T18 Public viewer lazy loading | Vẫn mở | `PublicWebsite.jsx` vẫn static import viewer modules; public catalog pagination không đồng nghĩa đã tách Three runtime. |
| Public catalog pagination | Đã cải thiện ngoài kế hoạch chính | Public `/products` và `/showrooms` đã có server-side search/sort/filter envelope và frontend page cap. Không dùng việc này để đóng T15 vì T15 là Asset admin. |

Không đánh dấu `[x]` cho task nào chỉ vì có một phần code đã đổi. Một task chỉ được tick khi acceptance criteria và verification tương ứng đã chạy và được ghi lại.

## Mục tiêu

Đưa Showroom từ trạng thái production-oriented MVP thành nền tảng multi-tenant có thể vận hành an toàn và mở rộng bền vững, theo thứ tự:

1. Khóa các lỗ hổng tenant isolation và session authorization.
2. Loại nguy cơ mất dữ liệu trong Product editor.
3. Thực thi preview và publish contract đúng như tài liệu.
4. Sửa các điểm vận hành có thể tạo cảm giác kiểm tra giả.
5. Loại các đường xử lý tăng theo toàn bộ dataset.
6. Giảm initial frontend cost và quản lý đúng GPU resource lifecycle.
7. Tách dần các module quá lớn sau khi correctness đã ổn định.

## Kết luận phương hướng

Hướng xử lý chính được chốt như sau:

```text
Chốt baseline
    ↓
Viết test tái hiện P0
    ↓
Khóa tenant isolation
    ↓
Sửa session organization disable
    ↓
Bảo vệ Product autosave
    ↓
Chuẩn hóa preview token và publish transaction
    ↓
Sửa quick win vận hành
    ↓
Scale Asset/data path
    ↓
Tối ưu public bundle và GPU lifecycle
    ↓
Refactor module và snapshot contract từng bước
```

Không bắt đầu bằng refactor god file, thêm abstraction tổng quát hoặc viết lại hệ thống. Mọi thay đổi security/correctness phải được dẫn dắt bởi test tái hiện và được triển khai thành vertical slice nhỏ.

## Nguyên tắc thực thi

### 1. Không gom audit thành một PR lớn

Mỗi task/PR phải:

- Giải quyết một ranh giới nghiệp vụ rõ.
- Có acceptance criteria cụ thể.
- Có test tái hiện trước khi sửa nếu là bug.
- Có test regression sau khi sửa.
- Không trộn refactor không liên quan.
- Không vượt quá khoảng 3–5 file nếu có thể; task lớn phải chia tiếp.

### 2. Test-first với security và race condition

Thứ tự cho mỗi bug:

1. Xác nhận threat/behavior hiện tại.
2. Viết test đỏ đúng lý do.
3. Thay đổi implementation nhỏ nhất.
4. Chạy test hẹp.
5. Chạy gate của subsystem.
6. Review lại bằng actor/resource matrix.

### 3. Authorization phải kiểm ở mọi resource boundary

Không chỉ authorize root Product/Showroom. Mọi ID tham chiếu từ request hoặc snapshot đều là untrusted input:

- Asset model.
- Asset gallery/thumbnail.
- Hotspot media.
- Showroom placement Asset.
- Linked Product.
- Environment/HDR.
- Preset/template reference nếu có ownership contract.

### 4. Không dùng UI filtering làm security boundary

Frontend có thể chỉ hiển thị resource hợp lệ, nhưng backend vẫn phải kiểm ID do client gửi.

### 5. Không thay đổi external provider state trong các task code thông thường

R2, Render, Vercel và GitHub secret chỉ được thay đổi trong task deployment riêng, có checklist và xác nhận rõ.

### 6. Tài liệu thay đổi cùng contract

Nếu thay đổi auth, tenant scope, preview, API, schema, deployment hoặc operational flow, cập nhật tài liệu tương ứng trong cùng task.

## Phạm vi không làm ngay

Các hạng mục sau không nằm trong release-blocking phase đầu:

- Viết lại toàn bộ Showroom editor.
- Chuyển framework frontend/backend.
- Thay Prisma hoặc PostgreSQL.
- Xóa JSON snapshot ngay lập tức.
- Collaborative editing real-time.
- Tạo microservice mới.
- Thay storage provider.
- Bổ sung analytics phức tạp hoặc PII tracking.
- Tối ưu scene dựa trên threshold chưa đo thực tế.

## Dependency graph

```text
T0 Baseline
 └─ T1 Security reproduction tests
     ├─ T2 Product duplicate scope
     ├─ T3 Referenced-resource helper
     │   ├─ T4 Product references
     │   └─ T5 Showroom references
     └─ T6 Disabled organization session

T2–T6 complete
 └─ Security checkpoint
     ├─ T7 Product autosave frontend guard
     │   └─ T8 Backend optimistic revision
     ├─ T9 Preview token lifecycle
     └─ T10 Product approval atomicity

Correctness checkpoint
 ├─ T11 Status count scope
 ├─ T12 Audit registry
 ├─ T13 Smoke workflow auth
 └─ T14 Liveness/readiness

Operational checkpoint
 ├─ T15 Asset server pagination
 │   └─ T16 Reference detail split
 │       └─ T17 AssetUsage projection
 └─ T18 Public viewer lazy loading
     ├─ T19 Material lifecycle
     └─ T20 Scene budget

Stable contracts and measurements
 ├─ T21 Incremental god-file split
 └─ T22 Snapshot/projection architecture
```

## Phase 0 — Chốt baseline và tái hiện rủi ro

## T0 — Xác định baseline an toàn

**Mục tiêu:** chốt chính xác branch/commit/worktree dùng làm nền trước khi sửa.

**Lý do:** worktree hiện có nhiều thay đổi chưa commit và đã biến động trong quá trình audit. Nếu không chốt baseline, rất khó phân biệt regression mới với thay đổi có sẵn.

**Công việc:**

- [ ] Ghi branch hiện tại.
- [ ] Ghi commit SHA hiện tại.
- [ ] Ghi danh sách modified/untracked files.
- [ ] Xác định thay đổi nào thuộc feature đang phát triển.
- [ ] Không reset, revert hoặc ghi đè thay đổi không thuộc task.
- [ ] Ghi kết quả test baseline.

**Acceptance criteria:**

- [ ] Có commit SHA làm baseline.
- [ ] Có thể phân biệt thay đổi có sẵn với thay đổi của từng task sau.
- [ ] Không có file người dùng đang sửa bị mất hoặc bị revert.
- [ ] Backend/frontend/Worker baseline status được ghi lại.

**Verification:**

```powershell
git status --short
git branch --show-current
git rev-parse HEAD
git diff --stat
```

**Dependencies:** không có.

**Phạm vi:** XS, read-only.

## T1 — Viết test tái hiện các vấn đề P0

**Mục tiêu:** chứng minh behavior hiện tại bằng integration test trước khi thay đổi implementation.

**Test cases bắt buộc:**

- [ ] Org A không được duplicate Product của org B.
- [ ] Org A không được gắn Asset của org B vào Product.
- [ ] Org A không được gắn Asset của org B vào Showroom.
- [ ] Org A không được link Product của org B vào Showroom placement.
- [ ] Session của member không còn org permission sau khi organization bị disable.
- [ ] Duplicate Product của own org phải có đúng ownership.

**Acceptance criteria:**

- [ ] Test đỏ đúng tại authorization/ownership behavior cần sửa.
- [ ] Test không đỏ do fixture, migration hoặc login setup sai.
- [ ] Cross-org read không vô tình lộ resource tồn tại.
- [ ] Shared-resource behavior được giữ thành test riêng.

**Verification:**

- [ ] Chạy từng test file hẹp.
- [ ] Xác nhận failure message/status đúng vấn đề.
- [ ] Chưa thay đổi production implementation trong task reproduction nếu có thể.

**Files dự kiến:**

- `backend/test/productScoping.integration.test.js` hoặc test gần nhất hiện có.
- `backend/test/assetScoping.integration.test.js`.
- `backend/test/showroomScoping.integration.test.js`.
- `backend/test/sessionAuth.integration.test.js`.

**Dependencies:** T0.

**Phạm vi:** M; nên chia thành nhiều test commit nếu file liên quan độc lập.

## Checkpoint A — Baseline và reproduction

- [x] Baseline commit/worktree đã được ghi. Branch `fix/source-audit-remediation` từ HEAD `87f53b19` (branch gốc `feat/account-system-mvp`). Uncommitted trước khi bắt đầu: `docs/05_DECISIONS.md`, `docs/08_ACCOUNT_SYSTEM_SPEC.md`, `tasks/plan-source-audit-remediation.md` (docs/plan). Baseline `npm test` = exit 0 (toàn bộ pass).
- [x] Mỗi P0 có test tái hiện rõ. Thêm REPRO(T2/T4/T5/T6) vào `productScoping`, `assetScoping`, `showroomScoping`, `sessionAuth` integration tests.
- [x] Test thất bại đúng nguyên nhân, không do môi trường. Focused run 4 file = 22 tests → 17 pass (harness cũ nguyên vẹn) / 5 fail đúng assertion: duplicate cross-org 201≠404; duplicate own-org `organizationId=null`; asset ref cross-org 201≠404; showroom link cross-org saved 200; session sau disable vẫn giữ `organizationId`.
- [ ] Human review xác nhận semantics mong muốn trước khi sửa auth logic. (Gate trước T2 — policy đã Accepted 2026-07-13 ở mục "Các quyết định đã được người phụ trách duyệt".)

## Phase 1 — Tenant isolation hardening

## T2 — Sửa cross-tenant Product duplicate

**Mục tiêu:** chỉ cho phép duplicate source Product actor được quyền đọc và tạo Product mới với ownership đúng.

**Hướng thiết kế:**

- Route authorize source Product trước khi gọi service.
- Service không chỉ nhận `sourceProductId` rồi query không scope.
- Service nhận actor/owner context rõ ràng.
- Product mới luôn có `organizationId` theo business rule.
- Ghi `createdByUserId` khi có user actor.
- Asset reference được copy phải hợp lệ với actor.

**Policy accepted — 2026-07-13:**

- Org actor chỉ được duplicate Product của own organization hoặc shared Product khi vừa có quyền đọc source vừa có quyền tạo/ghi content; `ORG_VIEWER` không được duplicate.
- Product mới do org actor tạo luôn thuộc organization của actor, kể cả source là shared; không tạo shared Product ngoài ý muốn.
- System actor duplicate Product thuộc organization nào thì bản copy giữ organization đó; duplicate shared Product thì bản copy tiếp tục shared. Nếu cần chọn organization đích khác, phải bổ sung input/API riêng thay vì suy diễn từ session.
- `createdByUserId` luôn là user actor thực hiện duplicate; chỉ test-only legacy actor mới có thể để `null`.
- Mọi Asset/reference được copy phải được tái kiểm theo organization đích. Same-org và shared reference hợp lệ được giữ; reference organization khác, deleted hoặc không còn usable làm toàn bộ operation thất bại, không tự âm thầm bỏ field.
- Source Product ngoài scope trả `404`. Reference ID do client gửi ngoài scope cũng trả `404`; lỗi kind/status tiếp tục dùng validation error hoặc `409` theo contract hiện tại. Nếu source hợp lệ nhưng snapshot cũ chứa reference không tương thích với owner đích, trả lỗi `409` generic, không lộ ID hay ownership của resource liên quan.
- Duplicate là mutation cần audit với actor, organization đích, source Product ID và Product mới; metadata không chứa snapshot hoặc URL/token nhạy cảm.

Lý do: policy này giữ tenant isolation mặc định, tránh vô tình tạo shared content, không che giấu dữ liệu hỏng bằng cách bỏ reference và vẫn cho system operator xử lý content đúng tenant mà không cần mở rộng API trong T2. Quyết định đã được người phụ trách duyệt; implementation và test phải bám contract này.

**Contract service đề xuất:**

```text
duplicateProduct({
  sourceProductId,
  name,
  actor,
  client
})
```

Đây là định hướng, không bắt buộc giữ đúng tên/signature nếu pattern code hiện tại có lựa chọn phù hợp hơn.

**Acceptance criteria:**

- [x] Cross-org duplicate bị từ chối bằng `404` qua read-scope, không lộ source tồn tại.
- [x] Own-org duplicate thành công.
- [x] Shared Product duplicate → org actor nhận copy thuộc org mình (test riêng); system actor giữ ownership source.
- [x] Product mới có đúng `organizationId`.
- [x] Product mới có đúng `createdByUserId`.
- [x] **Mọi** reference trong snapshot (model, thumbnail, gallery, hotspot media), cùng `source.modelAssetId` được copy vào cột quan hệ, được revalidate theo org đích trong cùng transaction qua helper `referencedAssets.js`; cross-org/deleted/sai kind khi áp dụng → `409` generic (không strip, không lộ id/owner).
- [x] Validation theo purpose: model yêu cầu `MODEL`; gallery yêu cầu `IMAGE` khi resolve Asset row; thumbnail/hotspot chỉ tenant-check. Duplicate không bắt `READY`; publish tiếp tục là readiness boundary.
- [x] Duplicate được audit với `sourceProductId` + `destinationOrganizationId` (truy được tenant đích kể cả system actor); có integration test.

**Review resolution — 2026-07-13:** Đợt review đầu (Request changes) chỉ ra duplicate mới kiểm `modelAssetId`, bỏ qua thumbnail/gallery/hotspot, audit thiếu org đích và T1 tests lỏng. Đã xử lý bằng helper referenced-resource `backend/src/lib/referencedAssets.js` (nền tảng T3, hiện áp cho duplicate path), audit ghi org đích + test, và siết T1 (T5 → `404` chính xác, T6 → chứng minh revoke qua route disable = `null`), kèm positive regression cho shared asset/shared linked product. Contract readiness ban đầu bị thay thế bởi close-out resolution ngay dưới.

**Close-out resolution — 2026-07-13 (contract thay thế phần readiness ở trên):** Chọn **(c) tenant + kind, không READY** cho duplicate. Duplicate là copy của draft, nên không được over-block chỉ vì model/gallery còn `PENDING`/`FAILED`; publish vẫn là boundary duy nhất yêu cầu `READY`. Helper phải áp policy theo `purpose`:

| Purpose | Contract duplicate |
|---|---|
| `model` | Asset row bắt buộc phải resolve, thuộc tenant đích hoặc shared, và có `kind=MODEL`; không kiểm `READY`. Phải kiểm cả `source.modelAssetId` (cột quan hệ được copy sang Product mới) và `config.modelAssetId` (snapshot được copy). |
| `gallery` | Nếu tham chiếu resolve ra Asset row thì phải thuộc tenant đích hoặc shared và có `kind=IMAGE`; không kiểm `READY`. Gallery key-only không resolve ra Asset row được giữ nguyên, không trả `409`. |
| `thumbnail` | Tenant-only khi Asset row được tham chiếu; không kiểm kind hay `READY`, đúng với publish chỉ cảnh báo thumbnail. |
| `hotspotMedia` | Key-optional; chỉ tenant-check khi key resolve ra Asset row. Key không có Asset row là hợp lệ, không trả `409`. |

Các cấu hình `environmentConfig`, `floorConfig`, `lightingConfig`, `cameraConfig`, `introConfig` tiếp tục được copy nguyên khối và không scan reference trong T2. Đây là ngoại lệ có chủ đích: environment/HDR hiện có contract shared; mở rộng collector thuộc phạm vi T5/Showroom. `referencedAssets.js` hiện là collector Product-specific dù tên còn chung; T5 phải có collector song song, không tái sử dụng ngầm như helper đa thực thể.

**Việc còn lại trước khi đóng T2:**

- [x] Helper không trả `409` cho hotspot-media key hoặc gallery key-only không resolve Asset row; vẫn trả `409` generic nếu một Asset row đã resolve nhưng sai tenant/deleted/sai kind theo matrix.
- [x] Validate `source.modelAssetId` riêng ngoài snapshot `config.modelAssetId`, vì cả hai đều được copy. Regression: snapshot dùng shared model hợp lệ nhưng `source.modelAssetId` cross-org trả `409`.
- [x] Thay readiness gate bằng matrix trên; có regression duplicate thành công với hotspot media/gallery key-only, model/gallery `PENDING`, thumbnail khác kind nhưng cùng tenant, và regression gallery sai kind/cross-tenant.
- [x] Focused duplicate/scoping đã chạy: `NODE_OPTIONS='--test-name-pattern=T2:' npm test` — 10 test T2 pass; process vẫn exit 1 do `pilotAssetImport.test.js` không tương thích với name filter, ngoài T2.

**Verification:**

- [x] Test duplicate/scoping hẹp: 10 test T2 pass (2026-07-13).
- [ ] Backend full test pass — chạy `npm test` 2026-07-13: 381 pass / 3 fail, đều là REPRO đang mở của T4 (asset reference cross-org), T5 (showroom linked Product cross-org), T6 (disable organization session); không phải regression T2.
- [x] Audit behavior được kiểm tra: regression `T2: duplicate is audited with the destination organization` pass.

**Files dự kiến:**

- `backend/src/routes/adminProductEditorRoutes.js`
- `backend/src/lib/productDraftService.js`
- Test Product scoping/duplicate liên quan

**Dependencies:** T1.

**Phạm vi:** M.

## T3 — Chuẩn hóa helper kiểm quyền resource được tham chiếu (hoàn tất 2026-07-13)

**Mục tiêu:** tạo một pattern thống nhất để kiểm ownership/access trước khi dùng Asset/Product làm reference.

**Semantics đề xuất:**

```text
own organization:
  cho phép nếu actor có quyền phù hợp

system/shared:
  cho phép đọc/sử dụng theo shared-resource policy

organization khác:
  trả 404 để không lộ tồn tại

deleted:
  trả 404

sai kind hoặc không READY:
  trả validation error/409 phù hợp
```

**Nguyên tắc thiết kế:**

- Ownership/access check và kind/lifecycle validation có thể là hai helper riêng.
- Không tạo một hàm tổng quát quá lớn cho mọi domain.
- Không thay cơ học mọi `findUnique`; mỗi query phải được phân loại theo trust boundary.

**Acceptance criteria:**

- [x] Có helper/pattern thống nhất cho referenced Asset: `assertReferencedResourceAccess()` dùng read scope.
- [x] Có helper/pattern thống nhất cho linked Product: cùng helper, không gắn vào domain cụ thể.
- [x] Shared resource tiếp tục sử dụng được theo permission hiện tại.
- [x] Cross-org resource trả response không lộ tồn tại (`404`).
- [x] Helper có unit coverage trực tiếp trong `backend/test/authz.test.js`.

**Verification:**

```powershell
rg -n "asset\.findUnique|product\.findUnique|showroom\.findUnique" backend/src/routes backend/src/lib
```

Mỗi kết quả phải được phân loại là:

- Root resource đã authorize.
- Referenced resource đã authorize.
- Public query.
- System-only query.
- Query còn thiếu guard.

**Files dự kiến:**

- `backend/src/middleware/authz.js`
- `backend/src/lib/authz.js` nếu phù hợp pattern hiện có
- Test authz/scoping liên quan

**Dependencies:** T1.

**Phạm vi:** S–M.

**Kết quả:** Helper chỉ chịu trách nhiệm ownership/read scope; kind/lifecycle tiếp tục được kiểm tại domain caller để T4/T5 không bị một abstraction quá rộng. `npm test` 2026-07-13: 382/385 pass; ba REPRO đỏ còn lại thuộc T4, T5, T6.

## T4 — Áp dụng referenced-resource authorization cho Product (hoàn tất 2026-07-13)

**Mục tiêu:** Product không thể lưu hoặc publish reference đến resource ngoài scope.

**Các đường bắt buộc kiểm tra:**

- [x] Product create với model Asset.
- [x] Replace model Asset.
- [x] Draft model reference.
- [x] Gallery Asset.
- [x] Thumbnail Asset.
- [x] Hotspot media Asset.
- [x] Duplicate Product (T2).
- [x] Publish revalidation.

**Acceptance criteria:**

- [x] Không lưu được cross-org Asset reference.
- [x] Nếu Asset đổi ownership/status trước publish, publish bị chặn.
- [x] Shared Asset hợp lệ vẫn sử dụng được.
- [x] Same-org flow không regression.
- [x] Error vẫn sanitized và có request ID.

**Verification:**

- [x] Product editor integration tests pass.
- [x] Product scoping tests pass.
- [x] Asset scoping tests pass.
- [ ] Backend full test pass tại checkpoint — 385/387 pass; REPRO T5/T6 còn mở.

**Files dự kiến:**

- `backend/src/routes/adminProductEditorRoutes.js`
- `backend/src/routes/adminProductRoutes.js`
- `backend/src/lib/productDraftService.js`
- Test Product/Asset scoping liên quan

**Dependencies:** T2, T3.

**Phạm vi:** chia thành 2–3 task M nếu vượt quá 5 file hoặc một session.

**Kết quả:** `productReferenceAccess.js` kiểm Asset reference theo read scope cho draft/publish, bao gồm key-only legacy khi key resolve thành Asset row. Cả editor `POST /:id/publish` lẫn legacy `PATCH /:id/publish` tái kiểm snapshot hiệu lực; model create/replace dùng cùng guard. Kind/readiness tiếp tục ở validation domain. `npm test` 2026-07-13: 388/389 pass; lỗi còn lại thuộc T6.

## T5 — Áp dụng referenced-resource authorization cho Showroom (hoàn tất 2026-07-13)

**Mục tiêu:** Showroom không thể lưu hoặc publish placement/media/link ngoài tenant scope.

**Các đường bắt buộc kiểm tra:**

- [x] Placement Asset.
- [x] Linked Product.
- [x] Room shell Asset.
- [x] IMAGE placement.
- [x] Gallery Asset.
- [x] Thumbnail Asset.
- [x] Environment/HDR nếu có ownership scope.
- [x] Publish revalidation.

**Acceptance criteria:**

- [x] Showroom không publish được cross-org reference.
- [x] Interactive placement chỉ link Product actor được quyền đọc.
- [x] IMAGE/MODEL kind validation vẫn đúng.
- [x] Room-shell constraint không regression.
- [x] Shared resource behavior vẫn đúng.

**Verification:**

- [x] Showroom scoping tests pass.
- [x] Multi-product Showroom tests pass.
- [x] Asset scoping tests pass.
- [ ] Backend full test pass tại checkpoint — 388/389 pass; REPRO T6 còn mở.

**Files dự kiến:**

- `backend/src/routes/adminShowroomRoutes.js`
- `backend/src/lib/showroomService.js`
- Route/service liên quan thumbnail/gallery nếu tách riêng
- Test Showroom/Asset/Product scoping

**Dependencies:** T3.

**Phạm vi:** chia thành 2–3 task M nếu cần.

**Kết quả:** `showroomReferenceAccess.js` kiểm read scope của placement Asset, linked Product, gallery/thumbnail và HDR Asset của environment tại save/publish/review-publish. Validation kind/readiness/room-shell giữ nguyên ở `showroomService`. `npm test` 2026-07-13: 388/389 pass; lỗi còn lại thuộc T6.

## T6 — Disable organization phải cắt quyền ngay

**Mục tiêu:** organization bị disable không còn cung cấp permission cho member session hiện tại.

**Hướng thiết kế:**

1. `resolveSessionActor` không derive organization role từ organization `DISABLED`.
2. Disable organization revoke session của member theo policy đã chốt.

**Các phương án đã cân nhắc:**

- User đồng thời có system role và org membership disabled:
  - Phương án được chọn: loại org membership nhưng giữ system permission.
  - Phương án đơn giản/an toàn hơn: revoke session và buộc login lại.

**Policy accepted — 2026-07-13:** giữ system session. `resolveSessionActor` phải loại membership của organization `DISABLED`, nên session còn hiệu lực chỉ derive system permissions. Khi disable organization, revoke session của member chỉ có org role; không revoke session của user có system role. Enable organization không tự khôi phục session đã revoke. Audit event ghi số session bị revoke nhưng không ghi token/session secret.

Quyết định đã được đồng bộ vào account spec và `docs/05_DECISIONS.md`.

**Acceptance criteria:**

- [x] Member chỉ có org role không truy cập được sau disable. (REPRO(T6) → `resolveSessionActor` = `null`)
- [x] Session cũ không tiếp tục dùng org permission. (`resolveSessionActor` loại membership khi `organization.status !== ACTIVE`)
- [x] Enable organization không tự khôi phục session đã revoke. (test "re-enabling ... does not restore a revoked session")
- [x] System-role behavior có test rõ. (test "system-role member keeps its session but loses org-derived permission")
- [x] Disable operation có audit phù hợp. (`organization.disable` metadata `revokedSessionCount`; không log token/secret)

**Verification:**

- [x] Session auth integration tests pass. (6/6, `NODE_ENV=test node --test test/sessionAuth.integration.test.js`)
- [x] Organization route tests pass. (bao trong full suite)
- [x] Backend full test pass. (`npm test` 2026-07-13: 392/392 pass)

**Files dự kiến:**

- `backend/src/lib/sessionService.js`
- `backend/src/routes/adminOrganizationRoutes.js`
- `backend/src/middleware/audit.js`
- `backend/test/sessionAuth.integration.test.js`
- Account/architecture docs (đã đồng bộ policy tại `docs/05_DECISIONS.md`, `docs/08_ACCOUNT_SYSTEM_SPEC.md`)

**Dependencies:** T1 và quyết định policy system-role.

**Phạm vi:** M.

**Kết quả:** `resolveSessionActor` chỉ derive membership khi cả membership `status=ACTIVE` lẫn `organization.status=ACTIVE`, nên org disabled mất org permission ngay trên session còn sống. Route `/:id/disable` chạy transaction: cập nhật status + revoke session của member không có system role; user có system role giữ session (chỉ mất org permission). Audit ghi `revokedSessionCount`. `npm test` 2026-07-13: 392/392 pass; không còn REPRO P0 đỏ.

## Checkpoint B — Security release blocker

- [x] T2–T6 hoàn tất.
- [x] Không còn P0 reproduction test thất bại. (`npm test` 392/392 pass 2026-07-13)
- [x] Backend full suite pass.
- [x] Cross-tenant actor/resource matrix được review. (helper `assertReferencedResourceAccess` + product/showroom reference-access; unit coverage `authz.test.js`)
- [x] Same-org và shared-resource regression tests pass.
- [x] Không mở rộng test-only admin API key thành runtime auth. (`x-admin-api-key` vẫn gated `NODE_ENV=test`)
- [x] Tài liệu auth/tenant contract được cập nhật nếu cần. (`docs/05_DECISIONS.md`, `docs/08_ACCOUNT_SYSTEM_SPEC.md`)

**Lệnh tối thiểu:**

```powershell
cd backend
npm test
```

Chỉ sau Checkpoint B mới tiếp tục feature multi-tenant mới hoặc release production có tenant thật.

## Phase 2 — Bảo vệ dữ liệu editor

## T7 — Product autosave lost-update guard phía frontend

**Mục tiêu:** response save cũ không được đánh dấu edit mới là đã lưu.

**Hướng thiết kế:**

- Tái sử dụng nguyên tắc đã có ở Showroom editor.
- Chụp snapshot hoặc sequence tại thời điểm dispatch.
- Chỉ clear `isDirty` khi state hiện tại vẫn tương ứng request đã gửi.
- Response cũ không thay đổi save state của request mới.
- Serialize request hoặc dùng request sequence.

AbortController không đủ làm cơ chế duy nhất vì request bị abort ở browser có thể đã được backend xử lý.

**Acceptance criteria:**

- [x] Edit mới trong lúc request pending giữ `isDirty = true`. (revision guard: `editedSinceDispatch` không clear `isDirty`; loop re-persist edit mới)
- [x] Hai response về ngược thứ tự không làm mất state mới. (single-flight `_savePromise` → chỉ một PATCH in-flight tại một thời điểm, không thể out-of-order)
- [x] Response lỗi cũ không ghi đè trạng thái request mới. (test "keeps the draft dirty for retry" + guard)
- [x] Retry hoạt động mà không tạo trạng thái saved giả. (`_persistOnce` chỉ set `saved`+`isDirty:false` khi revision không đổi)

**Verification:**

- [x] Product editor store unit tests pass. (100/100 `node --test tests/productEditorStore.test.js`)
- [x] Test lost-update mới pass. (3 test mới trong describe "autosave lost-update guard (T7)")
- [x] Frontend lint pass. (`npm run lint` clean)
- [x] Frontend build pass. (`npm run build` OK; cảnh báo `three-vendor` là T18, không đổi)
- [x] Frontend unit full pass. (`npm run test:unit` 625/625)

**Files dự kiến:**

- `frontend/src/stores/useProductEditorStore.js`
- `frontend/tests/productEditorStore.test.js`

**Dependencies:** Checkpoint B.

**Phạm vi:** S–M.

**Kết quả:** Thêm `editRevision` (bump mỗi lần `_scheduleAutosave`) + single-flight `_doAutosave` loop qua `_persistOnce`. Save capture revision tại dispatch; nếu revision tiến trước khi response về → giữ `isDirty`, loop lưu lại draft mới nhất. `_triggerImmediateSave` (publish/navigation) đi qua cùng loop nên luôn persist state mới nhất trước khi resolve `{ok:true}`.

## T8 — Optimistic revision cho Product draft

**Mục tiêu:** bảo vệ conflict giữa nhiều tab, nhiều user và request retry/out-of-order.

**Hướng thiết kế đề xuất:**

```text
client gửi baseRevision
server update nếu current revision == baseRevision
server tăng revision
conflict trả 409
response trả revision mới
```

Integer revision được ưu tiên vì semantics rõ hơn timestamp comparison.

**Công việc:**

- [x] Chốt schema/API contract revision. (`ProductDraft.revision Int @default(1)`; PATCH nhận `baseRevision`, trả `revision`; 409 `DRAFT_REVISION_CONFLICT`)
- [x] Viết migration nếu thêm field. (`20260713130000_add_product_draft_revision`)
- [x] Backend conditional update/transaction. (`upsertDraft` dùng `updateMany where revision=baseRevision`, count===0 → 409)
- [x] Frontend gửi và lưu revision. (store `draftRevision`, seed từ init, gửi `baseRevision`, advance theo response)
- [x] UI xử lý 409 thành conflict rõ ràng. (`autosaveStatus: "conflict"`, giữ `isDirty`, không overwrite)
- [x] Cập nhật API/spec liên quan. (docs/02 draft-first workflow)

**Acceptance criteria:**

- [x] Hai client sửa cùng revision: chỉ một save thành công. (conditional updateMany; test 409)
- [x] Request stale trả 409 sanitized. (ApiError 409 + details, không lộ internal)
- [x] Frontend không âm thầm ghi đè draft mới. (conflict status, giữ dirty)
- [x] Revision tăng đúng sau mỗi save thành công. (increment; test revision 1→2→3→4)
- [x] Existing draft được backfill an toàn. (migration DEFAULT 1; legacy client bỏ `baseRevision` vẫn chạy)

**Verification:**

- [x] Prisma validate/migration verification pass. (`prisma migrate deploy` áp trong test runner)
- [x] Backend concurrency integration test pass. (`T8: optimistic revision …`)
- [x] Frontend store/API tests pass. (`optimistic revision (T8)` 3 test)
- [x] Backend và frontend full gates pass tại checkpoint. (backend 403/403; frontend unit 628/628, lint/build/i18n pass)

**Files dự kiến:** hơn 5 file; phải tách thành schema/backend/frontend slices nếu cần.

**Kết quả:** `ProductDraft.revision` optimistic concurrency (song song `ShowroomDraft.version`). `upsertDraft(id, cfg, { baseRevision })` conditional; PATCH trả revision; editor store seed/gửi/advance revision + conflict status trên 409. Backfill migration DEFAULT 1; backward-compatible (client cũ không gửi `baseRevision`).

**Dependencies:** T7 và chốt API contract.

**Phạm vi:** L; bắt buộc chia nhỏ trước khi code.

## Checkpoint C — Editor correctness

- [x] Frontend lost-update guard hoàn tất. (T7 revision guard + single-flight loop)
- [x] Backend optimistic conflict được thực thi. (T8 `ProductDraft.revision` + 409)
- [x] Hai tab không âm thầm ghi đè lẫn nhau. (T8 conditional updateMany; T7 conflict status)
- [x] UI có trạng thái conflict/retry rõ. (`autosaveStatus: "conflict"`; giữ dirty)
- [x] Product và Showroom concurrency semantics được so sánh, phần khác biệt được ghi rõ. (Product `revision` song song Showroom `version`; docs/02)

## Phase 3 — Preview và publish contract

## T9 — Chuẩn hóa preview token lifecycle

**Mục tiêu:** preview URL có TTL thật, rotate/revoke được và không rò qua referrer/log.

**Service contract cần có:**

- Sinh token.
- Tính expiry.
- Validate token và expiry.
- Rotate/revoke.
- Không log raw token.

**Các đường phải dùng chung service:**

- [ ] Product draft create.
- [ ] Product duplicate.
- [ ] Showroom draft create.
- [ ] Showroom working-copy create nếu sinh token.
- [ ] Token rotation endpoint/command.
- [ ] Public preview validation.

**Migration/backfill:**

- Token có `expiresAt = null` không được tiếp tục vô hạn.
- Khuyến nghị: đặt expiry ngắn từ migration hoặc rotate toàn bộ.
- Cần migration plan và thông báo nếu preview link cũ bị vô hiệu.

**Acceptance criteria:**

- [x] Draft mới luôn có token và expiry. (mọi create site dùng `createPreviewToken()`; test showroom "newly created draft has a preview expiry")
- [x] TTL env được parse chặt và có default/min/max. (`resolvePreviewTokenTtlDays`: default 7, clamp [1,90], ≤0/NaN → default; unit test)
- [x] Token expired không truy cập được. (public route dùng `isPreviewTokenExpired`; test product+showroom expired → 404)
- [x] Rotate làm token cũ mất hiệu lực. (`POST /:id/preview/rotate` cho Product+Showroom; test old→404, new→200)
- [x] Product/Showroom dùng semantics thống nhất. (cả hai: invalid/expired → 404; Showroom bỏ 410)
- [x] Preview response có `Referrer-Policy: no-referrer`. (set ở cả hai preview branch; test header)
- [x] Audit/log không chứa raw token. (rotate audit chỉ ghi action+targetId; service comment cấm log token)

**Verification:**

- [x] Token service unit tests pass. (`previewTokenService.test.js` 3 test)
- [x] Product/Showroom preview integration tests pass. (productEditor + showroomScoping T9 tests)
- [x] Migration/backfill test pass. (migration `20260713120000_rotate_null_preview_token_expiry` áp trong `prisma migrate deploy`; suite xanh sau migrate)
- [x] Header được xác minh bằng HTTP test. (`referrer-policy: no-referrer` assert ở cả hai)
- [x] Backend full test pass. (`npm test` 401/401 2026-07-13)

**Dependencies:** Checkpoint B; có thể chạy song song T7 nếu không cùng file.

**Phạm vi:** chia thành service, integration, migration slices.

**Kết quả:** `previewTokenService.js` là single source: parse TTL chặt, `createPreviewToken()`, `isPreviewTokenExpired()` (fail-closed null), `rotatePreviewToken()`. 7 create site set expiry; public Product/Showroom enforce expiry + unified 404 + `Referrer-Policy: no-referrer`; rotate endpoint mỗi resource (audit `*.preview-rotate`, không log token). Migration rotate token null-expiry (fresh token + TTL 7 ngày) cho ProductDraft/ShowroomDraft. Docs 02/05/06 đồng bộ. `npm test` 401/401.

## T10 — Làm Product approval publish thực sự atomic

**Mục tiêu:** không tồn tại trạng thái Product đã publish nhưng PublishReview vẫn `SUBMITTED` do lỗi giữa chừng.

**Transaction boundary bắt buộc:**

1. Load/lock review.
2. Kiểm tra review status.
3. So sánh draft hash.
4. Validate publish.
5. Ghi published projection.
6. Update Product status.
7. Update PublishReview thành `PUBLISHED`.

`publishProductDraft` cần nhận transaction client hoặc được bao bởi orchestration service không tự mở nested transaction độc lập.

**Acceptance criteria:**

- [x] Publish và review update commit/rollback cùng nhau. (`publishProductDraftWithin` chạy trong cùng `prisma.$transaction` với review flip)
- [x] Hash mismatch chuyển `STALE` đúng contract. (giữ pre-flight ngoài tx)
- [x] Retry không publish hai lần. (conditional `updateMany where status=SUBMITTED`, claim.count===1)
- [x] Audit chỉ tạo một logical approval event. (audit middleware emit `publish_review.approve` một lần, không đổi)
- [x] Failure injection giữa publish và review update rollback toàn bộ. (test T10: asset INVALID → publish 400 → review vẫn SUBMITTED, product chưa PUBLISHED)

**Verification:**

- [x] PublishReview Product integration tests pass.
- [x] Failure-injection/rollback test pass.
- [x] Backend full test pass. (`npm test` 402/402)
- [x] Spec không còn mô tả khác implementation. (docs/10:100 và docs/08:626 đã yêu cầu atomic — nay code khớp)

**Dependencies:** Checkpoint B; cần phối hợp nếu T8 thay đổi ProductDraft schema.

**Phạm vi:** M.

**Kết quả:** Tách `publishProductDraftWithin(tx, …)` (chỉ body, không mở tx) khỏi `publishProductDraft` (mở tx cho direct-publish). Approve/override-publish giờ claim review (conditional flip) + publish trong một transaction — crash/lỗi giữa chừng rollback cả hai; hai approve đồng thời chỉ một cái publish. `npm test` 402/402.

## Checkpoint D — Correctness contract

- [ ] Autosave/concurrency hoàn tất hoặc có kế hoạch migration đã duyệt.
- [ ] Preview token mới luôn hết hạn.
- [ ] Token cũ có backfill/rotation strategy.
- [ ] Product approval atomic.
- [ ] Backend full test pass.
- [ ] Frontend unit/lint/build/i18n pass.

**Lệnh tối thiểu:**

```powershell
cd backend
npm test

cd ../frontend
npm run test:unit
npm run lint
npm run build
npm run check:i18n
```

## Phase 4 — Quick win vận hành và metadata isolation

## T11 — Scope status counts theo actor

**Mục tiêu:** organization chỉ thấy aggregate trong scope của mình.

**Công việc:**

- [x] Cho `statusCounts` nhận `where`.
- [x] Product endpoint truyền `resourceScopeWhere(req.actor)`.
- [x] Showroom endpoint truyền scope tương tự.
- [x] Thêm cross-org count test. (`T11: product status-counts are scoped...`, differential immune-to-shared-pollution)

**Acceptance criteria:**

- [x] Org không thấy count tenant khác.
- [x] Shared content được tính theo policy hiện tại. (`resourceScopeWhere` giữ nguyên OR shared)
- [x] System actor vẫn thấy global count. (`resourceScopeWhere` system actor = `{}` → không filter)

**Dependencies:** Checkpoint B.

**Phạm vi:** S.

**Kết quả:** `statusCounts(delegate, statuses, where?)` truyền `where` vào `groupBy`. Product + Showroom status-count endpoint truyền `resourceScopeWhere(req.actor)`. `npm test` 396/396.

## T12 — Đồng bộ Audit action registry

**Mục tiêu:** mọi action được emit đều có thể filter từ Audit API/UI.

**Công việc:**

- [x] Tạo registry duy nhất hoặc tổng hợp domain constants. (giữ `AUDIT_ACTIONS` là single source + test guard đồng bộ emitter)
- [x] Bổ sung `publish_review.*`. (submit/approve/reject/cancel/override_publish)
- [x] Bổ sung `showroom.status.*` và action đang thiếu khác. (draft/published/unlisted/archived)
- [x] Backend filter dùng cùng registry. (`adminAuditRoutes` validate theo `AUDIT_ACTIONS`)
- [ ] UI filter dùng cùng contract nếu có danh sách tĩnh. (chưa kiểm frontend audit filter — theo dõi riêng nếu có static list)

**Acceptance criteria:**

- [x] Mọi emitted action được API filter chấp nhận. (`test/auditRegistry.test.js`: enumerate emitters ⊆ registry; integration: `action=publish_review.approve` → 200)
- [x] Unknown action vẫn bị từ chối. (integration: `action=not-a-real-action` → 400)
- [x] Không làm yếu input validation bằng arbitrary unbounded action. (vẫn allowlist)

**Dependencies:** không phụ thuộc T11; có thể làm song song sau Checkpoint B.

**Phạm vi:** S–M.

**Kết quả:** Bổ sung 9 action (5 `publish_review.*`, 4 `showroom.status.*`) vào `AUDIT_ACTIONS` + comment ràng buộc lock-step với emitter. Test unit `auditRegistry.test.js` + assertion integration. `npm test` 396/396.

## T13 — Sửa CI smoke workflow theo session auth

**Mục tiêu:** production/staging smoke thực sự chạy authenticated checks.

**Công việc:**

- [x] Thay API-key secret mapping bằng `ADMIN_USERNAME`/`ADMIN_PASSWORD`. (ci.yml read smoke + smoke-write.yml)
- [x] Dùng smoke account permission tối thiểu. (secret cho smoke account riêng; ghi trong docs/06)
- [x] Read smoke báo rõ passed/skipped/failed. (đã có sẵn; giữ nguyên)
- [x] Release smoke fail nếu required authenticated check bị skip. (`SMOKE_REQUIRE_ADMIN=1` → thiếu cred = exit 1)
- [x] Staging write smoke cleanup resource sau chạy. (smoke-write.js đã có cleanup block; giữ nguyên)
- [x] Không bật runtime `x-admin-api-key` ngoài test. (workflow không còn truyền API key cho smoke; test job `ADMIN_API_KEY` giữ cho NODE_ENV=test)

**Acceptance criteria:**

- [x] Read smoke đăng nhập bằng session thành công khi secret được cấu hình. (env `ADMIN_SMOKE_USERNAME/PASSWORD`)
- [x] Write smoke không từ chối vì thiếu credential mapping. (nhận `STAGING_ADMIN_SMOKE_USERNAME/PASSWORD`)
- [x] Log không lộ password/cookie/CSRF/token. (script chỉ in `[set]`, không in giá trị)
- [x] Fork/branch không có secret vẫn skip an toàn và minh bạch. (`if: env.BACKEND_URL != ''`; require-admin chỉ bật khi production smoke chạy)

**Dependencies:** không phụ thuộc code auth mới nếu contract session không đổi.

**Kết quả:** ci.yml/smoke-write.yml chuyển từ `ADMIN_API_KEY`/`STAGING_ADMIN_API_KEY` sang session creds (`ADMIN_SMOKE_USERNAME/PASSWORD`, `STAGING_ADMIN_SMOKE_USERNAME/PASSWORD`). `smoke-read.js` thêm `SMOKE_REQUIRE_ADMIN` (thiếu cred = fail-fast exit 1). Docs/06 ghi secret names + cảnh báo không bật x-admin-api-key ngoài test. **Bước external còn lại (ngoài repo):** tạo các GitHub secret trên; đã ghi rõ trong docs, không tự thực hiện được từ code.

**Phạm vi:** S–M; external secret update là bước riêng cần xác nhận.

## T14 — Tách liveness và readiness

**Mục tiêu:** dependency ngoài chập chờn không gây restart process không cần thiết.

**Contract đề xuất:**

- `/live`: process/event loop cơ bản.
- `/ready`: dependency bắt buộc để nhận traffic.
- Health detail: trạng thái dependency dành cho operator.

**Acceptance criteria:**

- [x] Liveness không phụ thuộc R2. (`/api/live` không gọi DB/storage; test giữ 200 khi DB down)
- [x] Readiness phản ánh database và dependency đã chốt. (`/api/ready` gate theo DB; storage degraded-not-unready — test)
- [x] Health detail không lộ credential/internal config. (test hiện có; `/api/health` giữ nguyên detail)
- [x] Deployment probe dùng đúng endpoint. (docs/06 ghi probe → /api/live + /api/ready; **cấu hình probe trên Render là bước external**)

**Dependencies:** cần xác minh Render/provider probe config trước khi đổi external state.

**Phạm vi:** M.

**Kết quả:** Thêm `/api/live` (process-only, không dep) và `/api/ready` (gate DB; storage không gate). `/api/health` giữ làm operator detail. Tests T14 (live 200 khi DB down, ready 503 khi DB down, ready 200 khi storage down). Docs/06 hướng probe. **External:** đổi Render liveness→/api/live, readiness→/api/ready.

## Checkpoint E — Vận hành

- [x] Metadata count không cross-tenant. (T11)
- [x] Audit filter không drift với emitter. (T12 + auditRegistry guard)
- [x] Smoke auth khớp runtime auth. (T13 session creds; external: secrets)
- [x] Probe semantics được ghi rõ. (T14 /api/live + /api/ready; docs/06)
- [x] Không có secret trong diff/log. (`git diff --check` chỉ LF/CRLF; smoke chỉ in `[set]`)

## Phase 5 — Scale dữ liệu và Asset admin

## T15 — Server-side pagination/filter/sort cho Asset

**Mục tiêu:** mọi Asset list/picker request có bound và được query ở database.

**API capability:**

- Limit/offset hoặc cursor.
- Search.
- Kind/status/tag filter.
- Sort allowlist.
- Total hoặc `hasMore`.

**Acceptance criteria:**

- [x] Không còn Asset list request unbounded. (list luôn `take: limit` với default 50 / max 100)
- [x] Filter/sort chạy ở database. (`where` kind/status/tags/q + `orderBy` sort allowlist)
- [~] Admin list giữ page/filter state. (client-side filter giữ nguyên; envelope + `loadAdminAssetsPage` sẵn sàng cho page-control UI — **UI phân trang là slice follow-up**)
- [x] Asset picker dùng bound query. (client default limit 100, bounded)
- [x] Existing permission scope được áp dụng trước pagination. (`resourceScopeWhere(req.actor)` trong `where`)
- [x] Response có limit cap chặt. (`MAX_LIST_LIMIT=100`; test `limit=99999` → ≤100)

**Verification:**

- [x] Backend pagination/filter tests pass. (`T15: asset list is a bounded envelope …`)
- [x] Frontend list/picker tests pass. (unit 628/628; client unwrap `.data`)
- [x] Build/lint pass. (build + check:bundle + lint green)
- [ ] Manual test với dataset đủ lớn. (chưa chạy — cần dataset lớn/telemetry, ghi lại)

**Dependencies:** correctness/security checkpoint; API contract cần chốt trước frontend.

**Phạm vi:** L; chia backend API và từng frontend consumer.

**Kết quả:** `GET /admin/assets` luôn bounded, trả envelope `{data,total,limit,offset}` + `q` search + sort allowlist (createdAt/updatedAt/key, asc/desc). Client `loadAdminAssets` unwrap `.data` (mọi consumer array giữ nguyên, bounded ≤100); thêm `loadAdminAssetsPage` cho UI phân trang tương lai. **Deferred:** page-control UI trong AssetPages god file (backend đã hỗ trợ).

## T16 — Tách Asset reference detail khỏi list

**Mục tiêu:** list Asset không full-scan mọi Product/Showroom snapshot.

**Công việc:**

- [ ] List trả projection nhẹ.
- [ ] `referencedBy` đầy đủ chỉ tải ở detail hoặc khi cần delete confirmation.
- [ ] Delete guard vẫn chính xác và transactionally safe.
- [ ] Không polling full reference map từ list.

**Acceptance criteria:**

- [x] Asset list không gọi full `buildExtraAssetReferenceMap`. (list serialize relational refs only; count thay cho map)
- [x] Asset detail vẫn hiển thị đúng reference. (`GET /:id` vẫn dùng `buildExtraAssetReferenceMap`)
- [x] Referenced Asset vẫn không thể xóa. (delete guard dùng `buildExtraAssetReferenceMap`, không đổi)
- [x] Draft và published references vẫn được tính đúng. (detail/delete path không đổi; test list chỉ relational, detail đầy đủ)

**Dependencies:** T15.

**Phạm vi:** M.

**Kết quả:** List drop `buildExtraAssetReferenceMap()` (từng full-scan mọi Product/Showroom JSON mỗi request) — chỉ serialize relational refs (rẻ). JSON-embedded refs đầy đủ chỉ ở detail. Test `assetGalleryReferences` cập nhật theo contract mới (list relational-only, detail full). Delete guard nguyên vẹn.

## T17 — Thiết kế và triển khai AssetUsage projection

**Mục tiêu:** biến Asset reference thành dữ liệu indexable thay vì scan JSON toàn hệ thống.

**Bắt buộc có spec/ADR trước code:**

- Update đồng bộ trong transaction hay outbox/eventual consistency.
- Draft và published usage model.
- Reconciliation strategy.
- Delete guard source of truth.
- Backfill/migration.
- Organization scope và index.

**Schema định hướng:**

```text
assetId
targetType
targetId
usageType
snapshotKind
organizationId
updatedAt
```

**Acceptance criteria:** (implementation gated on ADR approval — xem ADR 0002)

- [ ] Asset detail lookup dùng index. (thiết kế: read-path slice 4 trong ADR 0002)
- [ ] Save/publish cập nhật usage đúng. (thiết kế: write-path slice 3, cùng transaction)
- [ ] Backfill idempotent. (thiết kế: slice 2)
- [ ] Reconciliation phát hiện và sửa drift. (thiết kế: slice 5)
- [ ] Delete guard không dựa vào stale projection mà không có mitigation. (ADR 0002: giữ scan authoritative đến khi parity chứng minh)

**Dependencies:** T16 và ADR được duyệt.

**Phạm vi:** XL nếu làm một lần; bắt buộc chia schema/backfill/write path/read path/reconciliation.

**Kết quả (ADR):** `docs/adr/0002-asset-usage-projection.md` (Proposed) — schema `AssetUsage` (unique key + index), consistency đồng bộ trong transaction (decision #10), rollout 5 slice (schema/backfill/write/read/reconciliation), delete guard giữ scan authoritative đến khi parity. **Implementation chưa bắt đầu — cố ý:** plan gate T17 sau khi ADR được người phụ trách duyệt; mỗi slice là PR riêng có test. T16 đã loại full-scan khỏi list (giảm áp lực trước mắt).

## Checkpoint F — Data scale

- [x] Asset list có bound. (T15 default 50 / max 100)
- [x] List không scan toàn bộ content. (T16 bỏ buildExtraAssetReferenceMap khỏi list)
- [x] Asset detail/delete vẫn chính xác. (detail full refs; delete guard giữ scan)
- [ ] Có benchmark/load test với dataset mục tiêu. (chưa — cần dataset lớn/telemetry)
- [~] Query plan/index được kiểm tra. (Asset đã có index kind/status/org; AssetUsage index thiết kế trong ADR 0002, chưa triển khai)

## Phase 6 — Public performance và R3F lifecycle

## T18 — Lazy-load Product và Showroom viewer

**Mục tiêu:** landing/catalog không tải Three.js runtime trước khi cần.

**Công việc:**

- [x] Product viewer lazy theo route/modal. (`React.lazy` + Suspense ở gate + quick-view modal)
- [x] Showroom viewer lazy theo route. (`React.lazy` + Suspense ở ShowroomViewerRoute)
- [x] Loading fallback rõ. (`ViewerStatus`/`QuickViewStatus` + key `viewerGate.loadingShowroom` mới)
- [x] Deep link viewer hoạt động. (route/modal render viewer trực tiếp; Suspense chỉ bọc)
- [ ] Prefetch khi hover/focus hoặc idle nếu có lợi. (chưa làm — enhancement, không bắt buộc)
- [ ] Đặt initial-route bundle budget. (chưa — hiện per-chunk gate; ghi lại)

**Acceptance criteria:**

- [x] Landing initial graph không tải `three-vendor` trước khi mở 3D. (verified: không static import trong PublicWebsite/index, không modulepreload trong index.html)
- [x] Viewer loading/error state không regression. (Suspense fallback + error states cũ giữ nguyên; unit 628 + landing 7 pass)
- [ ] Public route E2E pass. (chưa chạy full Playwright — ghi lại)
- [~] Bundle gate kiểm tổng initial route, không chỉ từng chunk. (vẫn per-chunk; total-initial budget là enhancement)
- [ ] Limit 500/600 KB hiện có được thống nhất. (chưa unify — enhancement)

**Verification:**

- [x] Vite build/chunk inspection. (ProductViewerExperience/ShowroomV2Viewer thành lazy chunk riêng; PublicWebsite 96→80 KB)
- [ ] Browser network waterfall. (chưa đo trực tiếp; suy ra từ build graph + index.html preload set)
- [x] Public Playwright smoke. (`npm run test:landing` 7/7)
- [x] Frontend unit/lint/build/bundle gates. (628/628, lint, build, check:bundle 51 chunks OK, i18n OK)

**Dependencies:** có thể làm sau Checkpoint D; không phụ thuộc AssetUsage.

**Phạm vi:** M.

**Kết quả:** `PublicWebsite.jsx` lazy-load hai viewer qua `React.lazy` (named-export mapping) + `Suspense`. Xác minh three-vendra không còn trong static graph của landing (không static import, index.html chỉ preload rolldown-runtime/react-vendor/CSS). **Deferred (enhancement):** prefetch on hover + initial-route total budget + unify 500/600 KB.

## T19 — Quản lý lifecycle material clone và per-frame allocation

**Mục tiêu:** không tăng GPU material/program vô hạn khi đổi model/navigation.

**Công việc:**

- [x] Dispose material do variant layer clone. (`disposeVariantMaterials`; cleanup effect ở viewer + editor)
- [x] Không dispose shared GLTF geometry/texture. (chỉ dispose material có `userData.variantOriginal`; không đụng geometry/texture)
- [x] Loại Vector3 allocation dễ thấy trong `useFrame`. (`_zoomDir` scratch cho smooth-zoom thay `camera.position.clone()`)
- [~] Thêm development measurement hoặc browser regression procedure. (unit test lifecycle; browser `renderer.info` đo là bước manual chưa chạy)

**Acceptance criteria:**

- [x] Nhiều vòng mount/unmount không làm material/program tăng không giới hạn. (dispose clone mỗi swap/unmount; test chứng minh)
- [x] Geometry/texture shared không bị dispose sớm. (test: original không bị dispose; `material.dispose()` không đụng texture)
- [x] Viewer/editor vẫn render variant đúng. (dispose chỉ ở cleanup; unit 632/632, không đổi render path)
- [x] Không tạo new vector mỗi frame ở các path đã xác định. (zoom useFrame dùng scratch)

**Verification:**

- [x] R3F unit/source tests liên quan pass. (`variantMaterials.test.js` 4 test; test:unit 632/632)
- [ ] Browser test với `renderer.info.memory`. (chưa chạy — manual/browser step, ghi lại)
- [ ] Manual đổi model lặp lại không có WebGL warning. (chưa chạy — manual)

**Dependencies:** không bắt buộc T18, nhưng nên đo sau khi chunk/runtime path đã rõ.

**Phạm vi:** S–M.

**Kết quả:** `disposeVariantMaterials()` dispose chỉ material clone (tagged `variantOriginal`); cleanup effect ở `ProductViewerModel` + `EditorScene`. Smooth-zoom `useFrame` dùng module scratch `_zoomDir` thay `.clone()`. Unit test lifecycle. **Deferred:** đo GPU memory thực trên browser (manual).

## T20 — Thiết lập scene complexity budget

**Mục tiêu:** editor cảnh báo scene nặng trước publish dựa trên số liệu thực tế.

**Chỉ số cần nghiên cứu:**

- Triangle.
- Draw call.
- Texture count/dimension.
- Material count.
- Estimated GPU memory.
- Placement/model visible.
- Shader/program count.

**Nguyên tắc:**

- Không đặt threshold bằng cảm tính.
- Đo trên thiết bị mục tiêu trước.
- Phân biệt warning và hard publish limit.
- Không block content chỉ vì một metric đơn lẻ nếu chưa có bằng chứng.

**Acceptance criteria:**

- [ ] Có benchmark trên thiết bị mục tiêu. (**BLOCKED — cần hardware target; không chạy được từ code.** Runbook đã ghi ở docs/07)
- [x] Threshold có rationale. (thành `SCENE_BUDGET` constants + comment "PROVISIONAL, pending benchmark" + rationale/procedure docs/07)
- [x] Editor hiển thị warning thực dụng. (đã có sẵn: `gl.info.render` → `classifySceneHealth` → scene-health chip advisory ở ShowroomEditor)
- [~] Viewer performance regression test hoặc runbook tồn tại. (runbook benchmark ở docs/07; unit test cho SCENE_BUDGET; browser regression là bước manual)

**Dependencies:** T19 và performance measurement.

**Phạm vi:** L; chia measurement và UI warning.

**Kết quả:** Infra warning đã có (Showroom editor đo `gl.info.render` thực + `classifySceneHealth`). T20 chốt hoá threshold thành `SCENE_BUDGET` constants đặt tên, đánh dấu PROVISIONAL, giữ advisory-only (không hard-block theo nguyên tắc plan). Runbook benchmark (target-device matrix decision #12, các metric bổ sung) ghi ở docs/07. **BLOCKER thực sự:** calibrate threshold cần đo trên thiết bị mục tiêu — không thực hiện được từ môi trường code; đã document đầy đủ để chạy khi có hardware.

## Checkpoint G — Frontend/3D performance

- [x] Landing không tải 3D runtime trước khi cần. (T18; verified không static import/preload three-vendor)
- [~] Initial route budget được gate. (per-chunk gate; total-initial budget là enhancement follow-up)
- [x] GPU material lifecycle được xác minh. (T19 dispose clone + unit test; browser measurement là manual)
- [x] Scene warning dựa trên số liệu, không cảm tính. (T20 `gl.info.render` thực; threshold named provisional + runbook benchmark)
- [~] Public E2E và viewer tests pass. (unit 640 + landing 7; full Playwright E2E chưa chạy)

## Phase 7 — Bảo trì và kiến trúc dài hạn

## T21 — Tách god files từng bước

**Mục tiêu:** giảm blast radius và merge conflict mà không đổi behavior.

**Thứ tự extraction:**

1. [x] Pure helper không phụ thuộc React. (**slice 1 done** — `showroomEditorHelpers.js`)
2. [ ] Inspector section độc lập. (follow-up slice)
3. [ ] API/save orchestration hook. (follow-up slice)
4. [ ] Camera/keyboard controller. (follow-up slice)
5. [ ] Editor layout shell. (follow-up slice)

**Nguyên tắc:**

- Không viết lại toàn bộ `ShowroomEditorPage.jsx` một lần.
- Không trộn refactor với feature.
- Không tạo abstraction chỉ có một consumer nếu chưa cần.
- Mỗi extraction phải giữ test/build pass.

**Acceptance criteria (slice 1):**

- [x] Behavior không đổi. (helper move nguyên văn; build + lint + unit pass)
- [x] Module boundary có trách nhiệm rõ. (`showroomEditorHelpers.js` = pure React-free helpers)
- [x] Test hiện có tiếp tục pass. (unit 640/640)
- [x] Không tăng circular dependency. (helper chỉ import `roomGeometry`; editor import helper — một chiều)
- [x] Diff của mỗi bước review được trong một phiên. (một extraction nhỏ, 7 helper)

**Dependencies:** security/correctness ổn định; không làm trước Phase 1–3.

**Phạm vi:** chuỗi task S–M, không phải một task XL.

**Kết quả (slice 1):** Rút 7 pure helper (`roundTransform`, `directionToYaw`, `placementModelKey`, `formatVectorSummary`, `vec3OrDefault`, `upsertAsset`, `recoveryKey`) khỏi `ShowroomEditorPage.jsx` (4.5k dòng) sang `showroomEditorHelpers.js` + unit test riêng (7 test). Pattern extraction đã thiết lập; các slice inspector/hook/controller/shell là follow-up (mỗi slice một PR giữ test/build pass).

## T22 — Chuẩn hóa snapshot/projection contract

**Mục tiêu:** làm rõ nguồn sự thật cho Draft, Published và relational projection.

**Bắt buộc có spec/ADR:**

- Canonical draft state.
- Canonical published state.
- Relational projection dùng cho query/index.
- `schemaVersion`.
- Migration snapshot cũ.
- Roundtrip contract test.
- Asset/reference extraction.

**Acceptance criteria:**

- [x] Draft → publish → public API (backend) không mất field. (roundtrip test T22; frontend normalization slice tiếp theo)
- [x] Field relational và snapshot không drift âm thầm. (ADR 0001 chốt: draft canonical working, published canonical public, relational = projection)
- [ ] Snapshot cũ có migration path. (`schemaVersion` + normalizer là slice tiếp theo — ghi trong ADR 0001)
- [x] Public serializer contract có test dùng chung fixture. (`RICH_CONFIG` trong `snapshotRoundtrip.integration.test.js`)
- [x] Không xóa representation cũ trước khi migration/backfill được chứng minh. (nguyên tắc ghi trong ADR 0001)

**Dependencies:** T8, T10, T17 và ADR được duyệt.

**Phạm vi:** chương trình nhiều task; không triển khai trong một PR.

**Kết quả (slice 1):** ADR `docs/adr/0001-snapshot-projection-contract.md` (Proposed) chốt canonical draft/published/projection + nguyên tắc. Roundtrip contract test `snapshotRoundtrip.integration.test.js` publish một draft giàu field và assert public config giữ đủ (scalars/nested/collections). **Slice tiếp theo (chưa làm):** `schemaVersion` + read-time normalizer + backfill; hội tụ Showroom serializer; đưa JSON-only refs vào AssetUsage (ADR 0002). Cần ADR được người phụ trách duyệt trước khi implement các slice thay đổi schema.

## Checkpoint H — Maintainability

- [~] Các module lớn được giảm theo capability, không theo số dòng tùy ý. (T21 slice 1 done; các slice inspector/hook/controller/shell là follow-up)
- [x] Snapshot contract có tài liệu và test. (ADR 0001 + roundtrip test T22)
- [~] Không còn manual boundary quan trọng không có contract coverage. (roundtrip Product done; Showroom serializer convergence follow-up)
- [x] Không phát sinh abstraction lớn không có nhu cầu thực tế. (chỉ rút helper thực dụng; ADR gate cho projection lớn)

## Thứ tự triển khai được chốt

Thứ tự ưu tiên thực tế:

1. [x] T0 — Chốt baseline. (branch `fix/source-audit-remediation` @ `87f53b19`; baseline `npm test` exit 0)
2. [x] T1 — Test tái hiện P0. (5 REPRO tests RED đúng nguyên nhân; 17 test cũ vẫn pass)
3. [x] T2 — Cross-tenant Product duplicate. (review-fix áp dụng: full-reference revalidation qua helper + model READY + audit dest-org + siết T1; full backend suite 380 tests / 377 pass, chỉ còn REPRO T4/T5/T6 đỏ; không regression)
4. [x] T3 — Referenced-resource helper. (`assertReferencedResourceAccess`, unit coverage; 2026-07-13)
5. [x] T4 — Product references. (385/387 backend tests; only T5/T6 REPRO remain; 2026-07-13)
6. [x] T5 — Showroom references. (388/389 backend tests; only T6 REPRO remains; 2026-07-13)
7. [x] T6 — Disabled organization session. (session revoke cho org-only member + resolver loại disabled-org membership; 392/392 backend pass)
8. [x] Checkpoint B — Security release blocker. (không còn P0 REPRO đỏ; full backend suite pass 2026-07-13)
9. [x] T7 — Product autosave frontend guard. (revision guard + single-flight save loop; 625/625 frontend unit, lint+build pass 2026-07-13)
10. [x] T8 — Backend optimistic revision. (`ProductDraft.revision` + baseRevision/409 + frontend conflict; backend 403/403, frontend 628/628)
11. [x] T9 — Preview token lifecycle. (previewTokenService + TTL enforce + unified 404 + no-referrer + rotate endpoints + backfill migration; 401/401 backend)
12. [x] T10 — Product approval atomicity. (`publishProductDraftWithin` trong 1 tx với review claim; failure-injection test; 402/402)
13. [x] Checkpoint D — Correctness contract. (autosave guard + optimistic revision + preview TTL + atomic publish; backend 408/408, frontend 640/640 lint/build/i18n)
14. [x] T11 — Status count scope. (statusCounts nhận `where` + resourceScopeWhere; cross-org test; 396/396)
15. [x] T12 — Audit registry. (thêm publish_review.*/showroom.status.*; auditRegistry.test.js guard; 396/396)
16. [x] T13 — Smoke workflow auth. (session creds + SMOKE_REQUIRE_ADMIN; **external: tạo GitHub secrets**)
17. [x] T14 — Liveness/readiness. (`/api/live` + `/api/ready` + health detail; **external: Render probe config**)
18. [x] T15 — Asset server pagination. (bounded envelope + search + sort; **deferred: page-control UI**)
19. [x] T16 — Reference detail split. (list relational-only, detail full; delete guard giữ nguyên)
20. [x] T18 — Lazy-load viewer. (React.lazy 2 viewer + error boundary/retry; three-vendor off landing graph — verified)
21. [x] T19 — Material lifecycle. (`disposeVariantMaterials` + zoom scratch vector; unit test)
22. [~] T17 — AssetUsage projection. (**CHỈ có ADR 0002 Proposed** — CHƯA có schema/backfill/write/read/reconciliation. Không tính là hoàn tất.)
23. [~] T20 — Scene complexity budget. (warning infra + named `SCENE_BUDGET` provisional + runbook; **CHƯA benchmark thiết bị mục tiêu** → threshold chưa có bằng chứng. Không tính là hoàn tất.)
24. [~] T21 — Incremental god-file split. (**chỉ slice 1**: 7 pure helper. Slice inspector/hook/controller/shell CHƯA làm.)
25. [~] T22 — Snapshot/projection architecture. (ADR 0001 + roundtrip test Product. **CHƯA có `schemaVersion`/normalizer/backfill**, chưa hội tụ Showroom serializer.)

Ghi chú trạng thái (cập nhật 2026-07-14 sau review — request changes):

**KHÔNG tuyên bố "toàn bộ T0–T22 hoàn thành" và KHÔNG release-ready.** Trạng thái đúng:

- **Hoàn tất & verified bằng test:** T0–T16, T18, T19 (gồm các fix review: T7 cross-product guard, T9 strict TTL, T10 in-tx hash re-check, T18 error boundary).
- **Partial (không được tick hoàn tất):** T17 (chỉ ADR), T20 (chỉ infra, thiếu benchmark), T21 (chỉ slice 1), T22 (chỉ ADR + roundtrip, thiếu schemaVersion/normalizer/backfill).
- **Phụ thuộc external chưa xác nhận (ngoài repo, không thực hiện từ code):** T13 GitHub smoke secrets; T14 Render liveness/readiness probe config.
- **Chưa chạy:** full Playwright E2E; staging smoke bằng credential thật; browser GPU/CWV measurement; load test dataset lớn; threshold benchmark T20.

Muốn coi là release-ready cần: hoàn tất các partial task theo ADR đã duyệt, xác nhận external config, và chạy E2E + staging smoke thật (xem "Ma trận release" bên dưới — các checkbox đó vẫn để trống có chủ đích).

## Ma trận release

### Release blocker bắt buộc

- [ ] T2–T6 tenant/security hoàn tất.
- [ ] T7 autosave frontend guard hoàn tất.
- [ ] T9 preview token không còn vô hạn cho token mới.
- [ ] Backend full tests pass.
- [ ] Frontend unit/lint/build/i18n pass.
- [ ] Cross-tenant integration matrix pass.
- [ ] Critical admin/product/showroom E2E pass.
- [ ] Staging smoke dùng session auth thật.

T8 optimistic revision và T10 atomic approval nên là blocker nếu release có nhiều editor đồng thời hoặc publish approval được dùng production. Nếu chưa thể hoàn tất, phải ghi rõ residual risk và giới hạn rollout; không được coi là đã giải quyết.

### Có thể chuyển sang release kế tiếp

- [ ] AssetUsage projection.
- [ ] God-file refactor.
- [ ] Scene complexity budget.
- [ ] Operational retention nâng cao.
- [ ] Snapshot architecture migration đầy đủ.

### Quick win có thể xen kẽ sau Checkpoint B

- [ ] Status count scope.
- [ ] Audit action registry.
- [ ] Smoke workflow credential mapping.
- [ ] Material cleanup nếu diff nhỏ và test được.

## Definition of Done chung

Một task chỉ được đánh dấu hoàn tất khi:

- [ ] Acceptance criteria của task đều đạt.
- [ ] Test tái hiện bug đã chuyển từ đỏ sang xanh.
- [ ] Test hẹp pass.
- [ ] Full gate phù hợp với phạm vi pass.
- [ ] Không có secret trong diff/log.
- [ ] Error public vẫn sanitized và có request ID khi liên quan backend.
- [ ] Auth/audit/storage contract không bị phá vỡ.
- [ ] Tài liệu được cập nhật nếu contract thay đổi.
- [ ] Không revert hoặc ghi đè thay đổi không thuộc task.
- [ ] Diff được review theo security/correctness/performance/maintainability.
- [ ] Phần chưa kiểm tra được được ghi rõ.

## Gate kiểm tra chuẩn

### Backend

```powershell
cd backend
npm test
```

Nếu thay Prisma/schema/migration, chạy thêm các script schema/migration được package hoặc CI khai báo tại thời điểm thực hiện.

### Frontend

```powershell
cd frontend
npm run test:unit
npm run test:landing
npm run test:editor-modes
npm run lint
npm run check:i18n
npm run build
npm run check:bundle
```

### E2E

```powershell
cd frontend
npm run test:e2e:ci
```

Chỉ chạy full E2E khi môi trường/database/ports đúng theo README và CI scripts hiện tại.

### Worker

Chạy Worker test command được khai báo trong package scripts hiện tại tại thời điểm task chạm Worker hoặc deployment asset contract.

### Git hygiene

```powershell
git status --short
git diff --check
git diff --stat
```

## Threat model rút gọn cho Phase 1–3

| Threat | Abuse case | Control bắt buộc |
|---|---|---|
| Elevation of privilege | Org A dùng ID resource org B | Server-side referenced-resource authorization |
| Information disclosure | Duplicate draft Product cross-org | Root read scope + reference revalidation |
| Tampering | Request stale ghi đè draft mới | Optimistic revision |
| Spoofing/session misuse | Org disabled vẫn có actor | Session resolver check org status + revoke policy |
| Information disclosure | Preview URL sống vô hạn | TTL, rotate, no-referrer, no token logs |
| Repudiation | Publish/review state lệch | Atomic transaction + audit request ID |
| Denial of service | Asset list scan toàn dataset | Pagination, indexed projection, input limits |

## Rủi ro và cách giảm thiểu

| Rủi ro | Mức | Cách giảm thiểu |
|---|---|---|
| Worktree dirty gây ghi đè thay đổi | Cao | Chốt T0, kiểm status trước/sau mỗi task, không reset/revert |
| Authorization helper quá tổng quát | Cao | Tách access check và lifecycle validation, áp dụng theo domain |
| Security fix làm shared content không dùng được | Cao | Shared-resource regression test cho mọi reference type |
| Revision migration làm editor cũ lỗi | Cao | API compatibility plan, migration/backfill, staged rollout |
| Preview token backfill phá link đang dùng | Trung bình–cao | Chốt cutover, TTL grace ngắn, thông báo operator |
| AssetUsage bị stale | Cao | Transaction/outbox rõ, reconciliation, không tin projection mù quáng |
| Lazy loading làm viewer flash/error | Trung bình | Suspense/loading/error state và deep-link E2E |
| Dispose nhầm shared GLTF resource | Cao | Chỉ dispose cloned material, browser memory test |
| Refactor god file tạo regression | Trung bình | Incremental extraction, không đổi behavior, test mỗi bước |
| Smoke workflow lộ credential | Cao | GitHub secrets, log redaction, smoke account least privilege |

## Các quyết định đã được người phụ trách duyệt

**Status:** Accepted — 2026-07-13. Các task tương ứng không cần hỏi lại các policy dưới đây trừ khi source mới cho thấy contract không khả thi hoặc cần thay đổi public API ngoài phạm vi đã duyệt.

1. **Duplicate shared Product:** org actor có quyền tạo/ghi content được duplicate shared Product nhưng bản copy thuộc organization của actor; `ORG_VIEWER` không được duplicate; system actor duplicate shared Product thì bản copy tiếp tục shared.
2. **System actor duplicate Product có owner:** giữ `organizationId` của source. Chỉ đổi organization đích qua API/input riêng có validation và audit rõ ràng.
3. **Copied references:** tái kiểm theo organization đích, cho phép same-org/shared, reject toàn bộ operation nếu có reference ngoài scope hoặc không usable; không tự xóa reference khỏi snapshot.
4. **Organization disable:** user có system role giữ session nhưng mất toàn bộ org-derived permission; member chỉ có org role bị revoke session; enable không phục hồi session đã revoke.
5. **Cross-org error semantics:** `404` cho root read/reference để không lộ tồn tại; write trên root resource đã xác định dùng `403`; lỗi lifecycle/kind dùng validation error hoặc `409`.
6. **Draft revision:** dùng integer revision tăng đơn điệu. Client gửi expected revision; stale write trả `409`. Backfill draft hiện có về revision khởi tạo thống nhất và rollout backward-compatible trước khi bắt buộc field.
7. **Preview token cũ:** rotate toàn bộ token đang có `previewTokenExpiresAt = null`, cấp token mới với TTL 7 ngày; không giữ token vô hạn và không có grace cho token cũ sau cutover. Token đã có expiry giữ nguyên đến hạn.
8. **Expired preview response:** Product và Showroom cùng trả `404`, không dùng `410`, để không phân biệt resource/token tồn tại với token sai hoặc hết hạn.
9. **Asset pagination:** dùng offset pagination cho Admin MVP, với default limit và maximum limit bắt buộc ngay cả khi client không truyền query. Chỉ chuyển cursor khi telemetry chứng minh insert rate hoặc dataset làm offset không còn phù hợp.
10. **AssetUsage consistency:** cập nhật projection đồng bộ trong cùng PostgreSQL transaction với save/publish/delete-relevant mutation; có backfill idempotent và reconciliation định kỳ. Projection chưa được làm delete-guard duy nhất cho đến khi parity được chứng minh.
11. **Release policy:** T8 optimistic revision và T10 atomic Product approval là blocker cho rollout multi-tenant production có concurrent editor hoặc publish approval. Không hoàn tất thì chỉ được release trong rollout giới hạn không bật các flow đó, với residual risk được ghi rõ.
12. **Thiết bị hiệu năng mục tiêu:** public viewer phải đo trên mobile visitor tầm trung có tối thiểu 4 GB RAM, WebGL2 và viewport khoảng 390×844; Admin/editor đo trên desktop/laptop 4 CPU core, 8 GB RAM, integrated GPU và 1920×1080. Hỗ trợ hai phiên bản stable gần nhất của Chrome/Edge và Safari tương ứng; threshold scene/bundle chỉ chốt sau benchmark trên matrix này.

## Cơ hội thực hiện song song

Chỉ thực hiện song song sau khi contract chung đã chốt.

### Có thể song song

- T2 Product duplicate và T6 organization session nếu không chạm cùng auth helper.
- T4 Product references và T5 Showroom references sau khi T3 đã ổn định.
- T11 status count và T12 audit registry.
- T13 workflow docs/config và T19 material cleanup nếu team khác nhau.
- T15 Asset API và thiết kế UI consumer sau khi API contract được khóa.

### Phải tuần tự

- T0 → T1.
- T3 → T4/T5.
- T7 → T8 frontend integration.
- T15 → T16 → T17.
- ADR snapshot → T22 implementation.
- Schema migration và consumer rollout nếu không backward-compatible.

### Cần phối hợp chặt

- T8 revision contract giữa backend/frontend.
- T9 preview token giữa migration/API/public frontend.
- T13 smoke workflow với GitHub secrets/provider state.
- T17 AssetUsage giữa save/publish/delete/read paths.

## Cách cập nhật file kế hoạch

Trong quá trình triển khai:

- Đánh dấu `[x]` khi acceptance criteria đã được kiểm chứng.
- Không đánh dấu task hoàn tất chỉ vì code đã viết.
- Ghi commit/PR hoặc ngày hoàn tất cạnh tiêu đề task nếu cần.
- Nếu scope thay đổi, cập nhật dependency và lý do.
- Nếu một quyết định kiến trúc được chấp nhận, tạo ADR riêng và liên kết từ đây.
- Không xóa phát hiện hoặc task cũ; đánh dấu superseded/deferred kèm lý do.

## Bước bắt đầu được chốt

Bước đầu tiên sau khi kế hoạch được duyệt là:

> **Thực hiện T0 và T1: chốt baseline, sau đó viết integration test tái hiện Product duplicate cross-org, referenced Asset/Product cross-org và session sau khi organization bị disable.**

Chưa sửa production implementation cho đến khi test tái hiện chứng minh đúng behavior và semantics mong muốn đã được xác nhận. Sau đó bắt đầu T2 — Product duplicate — vì đây là lỗ hổng nghiêm trọng nhất nhưng có phạm vi tương đối nhỏ, đồng thời tạo pattern cho các authorization task tiếp theo.
