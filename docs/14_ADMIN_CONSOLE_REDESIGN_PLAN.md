# Kế hoạch tái thiết kế Big-bang Admin Console

## Trạng thái và mục đích

- Ngày chốt: 2026-07-15.
- Trạng thái: được phê duyệt để triển khai.
- Tài liệu này là **source of truth** cho đợt tái thiết kế Admin Console tiếp theo.
- Nó thay thế định hướng triển khai của `13_ADMIN_UI_REDESIGN_PLAN.md`, nhưng không
  xoá tài liệu đó vì tài liệu cũ vẫn là lịch sử của đợt refactor dark-only trước đây.

Mục tiêu là thay toàn bộ UI admin ngoài editor/viewer 3D bằng một Showroom
Operations Console chuyên nghiệp, nhất quán và có thể mở rộng. Đây là cutover
big-bang: không ship giao diện cũ/mới lẫn nhau.

## Phạm vi và quyết định đã chốt

### Trong phạm vi

- Login/đổi mật khẩu; Operations Overview; Publish Reviews.
- Danh sách và biểu mẫu metadata cho Products, Showrooms, Environments, Assets,
  Audit, Organizations và Users.
- Shared Admin shell, list/query contract, component primitives, theme và i18n.

### Ngoài phạm vi

- `ProductVisualEditorPage`, `ShowroomEditorPage`, mọi thư mục `editor/`,
  `showroom-editor/`, `viewer/`, `canvas/` và public viewer.
- Schema Prisma, session/CSRF auth, authorization/permission semantics và mutation
  business contract hiện có.
- Bulk actions, saved views và command palette.

### UX và visual direction

- Admin là desktop workspace, hỗ trợ từ 1024px. Dưới 1024px hiển thị màn hình
  hướng dẫn dùng desktop; không cố duy trì full CRUD mobile/tablet.
- Theme mặc định theo hệ điều hành, có user override `system | light | dark` lưu
  cục bộ. Cả hai theme là sản phẩm hoàn chỉnh, không phải palette đảo màu.
- Design language là **atelier operations console**: bề mặt rõ tầng, typography
  dữ liệu có nhịp, màu nhấn tiết chế và có ngữ nghĩa, icon Lucide thống nhất;
  không theo phong cách dashboard marketing hoặc glassmorphism trang trí.
- Motion chỉ dùng `opacity`/`transform`, 150--250ms, có reduced-motion fallback.

## Kiến trúc UI đích

### Shell và điều hướng

- Sidebar phân theo workflow: **Công việc** (Tổng quan, Phê duyệt), **Nội dung**
  (Sản phẩm, Showroom, Môi trường), **Thư viện** (Tài sản), **Quản trị** (Người
  dùng, Tổ chức, Audit).
- Topbar có breadcrumb, organization/role context, account menu, theme switcher và
  logout. Page chỉ có một `h1`; header nội dung là `PageHeader`.
- Quyền tiếp tục lấy từ `me.permissions`; mục không có quyền bị ẩn như hiện tại.

### Design system và primitives

- Token semantic cho surface/text/border/status/focus/elevation/spacing/radius/icon,
  z-index và motion; mỗi theme map token riêng. Không dùng hard-coded color hoặc
  spacing theo từng màn hình.
- Primitives dùng chung: `PageHeader`, `ListPage`, `FilterBar`, `DataTable`,
  `SortButton`, `Pagination`, `EmptyState`, `StatusBadge`, `ActionMenu`, `Modal`,
  `ConfirmDialog`, `FormField`, `InlineNotice` và `Toast`.
- Native `select` dành cho enum nhỏ. Chỉ dùng searchable combobox cho resource lớn
  hoặc remote (asset, organization, HDR).
- Modal trung tâm dùng cho create, quick edit và upload; form metadata dài hoặc
  có workflow phức tạp giữ route riêng có breadcrumb. Không dùng drawer.
