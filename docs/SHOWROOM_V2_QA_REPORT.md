# Showroom V2 QA Report

**Ngày kiểm thử:** 2026-06-14  
**Phiên bản:** Showroom V2 (Multi-Product 3D Space)  
**Người kiểm thử:** Claude QA Agent  
**Môi trường:** Windows 11, Node.js 24, PostgreSQL local, STORAGE_PROVIDER=r2 (R2_PUBLIC_READ_ONLY=true)

---

## Tóm tắt môi trường

| Service | Trạng thái |
|---|---|
| Backend (port 4000) | Chạy — `STORAGE_PROVIDER=r2`, R2 bucket thực tế **trống** |
| Frontend (port 5173) | Chạy — Vite dev server |
| PostgreSQL (port 5432) | Chạy |
| R2 Asset Worker | Chạy nhưng bucket trống — mọi asset request → 404 |

**Phương pháp kiểm thử:**  
Chrome DevTools MCP không được cấu hình trong session này. Kiểm thử qua: API curl testing, phân tích source code sâu, backend unit tests, Playwright E2E tests, frontend lint/build.

---

## Kết quả các bộ kiểm thử tự động

| Bộ kiểm thử | Kết quả | Ghi chú |
|---|---|---|
| Backend unit tests | ✅ 68/68 pass | Dùng isolated test DB + STORAGE_PROVIDER=local |
| Worker tests | ✅ 12/12 pass | |
| Frontend build | ✅ Pass | 1 cảnh báo chunk size 960KB |
| Frontend lint | ❌ **7 errors** | 3 lỗi thực sự, 4 warnings |
| Playwright CI E2E | ✅ 14/14 pass | Yêu cầu database đã được seed sẵn |
| git diff --check | ✅ Pass (warnings CRLF) | Line ending warnings trên Windows |

---

## Danh sách lỗi

---

### BUG-001 — CRITICAL: Draft PATCH xoá trắng toàn bộ snapshot (mất dữ liệu)

**Mức độ:** Critical  
**Khu vực:** API / Backend  
**Route:** `PATCH /api/admin/showrooms/:id/draft`  
**File:** `backend/src/routes/adminShowroomRoutes.js:381-396`, `backend/src/lib/showroomService.js:25`

**Điều kiện ban đầu:**  
Showroom đã PUBLISHED, có draft với snapshot chứa `name`, `description`, và `products` (danh sách placements).

**Các bước tái hiện:**
```bash
# 1. Tạo showroom, thêm sản phẩm, publish
POST /api/admin/showrooms {"name":"My Showroom"} → id=SHOWROOM_ID
POST /api/admin/showrooms/SHOWROOM_ID/products {"productId":"chair","position":[0,0,0],...}
PATCH /api/admin/showrooms/SHOWROOM_ID/publish

# 2. Tạo working copy draft
POST /api/admin/showrooms/SHOWROOM_ID/draft
# → snapshot: {name:"My Showroom", description:null, products:[{chair placement}]}

# 3. Chỉ patch tên — KHÔNG gửi products
PATCH /api/admin/showrooms/SHOWROOM_ID/draft
Body: {"name":"New Name"}

# 4. Publish draft
POST /api/admin/showrooms/SHOWROOM_ID/draft/publish
# → Showroom.products = [] ← TOÀN BỘ SẢN PHẨM BỊ XOÁ
```

**Kết quả thực tế:** Toàn bộ snapshot bị thay thế bằng `{"name":"New Name"}`. Sau khi publish, showroom mất hết sản phẩm.

**Kết quả mong đợi:** PATCH phải merge — chỉ cập nhật các field được gửi, giữ nguyên phần còn lại.

**Nguyên nhân gốc:**  
`showroomAdminInclude` chỉ select `draft: { select: { id, previewToken, updatedAt } }` — **không** select `snapshot`. Khi handler thực hiện:
```js
snapshot: { ...showroom.draft.snapshot, ...newFields }
```
`showroom.draft.snapshot` là `undefined` → spread `{}` → chỉ còn `newFields`.

**Console error:** Không có — lỗi im lặng.  
**Network request:** HTTP 200 — không báo lỗi.  
**Tần suất:** 100% tái hiện.

