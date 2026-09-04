# Kế hoạch tách release hiện tại

## Mục tiêu và nguyên tắc

Tách worktree hiện tại thành các PR có thể review, kiểm tra và phát hành độc
lập. Không đưa tất cả thay đổi lên production trong một lần. Việc **deploy
code** và việc **bật feature flag** là hai cột mốc riêng: Preview V2 và
Showroom cover preview vẫn tắt cho đến khi hoàn thành rollout đã được phê
duyệt.

Mỗi PR phải có branch sạch, bao gồm toàn bộ file mới (đặc biệt migration),
không trộn thay đổi của PR khác, và giữ các asset key là relative safe path.
Không dùng task này làm bằng chứng staging/production; cập nhật bốn tài liệu
canonical khi contract hoặc quy trình vận hành thực sự thay đổi.

## Tiền điều kiện chung

1. Sửa bullet bị đứt ở `docs/ROADMAP.md` trước merge đầu tiên.
2. Phân loại mọi file đang untracked vào đúng slice; không để migration,
   worker, service hoặc test liên quan bị bỏ khỏi PR.
3. Tạo một commit/branch sạch cho từng slice, chạy test hẹp, sau đó remote CI.
4. Trước release ứng viên, chạy `npm run release:verify` trên checkout sạch.
5. Giữ `PREVIEW_V2_ENABLED=false` và `SHOWROOM_PREVIEW_ENABLED=false` trong
   mọi deployment cho đến các checkpoint rollout bên dưới.

## Slice 1 — Tách nhỏ và ổn định Showroom Editor

**Mục đích:** thay `ShowroomEditorPage` nguyên khối bằng các capability modules
cho bootstrap, scene/resources, camera, selection, navigation, draft save,
workspace commands và panels; không đổi API hoặc snapshot contract.

**Phạm vi chính:**

- `frontend/src/admin/ShowroomEditorPage.jsx`
- `frontend/src/admin/showroom-editor/ShowroomEditor*.jsx`
- `frontend/src/admin/showroom-editor/useShowroom*.js`
- `frontend/src/admin/showroom-editor/draftSaveCoordinator.js`
- test Editor/scene/lifecycle/UX/visual tương ứng

**Không bao gồm:** Product lighting, asset preview, Admin lists, API/schema
mới.

**Acceptance criteria:**

- Save, publish/review, undo/redo, selection, visitor preview và lỗi
  model/HDR giữ nguyên hành vi công khai.
- Không còn `ShowroomEditorPage` monolith; mỗi module có owner rõ ràng.
- Không đưa camera state, Object URL hoặc render-loop state vào snapshot.

**Verification:** test unit controller/lifecycle; Playwright showroom editor
UX + visual; `npm run build`; kiểm tra console không có lỗi mới.

**Deploy:** được phép sau CI xanh; không có migration hay feature flag.

## Slice 2 — Admin list workspace và asset picker

**Mục đích:** đưa shared primitives cho query URL, search, cache, paging,
table/filter và picker vào một PR UI riêng.

**Phạm vi chính:**

- `frontend/src/admin/primitives/AdminListWorkspace.jsx`, `Catalog*`,
  `AssetPickerShell.jsx`, hooks `useAdmin*`/`useCatalog*`
- `frontend/src/admin/{AssetPages,EnvironmentPages,ProductsPage,ShowroomsPage}.jsx`
- `frontend/src/admin/adminApi.js`, `adminListUrlParams.js`
- component tests list/picker/cache và Admin smoke liên quan

**Acceptance criteria:**

- List endpoint vẫn dùng envelope `{ data, total, limit, offset }` và filter
  server-side đã có.
- URL back/forward, loading/error/empty và paging không mất filter hoặc tạo
  request stale.
- Asset picker không làm lộ tài nguyên khác tenant.

**Verification:** component tests, `frontend` lint/build, Admin E2E smoke.

**Deploy:** được phép sau CI xanh; không đổi schema.

## Slice 3 — Public landing và presentation độc lập

**Mục đích:** tách landing/showroom presentation, asset hình tĩnh, bản dịch và
CSS công khai khỏi backend preview generation.

**Phạm vi chính:**

- `frontend/src/public/landingShowrooms.js`, `PublicWebsite.jsx`
- `frontend/public/images/landing/*`
- i18n public/common và test landing/catalog/public-route

**Acceptance criteria:**

- Trạng thái loading/error/empty và link sản phẩm/showroom hoạt động với API
  hiện hữu.
- Không kéo Three/R3F/Drei vào public catalog static graph.
- Asset mới được import/bundle đúng, không dựa URL ngoài không kiểm soát.

**Verification:** landing/public-route Playwright, `npm run check:bundle`,
build và bundle gate.

**Deploy:** được phép sau CI xanh.

## Slice 4 — Asset Preview V2 foundation (dormant)

**Mục đích:** phát hành nền tảng queue/fencing/fingerprint và worker private
workspace nhưng chưa tiêu thụ job V2 trên production.

**Phạm vi bắt buộc, phải đi cùng nhau:**

- migration `20260823120000_preview_worker_v2_state`
- `assetPreviewService`, `previewQueue`, `previewWorkspace`, `previewRenderer`
- `previewWorkerV2`, queue setup/migrate/fingerprint backfill scripts
- `Dockerfile.preview-worker`, dependency `pg-boss`, storage hash support
- toàn bộ `assetPreviewV2`, fingerprint, workspace, storage và queue tests

**Acceptance criteria:**