- Mỗi row có tối đa một CTA hiển thị; action phụ đặt trong `ActionMenu`. Archive/
  delete nằm trong nhóm danger và luôn confirm.

### Danh sách có thể scale

- Mọi list dùng URL state: `q`, filters, `sort`, `order`, `limit`, `offset`.
  Search debounce 300ms; back, refresh và share link khôi phục nguyên trạng thái.
- Chuẩn response là `{ data, total, limit, offset }`; backend whitelist query,
  giới hạn page và thêm `id` làm tie-breaker để sort/pagination ổn định.
- Products, Showrooms và Environments được mở rộng query API để đạt cùng mức
  server-driven search/filter/sort/page với Assets, Users và Organizations.
- Bỏ client-side filtering/pagination ở Assets, Environments và Showrooms. Picker
  chỉ tải page bounded, lọc theo kind/status/search ở server.
- Audit và Publish Reviews dùng cùng primitive list, nhưng giữ nguyên semantics
  nghiệp vụ và phân quyền hiện hữu.

## Trình tự triển khai

1. **Foundation:** xây token dual-theme, theme preference, desktop gate,
   accessibility baseline, admin shell và navigation IA.
2. **Shared system:** hoàn tất primitives; thay modal/toast/confirm/list pattern
   cũ để toàn bộ admin chỉ còn một hệ component.
3. **Data scale:** cập nhật list API, admin client và test backend; đưa mọi list
   sang server-driven URL state.
4. **Screen rebuild:** áp dụng shell/list/form mới cho Products, Assets,
   Environments, Showrooms, Audit, Organizations, Users và Publish Reviews.
5. **Operations rebuild:** biến Overview thành triage queue cho publish cần duyệt,
   asset lỗi, nội dung chưa sẵn sàng và activity gần đây; mọi item dẫn tới action
   hoặc filtered list tương ứng.
6. **Cutover:** xoá CSS/component/list pattern admin cũ, hoàn tất i18n và chỉ thay
   UI route khi toàn bộ visual, accessibility và regression gate xanh.

## Tiêu chí nghiệm thu

### Chất lượng UX/UI

- UI/UX skill validation pass cho accessibility, interaction, responsive desktop,
  loading, navigation, color/token và motion; không còn finding critical/high.
- Contrast AA, focus ring rõ ràng, keyboard flow hoàn chỉnh, modal trap/return
  focus, `aria-live` cho feedback và reduced motion đều pass.
- Mỗi page có hierarchy rõ, một CTA chính, empty/no-result/error/no-permission
  state có recovery action; không còn UI cũ/mới lẫn nhau.
- Visual QA/screenshot pass ở 1024px, 1280px, 1440px cho light và dark theme;
  không overflow, layout shift hoặc control bị che bởi sticky layer.

### Kiểm thử kỹ thuật

- Backend test: query validation, authorization, page bound, stable sort và
  URL-to-result mapping cho mọi list API mới.
- Frontend unit: theme resolution/override, URL list controls, action menu,
  modal focus/dirty guard.
- Playwright: login, navigation, CRUD/modal, lifecycle confirm, search/filter/
  sort/page/back, account context và cả hai theme ở desktop breakpoints.
- Thêm axe vào E2E; không có violation critical/serious.
- Gate cuối: `npm run lint`, `npm run test:unit`, backend test, `npm run build`,
  `npm run check:i18n`, admin E2E, visual regression và Lighthouse accessibility
  desktop.

## Rủi ro và nguyên tắc triển khai

- Big-bang làm rủi ro regression cao: build trên branch riêng, dùng fixtures E2E
  cố định và chỉ cutover sau full gate.
- Các thay đổi list API là additive query parameters, không đổi schema hay mutation
  contract; bảo toàn auth, audit và permission hiện có.
- Không thêm abstraction mới ngoài primitives được dùng bởi ít nhất ba màn hình;
  module-specific UI vẫn ở module của nó.
- Mọi string mới đi qua `react-i18next` trong namespace `admin`/`common` cho cả
  tiếng Việt và tiếng Anh.