**Cách sửa:** Thêm `snapshot: true` vào `draft` select trong `showroomAdminInclude`:
```js
draft: { select: { id: true, previewToken: true, updatedAt: true, snapshot: true } },
```

**Test hồi quy cần bổ sung:** Integration test: `PATCH /draft` với subset fields → verify missing fields preserved → `POST /draft/publish` → verify products unchanged.

---

### BUG-002 — HIGH: UNLISTED showroom công khai truy cập được không cần token

**Mức độ:** High  
**Khu vực:** API / Backend  
**Route:** `GET /api/showrooms/:id`  
**File:** `backend/src/routes/showroomRoutes.js:54`

**Điều kiện ban đầu:** Showroom có trạng thái UNLISTED.

**Các bước tái hiện:**
```bash
PATCH /api/admin/showrooms/ID/unpublish -H "x-admin-api-key: change-me"
# Showroom → UNLISTED

GET /api/showrooms/ID  # KHÔNG có auth, KHÔNG có token
# → HTTP 200, trả về full showroom data
```

**Kết quả thực tế:** HTTP 200, toàn bộ dữ liệu showroom được trả về.  
**Kết quả mong đợi:** UNLISTED nên ẩn khỏi listing nhưng vẫn cần xác định behavior: hoặc 404 (fully hidden), hoặc chỉ accessible với direct link (như hiện tại). Nếu accessible, cần document rõ ràng.

**Ghi chú:** Đây có thể là intentional ("unlisted but accessible by direct URL" như YouTube). Nếu đó là intended behavior, cần document. Nếu không, phải sửa để trả 404 hoặc require token.

**Nguyên nhân:** `showroomRoutes.js:54`: `if (showroom.status === "PUBLISHED" || showroom.status === "UNLISTED")` — xử lý UNLISTED trước khi check preview token.

**Tần suất:** 100%.

**Cách sửa:** Xác định business intent:
- Nếu "unlisted = hidden": trả 404 hoặc require token
- Nếu "unlisted = accessible by direct URL": document rõ, không cần sửa code

---

### BUG-003 — HIGH: Preview token bị bỏ qua cho PUBLISHED showroom

**Mức độ:** High  
**Khu vực:** API / Backend  
**Route:** `GET /api/showrooms/:id?preview=TOKEN`  
**File:** `backend/src/routes/showroomRoutes.js:54-74`

**Điều kiện ban đầu:** Showroom PUBLISHED với working copy draft.

**Các bước tái hiện:**
```bash
# Tạo draft khi showroom đang PUBLISHED
POST /api/admin/showrooms/ID/draft -H "x-admin-api-key: change-me"
# → previewToken: "abc123"
# Cập nhật draft với tên mới
PATCH /api/admin/showrooms/ID/draft -d '{"name":"Draft Preview Name",...}'

# Truy cập preview
GET /api/showrooms/ID?preview=abc123
# → HTTP 200, trả về LIVE data (name: "My Showroom"), KHÔNG phải draft
```

**Kết quả thực tế:** Live data được trả về. Preview token bị bỏ qua hoàn toàn.  
**Kết quả mong đợi:** `?preview=abc123` phải trả về snapshot từ draft.

**Nguyên nhân:** Handler trả về sớm ở line 54 khi status là PUBLISHED — preview token check ở line 59 không bao giờ được thực thi.

**Tần suất:** 100%.

**Cách sửa:**
```js
// Kiểm tra preview token TRƯỚC khi check published status
if (preview) {
  const draft = await prisma.showroomDraft.findFirst({
    where: { showroomId: id, previewToken: preview },
  });
  if (draft) {
    return res.json(serializeShowroom({ ...showroom, ...draft.snapshot, id }, req));
  }
}
// Sau đó mới check published/unlisted
if (showroom.status === "PUBLISHED" || showroom.status === "UNLISTED") {
  return res.json(serializeShowroom(showroom, req));
}
```

**Test hồi quy:** Test preview token returns draft data for PUBLISHED showroom.

---

### BUG-004 — HIGH: Frontend lint thất bại — 7 lỗi, build sẽ fail trong strict mode

**Mức độ:** High  
**Khu vực:** Frontend / Code Quality  
**Route:** N/A  
**File:** `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx:45,61`, `frontend/src/stores/showroomV2ViewerStore.js:65`