- Source MODEL/HDR chỉ enqueue V2 khi có SHA-256 hợp lệ; job generation/attempt
  fence không cho callback cũ publish output.
- Renderer chỉ nhận URL localhost của workspace riêng; output immutable,
  no-clobber và hash-conflict fail closed.
- `PREVIEW_V2_ENABLED=false` giữ nguyên V1 runtime; API process không tự tạo
  pg-boss schema.

**Verification:** migration DB tạm, focused V2 tests, backend suite,
worker tests, Docker build và `npm run release:verify`.

**Deploy:** có thể deploy với flag tắt. Không chạy queue migration/setup hay
worker V2 trên production trong slice này.

## Slice 5 — Visual provenance và UI preview asset

**Mục đích:** cung cấp projection `visual` additive, quy tắc manual/gallery
ưu tiên hơn ảnh sinh tự động và UI hiển thị nguồn ảnh.

**Phạm vi chính:**

- `contentVisualService`, Product/Environment/Showroom serializers/routes
- `VisualProvenanceBadge` và UI Asset/Environment/Product/Showroom
- i18n, API projection và presentation tests

**Acceptance criteria:**

- `thumbnailUrl` cũ vẫn tương thích; `visual` không lộ key/job id/private URL.
- Manual thumbnail/gallery luôn thắng generated image.
- Generated pending/failed không làm hỏng catalog hay biến thành ảnh manual.

**Verification:** backend serialization/integration tests, frontend component
tests, public/Admin smoke.

**Deploy:** được phép sau CI xanh; vẫn không bật Preview V2.

## Slice 6 — Showroom cover preview foundation (dormant)

**Mục đích:** thêm queued capture cho card showroom với snapshot/fingerprint
fenced, nhưng chưa chạy worker hoặc backfill ở production.

**Phạm vi bắt buộc, phải đi cùng nhau:**

- migrations `20260824143000_add_showroom_preview_jobs` và
  `20260824151000_protect_showroom_preview_outputs`
- `showroomPreviewService`, worker/backfill scripts, queue metrics và route
  Generate image
- `publicShowroomCard`, renderer và tests preview/card/backfill
- Compose profile `showroom-previews`, docs vận hành tương ứng

**Acceptance criteria:**

- Chỉ capture published snapshot; manual thumbnail/gallery không bị thay thế.
- Mỗi output bị ràng buộc bởi generation + source fingerprint; stale attempt
  không được attach Asset.
- Worker giới hạn placements/camera/shadow theo contract, vật liệu dependency
  trong workspace localhost và logs không chứa URL/credential.
- `SHOWROOM_PREVIEW_ENABLED=false` là default và route trả lỗi an toàn khi tắt.

**Verification:** migration DB tạm, service/renderer/backfill tests, backend
suite, Compose/Docker validation, `npm run release:verify`.

**Deploy:** có thể deploy với profile không chạy và flag tắt.

## Slice 7 — Rollout có phê duyệt cho hai preview worker

Đây là change vận hành, không gộp với PR code.

1. Áp migration và pg-boss setup trên môi trường được phê duyệt.
2. Chạy smoke private storage với fixture GLB, glTF và HDR; xác minh output,
   queue/DLQ, audit, timeout và no-clobber.
3. Với Showroom: dry-run backfill, review candidate/skip counts, rồi canary
   một item; kiểm manual/gallery precedence và card quality.
4. Soak tối thiểu theo `OPERATIONS`, lưu evidence queue-age/render/DLQ.
5. Chỉ khi được phê duyệt mới bật lần lượt Preview V2 rồi Showroom preview;
   giữ artifact trước để rollback, rollback bằng tắt flag/dừng worker, không
   xoá generated object.

**Exit criteria:** canary/rollback evidence, monitoring owner, và approval rõ
ràng. Khi chưa có staging độc lập, không thay thế các bước này bằng local test.

## Slice 8 — Product Editor lighting (đang thực hiện)

Giữ riêng khỏi bảy slice trên.

**Phạm vi:** Product lighting normalization/schema v3, daylight room/rig,
editor controls, viewer runtime, i18n và regression tests.

**Acceptance criteria:** legacy snapshot read-upgrade an toàn, không lưu HDR
public URL, daylight giới hạn hợp lệ, lifecycle/controls/cleanup đúng và Product
viewer/editor biểu diễn nhất quán.

**Verification:** Product lighting unit/integration/E2E, broken/rapid scene
switch fault matrix, frontend build/bundle, full gate và benchmark thiết bị
được chấp nhận trước khi thay đổi quality budget.

## Checkpoint trước mỗi production release

- [ ] Mọi file trong slice đã tracked và thuộc đúng PR; không còn migration
      untracked.
- [ ] `git diff --check`, tests hẹp, lint/build và remote CI đều xanh.
- [ ] `npm run release:verify` xanh trên clean release candidate nếu slice có
      backend/schema/worker hoặc thay đổi rộng.
- [ ] Migration là additive và rollback ứng dụng không cần down-migrate DB.
- [ ] Feature flag/documentation/rollback runbook khớp với artifact.
- [ ] Smoke sau deploy và evidence thiết bị/ops cần thiết đã được người chịu
      trách nhiệm duyệt.

## Thứ tự đề xuất

`Slice 1 → Slice 2 → Slice 3 → Slice 4 → Slice 5 → Slice 6 → Slice 8`.
Slice 7 chỉ bắt đầu sau các foundation tương ứng đã được deploy ổn định và có
phê duyệt vận hành.