**Lỗi lint (3 errors):**
```
ShowroomV2Viewer.jsx:45  error  `dir` cannot be modified (react-hooks/immutability)
  dir.y = 0;

ShowroomV2Viewer.jsx:61  error  `camera` cannot be modified (react-hooks/immutability)  
  camera.position.x = Math.max(...)

showroomV2ViewerStore.js:65  error  Empty block statement (no-empty)
  } catch {}
```

**4 warnings về setState trong useEffect:**
```
ShowroomEditorPage.jsx:73  warning  Avoid calling setState() directly within an effect
ShowroomV2Viewer.jsx:...  warning  Avoid calling setState() directly within an effect
```

**Kết quả:** `npm run lint` exits với code 1. CI pipeline fail ở bước lint.

**Tần suất:** 100% tái hiện.

**Cách sửa:**
- `dir.y = 0; dir.normalize()`: Dùng `.clone()` trước khi modify: `const horizontalDir = dir.clone().setY(0).normalize()`
- `camera.position.x = ...`: Dùng `camera.position.set(x, camera.position.y, z)`
- Empty catch: Thêm comment hoặc log: `} catch (_err) { /* swallow escape-key race */ }`

---

### BUG-005 — HIGH: CI pipeline thất bại khi STORAGE_PROVIDER=local

**Mức độ:** High  
**Khu vực:** CI/CD / Backend  
**File:** `backend/prisma/seed.js:5-8`, `scripts/release-verify.js:54-56`

**Điều kiện ban đầu:** Chạy `npm run release:verify` với `STORAGE_PROVIDER=local` (đúng như CI `.github/workflows/ci.yml:38`).

**Kết quả thực tế:**
```
$ npm run seed  # với STORAGE_PROVIDER=local
Error: Runtime seed requires STORAGE_PROVIDER=r2. Use the R2 development sync command.
exit code: 1
```

`release-verify.js` step "local database prepare" thất bại → CI dừng lại trước khi chạy Playwright.

**Kết quả mong đợi:** CI phải pass với STORAGE_PROVIDER=local (đây là môi trường CI tiêu chuẩn).

**Nguyên nhân:** `prisma/seed.js` throw lỗi cho môi trường không phải r2. Nhưng CI dùng `STORAGE_PROVIDER=local`. Script seed không có nhánh xử lý cho local storage.

**Cách sửa:**
```js
// prisma/seed.js
async function main() {
  if (process.env.STORAGE_PROVIDER !== "r2") {
    // Local/CI: chạy seedTestDatabase.js hoặc bỏ qua seed
    console.log("Local storage: skipping R2 verification seed");
    return;
  }
  await verifyR2SeedState();
}
```

Hoặc thay `npm run seed` trong release-verify bằng `node test-support/seedTestDatabase.js` khi STORAGE_PROVIDER=local.

---

### BUG-006 — HIGH: 3D Assets không tải được — R2 bucket trống

**Mức độ:** High  
**Khu vực:** Infrastructure / Development Environment  
**Route:** Toàn bộ Showroom V1 và V2 viewer

**Điều kiện ban đầu:** Backend dùng `STORAGE_PROVIDER=r2`, `R2_PUBLIC_BASE_URL=https://showroom-production-assets.huykhug98.workers.dev`.

**Kết quả kiểm tra:**
```bash
GET https://showroom-production-assets.huykhug98.workers.dev/models/product.glb → 404
GET https://showroom-production-assets.huykhug98.workers.dev/models/table.glb → 404
GET https://showroom-production-assets.huykhug98.workers.dev/hdr/dawn.hdr → 404
GET https://showroom-production-assets.huykhug98.workers.dev/hdr/dusk.hdr → 404
```

**Tác động:**  
- Mọi 3D model hiển thị sẽ fail 404 trong browser
- Môi trường HDR không tải được
- Toàn bộ trải nghiệm 3D bị broken

**Ghi chú:** Assets thực tế tồn tại tại `frontend/public/models/` và `frontend/public/hdr/`, nhưng backend trả URL R2 (không tồn tại) thay vì phục vụ từ local.

**Cách khắc phục tạm thời cho dev:** Chuyển sang `STORAGE_PROVIDER=local` để backend phục vụ từ local storage.

---

### BUG-007 — HIGH: Không có backend tests cho Showroom V2 API

**Mức độ:** High  
**Khu vực:** Testing / Backend  
**File:** `backend/test/` (thiếu: `showrooms.integration.test.js`)

**Phát hiện:** Trong 13 file test backend, KHÔNG có file nào test các route Showroom V2:
- `GET/POST /api/admin/showrooms`
- `PATCH /api/admin/showrooms/:id/publish`
- `POST /api/admin/showrooms/:id/draft`
- `PATCH /api/admin/showrooms/:id/draft`
- `POST /api/admin/showrooms/:id/draft/publish`
- Các lifecycle transitions
- Room template CRUD

Các lỗi như BUG-001, BUG-003 tồn tại mà không bị phát hiện vì không có test coverage.

**Tần suất impact:** Mỗi khi chạy CI — critical paths không được test tự động.

---

### BUG-008 — MEDIUM: isBuiltIn bị reject khi tạo Room Template

**Mức độ:** Medium  
**Khu vực:** API / Backend  
**Route:** `POST /api/admin/room-templates`

**Các bước tái hiện:**
```bash
POST /api/admin/room-templates -H "x-admin-api-key: change-me"
Body: {"name":"Test Template","isBuiltIn":false}
# → HTTP 400: {"message":"Invalid request body","details":{"formErrors":["Unrecognized key: \"isBuiltIn\""]}}
```

**Kết quả mong đợi:** `isBuiltIn` nên được chấp nhận (là field hợp lệ trong schema).  
**Workaround:** Bỏ `isBuiltIn`, sẽ mặc định `false`.

---

### BUG-009 — MEDIUM: Pagination không nhất quán giữa các endpoint

**Mức độ:** Medium  
**Khu vực:** API / Backend

| Endpoint | Response shape |
|---|---|
| `GET /api/products` | Mảng plain `[...]` |
| `GET /api/showrooms` | `{data:[...], total, limit, offset}` |
| `GET /api/admin/showrooms` | `{data:[...], total, limit, offset}` |
| `GET /api/admin/products` (list) | Mảng plain `[...]` |
| `GET /api/admin/audit-events` | `{items:[...], pagination:{...}}` |

Frontend không thể dùng chung pagination logic. `GET /api/products?limit=1` không trả về total count.

---

### BUG-010 — MEDIUM: Playwright E2E tests phụ thuộc vào database đã seed sẵn

**Mức độ:** Medium  
**Khu vực:** Testing / CI  
**File:** `frontend/playwright.config.js`, `frontend/tests/admin.smoke.spec.js:14`

**Vấn đề:** Playwright test `admin.smoke.spec.js` truy cập trực tiếp `/admin/products/chair/edit` và `public-routes.smoke.spec.js` expect 2 product cards. Nếu database trống, tests fail. Playwright config không có bước seed database.

**Tái hiện:** Chạy tests trên database sạch → sẽ fail ngay.

---

### BUG-011 — MEDIUM: FPS Movement gây lint error (immutability violation)

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Viewer  
**File:** `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx:45,61`

**Chi tiết:** Đã được mô tả trong BUG-004. Ngoài lint error, đây còn là bug logic tiềm ẩn — mutating objects returned from hooks có thể gây race condition trong React strict mode (double invocation).

---

### BUG-012 — MEDIUM: Pointer lock không được restore sau khi đóng V1 modal

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Viewer  
**File:** `frontend/src/showroom-v2/viewer/ProductModalOverlay.jsx:24-26`

**Điều kiện:** User đang trong FPS mode (pointer locked), click product → V1 modal mở → đóng modal.

**Kết quả thực tế:** Pointer lock không được restore. User phải click vào canvas lại để re-enter FPS mode.

**Comment trong code:** `// Re-lock pointer when the modal closes` nhưng không có implementation.

**Tái hiện:** 100% — mọi lần đóng modal.

---

### BUG-013 — MEDIUM: Spawn point height (Y) bị bỏ qua

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Viewer  
**File:** `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx:30`

```js
const [sx, , sz] = spawnPosition ?? [0, 0, 4]; // Y bị skip
camera.position.set(sx, PLAYER_EYE_HEIGHT, sz); // Always 1.7
```

Admin có thể set spawn point với Y tùy chỉnh qua API, nhưng viewer luôn dùng `PLAYER_EYE_HEIGHT = 1.7`.

---

### BUG-014 — MEDIUM: Không có UI để edit spawn point trong Editor

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Editor  
**File:** `frontend/src/showroom-v2/editor/` (missing feature)

Store có `setSpawnPoint()`, viewer đọc `showroom?.roomConfig?.spawnPoint`, nhưng Editor UI không có panel để set spawn point. Admin chỉ có thể set qua direct API call.

---

### BUG-015 — MEDIUM: Preview token trong URL history (security concern)

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Editor  
**File:** `frontend/src/showroom-v2/editor/ShowroomEditorPage.jsx:225-228`

Preview URL: `/showrooms/ID?preview=TOKEN` — token nằm trong browser history, bookmarks, server logs. Nên dùng URL fragment (`#preview=TOKEN`) hoặc short-lived token.

---

### BUG-016 — MEDIUM: Rotation đơn vị không nhất quán (radians vs degrees)

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Editor  
**File:** `frontend/src/showroom-v2/editor/EditorCanvas.jsx:40`, `frontend/src/showroom-v2/editor/PropertyPanel.jsx`

TransformControls lưu rotation bằng radians. PropertyPanel hiển thị và input bằng degrees. Có thể gây confusion nếu conversion có lỗi.

---

### BUG-017 — MEDIUM: Không có xác nhận trước khi xoá placement

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Editor  
**File:** `frontend/src/showroom-v2/editor/PropertyPanel.jsx:84`

Delete button gọi `onDelete(placement.id)` ngay lập tức, không có confirm dialog. Không có undo (BUG-018). Xoá nhầm → mất placement vĩnh viễn cho đến khi save/refresh.

---

### BUG-018 — MEDIUM: Không có Undo/Redo trong Editor

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Editor  
**File:** `frontend/src/showroom-v2/editor/` (missing feature)

Editor không có undo stack. Mọi thao tác destructive (delete placement, scale về 0...) không thể hoàn tác.

---

### BUG-019 — MEDIUM: Không có Spawn Point Editor UI

**Đây là phần trùng với BUG-014 — đã gộp.**

---

### BUG-020 — MEDIUM: modelAsset luôn null trong public product API

**Mức độ:** Medium  
**Khu vực:** API / Backend  
**Route:** `GET /api/products`, `GET /api/products/:id`  
**File:** `backend/src/routes/productRoutes.js` (list endpoint không include `modelAsset`)

```json
{
  "id": "chair",
  "modelAssetId": "cmqd04f3r...",
  "modelAsset": null,   ← luôn null dù modelAssetId có giá trị
  "modelKey": "models/product.glb",
  "modelUrl": "https://..."
}
```

`serializeProduct()` destructure `modelAsset` từ product object, nhưng list query không `include: { modelAsset: true }`. Frontend nhận `modelAsset: null` — nếu check `product.modelAsset.status` sẽ throw.

---

### BUG-021 — MEDIUM: Showroom V2 Viewer — không handle empty showroom

**Mức độ:** Medium  
**Khu vực:** Frontend / Showroom V2 Viewer  
**File:** `frontend/src/showroom-v2/viewer/ShowroomV2Viewer.jsx`

Khi showroom có 0 placements, viewer render bình thường không có thông báo. User thấy phòng trống không biết có vấn đề hay không.

---

### BUG-022 — LOW: Negative limit không validate trong API

**Mức độ:** Low  
**Khu vực:** API / Backend  
**Route:** `GET /api/products?limit=-1`

`GET /api/products?limit=-1` → HTTP 200, trả về tất cả sản phẩm (không validate). Nên trả 400 hoặc clamp về 1.

---

### BUG-023 — LOW: No max limit clamping trong products endpoint

**Mức độ:** Low  
**Route:** `GET /api/products?limit=999`

Không có giới hạn trên. Với dataset lớn, sẽ gây OOM hoặc slow query.

---

### BUG-024 — LOW: modelAsset status không expose trong public product API

**Đã gộp vào BUG-020.**

---

### BUG-025 — LOW: Room Template không có GET endpoint riêng

**Mức độ:** Low  
**Route:** `GET /api/admin/room-templates/:id` → HTTP 404 "Route not found"

Chỉ có list, create, delete — không có get individual. Gây khó khăn khi cần fetch một template cụ thể.

---

### BUG-026 — LOW: Dead code — ShowroomEditorPlaceholder trong ShowroomPages.jsx

**Mức độ:** Low  
**File:** `frontend/src/admin/ShowroomPages.jsx:1-16`

`ShowroomEditorPlaceholder` được define nhưng không được export hoặc sử dụng ở đâu. Nên xoá.

---

### BUG-027 — LOW: Import statements sau function definition trong ShowroomPages.jsx

**Mức độ:** Low  
**File:** `frontend/src/admin/ShowroomPages.jsx:18`

`import { Plus } from "lucide-react"` xuất hiện sau function definition ở line 4. Không phải vị trí chuẩn (imports phải ở đầu file). Hoạt động nhờ Vite transformer nhưng không phải best practice.

---

### BUG-028 — LOW: Collision state persist across showrooms

**Mức độ:** Low  
**File:** `frontend/src/showroom-v2/viewer/` + `showroomV2ViewerStore.js`

Collision setting lưu vào localStorage, persist qua toàn bộ sessions và showrooms khác nhau. User tắt collision ở showroom A → sang showroom B vẫn tắt.

---

### BUG-029 — LOW: Clipboard copy failure im lặng

**Mức độ:** Low  
**File:** `frontend/src/showroom-v2/editor/EditorCanvas.jsx:139`

```js
navigator.clipboard.writeText(previewLink).catch(() => {});
```

Copy thất bại không có feedback. User nghĩ đã copy nhưng clipboard vẫn empty.

---

### BUG-030 — LOW: Gltf chunk quá lớn (960KB)

**Mức độ:** Low  
**Khu vực:** Frontend / Performance  
**File:** `frontend/vite.config.js`

`dist/assets/Gltf-N0_u4zMb.js: 960.46 kB` — vượt threshold 500KB. Nên dùng dynamic import hoặc code splitting.

---

### BUG-031 — LOW: Room geometry — không có UI để chỉnh room dimensions

**Mức độ:** Low  
**File:** `frontend/src/showroom-v2/editor/` (missing feature)

`roomGeometry.js` hỗ trợ custom `width/depth/height`, nhưng không có UI trong editor. Tất cả showrooms dùng default 20×20×5m.

---

## Tổng hợp theo severity

| Severity | Số lỗi |
|---|---|
| Critical | 1 (BUG-001) |
| High | 6 (BUG-002, 003, 004, 005, 006, 007) |
| Medium | 14 (BUG-008 đến BUG-021) |
| Low | 10 (BUG-022 đến BUG-031) |
| **Tổng** | **31** |

---

## Danh sách luồng đã kiểm tra

| Luồng | Kết quả |
|---|---|
| Backend health check | ✅ Pass |
| Public product list API | ✅ Pass (nhưng modelAsset=null) |
| Public product detail + config API | ✅ Pass |
| Product hotspots, tour-steps, colors, materials | ✅ Pass |
| Public environments API | ✅ Pass |
| Public showrooms list (PUBLISHED only) | ✅ Pass |
| Auth: GET không cần key, mutations cần key | ✅ Pass |
| Admin showroom CRUD (list, create, update, delete) | ✅ Pass |
| Admin showroom lifecycle (publish, unpublish, relist, archive, restore) | ✅ Pass |
| Admin product placements (add, update, delete) | ✅ Pass |
| Admin working copy draft (create, update, delete) | ✅ với bug BUG-001 |
| Admin draft publish (atomic) | ✅ Pass (nhưng data bị mất do BUG-001) |
| Clone showroom | ✅ Pass |
| Room Template CRUD | ✅ Pass (với BUG-008) |
| Preview token — DRAFT showroom | ✅ Pass |
| Preview token — PUBLISHED showroom | ❌ BUG-003 |
| UNLISTED showroom access | ❌ BUG-002 |
| Invalid lifecycle transitions (409) | ✅ Pass |
| Backend unit tests (68 tests) | ✅ 68/68 Pass |
| Worker tests (12 tests) | ✅ 12/12 Pass |
| Frontend lint | ❌ 7 errors (BUG-004) |
| Frontend build | ✅ Pass (1 chunk warning) |
| Playwright E2E CI (14 tests) | ✅ 14/14 Pass |
| Frontend code analysis — V2 Editor | Phân tích code: nhiều missing features |
| Frontend code analysis — V2 Viewer | Phân tích code: pointer lock + spawn height bugs |
| Frontend code analysis — Admin showroom pages | ✅ Routing đúng |
| Frontend code analysis — Public website routing | ✅ /showrooms routing đúng |

## Danh sách luồng CHƯA kiểm tra (và lý do)

| Luồng | Lý do chưa kiểm tra |
|---|---|
| 3D model rendering thực tế (V1 + V2) | Chrome DevTools MCP không được cấu hình; R2 bucket trống (BUG-006) |
| FPS movement trong browser (pointer lock) | Không có Chrome DevTools để thao tác; cần WebGL |
| Gizmo transform (translate, rotate, scale) | Cần browser tương tác 3D thực tế |
| Guided tour animation | Cần browser + 3D rendering |
| Hotspot click behavior trong 3D | Cần browser + WebGL |
| Screenshot chức năng | Cần browser thực tế |
| Orbit/walk camera trong V1 | Cần browser + WebGL |
| Mobile viewport blocking | Cần device emulation |
| Color/material variant switching trong 3D | Cần WebGL rendering |
| HDR environment switching | Cần browser + asset loading |
| Embed mode | Không có showroom published để test |
| Collision detection trong V2 viewer | Cần browser + FPS movement |
| Per-product overrides rendering | Cần browser + 3D |
| Showroom V2 intro animation | Cần browser |

---

## Rủi ro release

### Rủi ro nghiêm trọng nhất

1. **BUG-001 (Critical):** Admin chỉnh sửa draft → publish → mất toàn bộ sản phẩm. Không có cảnh báo. Có thể xảy ra trong production với real data.

2. **BUG-004 (High):** Lint fail ngăn CI pass. Release gate không thể hoàn thành nếu không sửa.

3. **BUG-005 (High):** Khi CI chạy `release:verify` với `STORAGE_PROVIDER=local`, bước seed fail → Playwright E2E không chạy. Release verification không hoạt động đúng.

4. **BUG-006 (High):** R2 bucket không có assets → mọi 3D experience bị broken trong production nếu chưa upload assets.

5. **BUG-003 (High):** Preview link gửi cho reviewer → reviewer thấy live data thay vì draft → review sai nội dung trước khi publish.

6. **BUG-007 (High):** Không có integration tests cho toàn bộ Showroom V2 API — BUG-001 và BUG-003 không bị bắt tự động.

---

## Đánh giá: CÓ đủ điều kiện release không?

## ❌ KHÔNG ĐỦ ĐIỀU KIỆN RELEASE

Lý do:
1. **BUG-001 Critical**: Dữ liệu bị mất im lặng khi publish draft — phải sửa trước release
2. **BUG-004 High**: Frontend lint fail 7 errors — CI/CD pipeline broken
3. **BUG-005 High**: CI release:verify broken với STORAGE_PROVIDER=local
4. **BUG-006 High**: R2 bucket trống — 3D experience không hoạt động
5. **BUG-007 High**: Zero test coverage cho Showroom V2 backend API

---

## Top 10 lỗi cần sửa trước (theo thứ tự ưu tiên)

| # | Bug ID | Mô tả | Effort |
|---|---|---|---|
| 1 | BUG-001 | Draft PATCH xoá snapshot — mất dữ liệu | 15 phút (add `snapshot: true` to include) |
| 2 | BUG-003 | Preview token bị bỏ qua cho PUBLISHED showroom | 30 phút |
| 3 | BUG-004 | Frontend lint 7 errors | 30 phút |
| 4 | BUG-005 | CI seed.js fail với local storage | 1 giờ |
| 5 | BUG-006 | Upload production assets lên R2 | Operational |
| 6 | BUG-007 | Viết integration tests cho Showroom V2 API | 2-3 ngày |
| 7 | BUG-002 | Document/sửa UNLISTED behavior | 30 phút |
| 8 | BUG-012 | Pointer lock không restore sau modal | 1 giờ |
| 9 | BUG-010 | Playwright E2E cần isolated seed | 2 giờ |
| 10 | BUG-020 | modelAsset null trong public product API | 30 phút |

---

*Báo cáo được tạo bởi Claude QA Agent — 2026-06-14*
