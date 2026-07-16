# Kế hoạch thiết kế lại UI/UX Admin Panel

## Thông tin tài liệu

- Ngày lập: 2026-07-14
- Phạm vi: các màn hình `/admin` và popup/modal của chúng (KHÔNG bao gồm editor 3D
  `ProductVisualEditorPage`/`ShowroomEditorPage` và viewer 3D).
- Loại tài liệu: kế hoạch thiết kế lại (redesign plan) + đặc tả component dùng chung.
  Không phải ADR; các quyết định UX đã chốt được ghi ở mục "Quyết định đã chốt".
- Cơ sở: review UI/UX ngày 2026-07-14 + tra cứu skill `ui-ux-pro-max` (style
  "Data-Dense Dashboard", WCAG AA, motion 150–300ms, z-index scale, scrim 40–60%).
- Trạng thái: đang triển khai — xem "Trạng thái triển khai" bên dưới cho tiến độ
  từng hạng mục theo thời gian thực. KHÔNG suy luận trạng thái "đã xong" từ việc
  phase được nhắc tới trong tài liệu; chỉ tin bảng trạng thái.

Tài liệu này là source-of-truth cho đợt refactor UI admin. Mỗi hạng mục map 1-1 với
một finding trong review. Trọng tâm là **trích primitive dùng chung + ép mọi trang
dùng chung** để xoá bất nhất — KHÔNG viết lại từng trang, KHÔNG đổi design language.

## Định hướng (giữ, không đập đi xây lại)

Skill xác nhận hướng hiện tại đúng: style **Data-Dense Dashboard** (bảng dày, KPI card,
status màu green/amber/red, padding tối giản, scannable, WCAG AA, motion tinh tế).

- Giữ nguyên design language dark-neutral + emerald (token `--adm-*` trong `index.css`).
  Admin dark-only là quyết định có chủ đích (xem `05_DECISIONS.md`), không đổi palette.
- Không reskin. Đây là refactor kiến trúc component, không phải làm lại giao diện.

## Trạng thái triển khai

Cập nhật lần cuối: 2026-07-14. Nguồn sự thật cho "đã xong hay chưa" — không suy
luận từ nội dung phần mô tả phase phía dưới, kiểm bảng này.

**Toàn bộ Phase 0–4 đã đóng, kể cả 2 hạng mục từng bị hoãn** (per-field error +
URL-driven pagination) — xem mục "Hoàn thành 2 khoản hoãn" bên dưới.

| Hạng mục | Trạng thái | Ghi chú |
|---|---|---|
| Phase 0 — Design tokens | ✅ Xong | z-index/motion/scrim/focus-ring thêm vào `index.css`; xác nhận bằng grep: 0 z-index thô còn lại trong `admin.css`. |
| Phase 1 — Component `<Modal>` | ✅ Xong | Trong `AdminCommon.jsx`: focus trap, initial/return focus, inert nền, Esc, scroll lock ref-counted, animation fade tôn trọng `prefers-reduced-motion`. Mở rộng thêm `variant="bare"` (overlay không có khung `.admin-dialog`, cho lightbox/shortcut-panel) và `layout="raw"` (giữ nguyên nội dung nội bộ phức tạp có sẵn — form/scroll/footer — chỉ thay lớp vỏ ngoài, dùng cho các modal "wide"). |
| Phase 1 — Migrate `ConfirmDialog` | ✅ Xong | |
| Phase 1 — Migrate `CreateProductDialog` | ✅ Xong | |
| Phase 1 — Migrate `CreateShowroomDialog` (`ShowroomsPage.jsx`) | ✅ Xong | |
| Phase 1 — Migrate `CreateEnvironmentDialog` (`EnvironmentPages.jsx`) | ✅ Xong | |
| Phase 1 — Migrate `EnvironmentEditorModal` | ✅ Xong | Dùng `layout="raw"`; nội dung form/scroll-region/footer bên trong giữ nguyên 100% (không đụng CSS grid nội bộ đã chạy ổn); chỉ thay vỏ ngoài + gỡ Escape-listener/`useBodyScrollLock` thủ công. |
| Phase 1 — Migrate `AssetModalFrame` (`AssetPages.jsx`) | ✅ Xong | Tương tự — `layout="raw"`, nội dung con giữ nguyên. |
| Phase 1 — Migrate `ImageLightbox` (`AssetPages.jsx`) | ✅ Xong | Dùng `variant="bare"` + `overlayClassName="admin-lightbox-overlay"` (giữ z-index riêng cao hơn modal thường vì có thể mở chồng lên `AssetModalFrame`). |
| Phase 1 — Migrate `ShortcutHelp` overlay | ✅ Xong | Dùng `variant="bare"`; listener toàn cục `window` chỉ còn giữ lại phần toggle phím `?`, Escape-to-close nay do `<Modal>` xử lý. |
| Fix ngoài kế hoạch: `.admin-card` input/button/select style không áp dụng cho `.admin-dialog` | ✅ Xong | Phát hiện khi test thủ công dialog "Tạo Bản Nháp"; mở rộng selector sang `.admin-dialog` trong `admin.css`. |
| Fix ngoài kế hoạch: animation modal gây giật (`translateY`+`scale`) | ✅ Xong | Phát hiện qua phản hồi người dùng khi test dialog; đổi sang fade opacity thuần. |
| Phase 4 — Bỏ 2×`<h1>` (Org/Users/PublishReviews) | ✅ Xong | Thêm `pageTitles.organizations-list`/`users-list`/`publish-reviews` (en+vi) để topbar hiện đúng tên; đổi `<h1>` trang → `<h2>`. |
| Phase 4 — Toast: bỏ `role=status` lồng, pause-on-hover, cap stack | ✅ Xong | Cap `MAX_VISIBLE_TOASTS=4` (drop oldest); `onMouseEnter` clear timer / `onMouseLeave` reschedule. |
| Phase 4 — `AdminError` hack `new Error(...)` | ✅ Xong | `OpsOverviewPage` giờ truyền object literal `{message}` thay vì `new Error(...)`. |
| Phase 2 — `<SortableHeader>` dùng chung | ✅ Xong | Gộp 4 bản trùng (`AdminApp`, `AccountPages`×2, `AssetPages`, `EnvironmentPages`) về 1 bản trong `AdminCommon.jsx`; nhân tiện sửa bug: `AccountPages`/`EnvironmentPages` từng hiện "A-Z"/"Z-A" tiếng Anh cứng (không dịch) + icon sai ở trạng thái "chưa sort". Hỗ trợ `directionLabels` cho nhãn theo cột (Assets). |
| Phase 2 — `<EmptyState>` dùng chung | ✅ Xong | Kèm sửa bug: `.admin-empty-state` (dùng ở ShowroomsPage) chưa từng có CSS — thêm style căn giữa/padding/gap. Áp dụng thêm cho Products (`total===0`) và Environments (rỗng hoàn toàn), có CTA "Tạo…". |
| Phase 2 — Dedupe filter/sort ProductListPage | ✅ Xong | Chuyển sang `useListControls` (đã dùng ở Accounts/Environments), xoá `useMemo` filter/sort viết tay. |
| Phase 2 — Dedupe pager Products/Audit | ✅ Xong | Trích `<CompactPager>` (icon-only, dùng trong toolbar) thay vì ép về `<Pagination>` full — hai UI phục vụ 2 ngữ cảnh khác nhau (toolbar cạnh ô tìm kiếm vs block dưới bảng); cái cần sửa là TRÙNG LẶP code, không phải khác biệt hình thức. Xoá được 2 bản JSX tay giống hệt nhau ở `AdminApp.jsx`/`AuditPage.jsx`. |
| Phase 2 (kèm theo) — URL-driven pagination cho Organizations/Users/PublishReviews | ✅ Xong | Xem "Hoàn thành 2 khoản hoãn" bên dưới — backend thêm `sort`/`order` whitelist (theo đúng pattern có sẵn ở `adminAssetRoutes.js`); frontend chuyển 3 trang sang URL-driven, giống Products/Audit. |
| Phase 3 — Create qua Modal (Organizations/Users) | ✅ Xong | Bỏ `admin-inline-form` luôn-hiện; thêm nút "＋" mở `CreateOrganizationDialog`/`CreateUserDialog`. |
| Phase 3 — Edit qua Modal (Users) | ✅ Xong | Bỏ sửa-inline-trên-hàng; thêm `EditUserDialog` (modal ở giữa) + dirty-check/discard-confirm khi đóng có thay đổi chưa lưu. |
| Phase 3 — Chuẩn hoá lỗi form/focus (per-field) | ✅ Xong | Xem "Hoàn thành 2 khoản hoãn" bên dưới — `getFieldError`/`useFocusFirstFieldError` mới trong `AdminCommon.jsx`, gắn `<FieldError>` dưới từng field ở cả 3 dialog. |

Tất cả các mục ✅ đã verify bằng `npm run lint` + `npm run test:unit` (645/645) +
`npm run build` sau mỗi phase, cộng thêm cho đợt hoàn thành 2 khoản hoãn:
backend integration test suite (411/411) và e2e Playwright thật
(`publishReview.e2e.spec.js` 4/4, `admin.smoke.spec.js` 12/12).

## Hoàn thành 2 khoản hoãn (2026-07-14, buổi sau)

Cả hai mục từng bị "hoãn có chủ đích" ở lần cập nhật trước đã được làm, sau khi
điều tra kỹ hơn cho thấy lý do hoãn ban đầu không còn đúng hoặc có giải pháp an toàn:

1. **Per-field error — lý do hoãn ban đầu SAI, đã sửa lại.** Đánh giá trước cho rằng
   API chỉ trả mảng chuỗi thông điệp, không map được theo field. Kiểm tra lại
   `backend/src/middleware/errors.js` cho thấy `validateBody()` dùng
   `result.error.flatten()` của Zod — **đã trả sẵn** `{ formErrors, fieldErrors }`
   với `fieldErrors` là object khoá theo tên field (ví dụ `fieldErrors.email`).
   `createUser`/`createOrganization`/`updateUser` đều đi qua `validateBody()` này.
   Chỉ là frontend (`AdminError`) trước giờ chỉ đọc `validationErrors` (shape khác,
   dùng cho lỗi publish-gate ở asset/product/showroom) nên bỏ qua hoàn toàn dữ liệu
   field-level đã có sẵn. Đã thêm `getFieldError(error, field)` +
   `useFocusFirstFieldError(error, fields)` vào `AdminCommon.jsx`, gắn `<FieldError>`
   dưới từng input ở `CreateOrganizationDialog`/`CreateUserDialog`/`EditUserDialog`.

2. **URL-driven pagination — làm đầy đủ theo lựa chọn của người dùng.** Tìm thấy
   tiền lệ có sẵn: `adminAssetRoutes.js` đã có `?sort=&order=` với whitelist `Set`
   an toàn (chống inject cột tuỳ ý). Áp dụng ĐÚNG pattern này cho
   `adminOrganizationRoutes.js` (whitelist `name/slug/status/createdAt`) và
   `adminUserRoutes.js` (whitelist `email/displayName/status/createdAt` — KHÔNG
   gồm `organizationRole`/tên tổ chức vì đó là field trên bảng quan hệ, không thể
   sort an toàn qua Prisma `orderBy` đơn cột). `PublishReviewsPage` không cần sort
   backend (trang này vốn không có cột sort) — chỉ cần gửi `offset` (route đã hỗ
   trợ sẵn, frontend trước đó không gửi). Cả 3 trang chuyển sang đọc
   status/q/sort/order/offset từ URL (`search` prop), debounce ô tìm kiếm 300ms
   trước khi điều hướng (giống `AuditPage` đã làm), giữ nguyên UI `<Pagination>`
   block-style hiện có (chỉ đổi NGUỒN dữ liệu nuôi nó, không đổi hình thức).

### Regression bắt được và sửa trong lúc verify

Chạy e2e Playwright thật (`admin.smoke.spec.js`) phát hiện 1 lỗi thật do chính
đợt refactor `<CompactPager>` trước đó gây ra: test hard-code
`getByRole('button', {name: 'Next audit page'})`, nhưng `CompactPager` dùng nhãn
chung `t("pagination.nextPage")` ("Next page") thay vì nhãn cụ thể cũ của Audit
("Next audit page"). Sửa bằng cách thêm prop `previousLabel`/`nextLabel` optional
cho `<CompactPager>` (mặc định dùng nhãn chung, `AuditPage` truyền nhãn cụ thể của
mình) — giữ nguyên nhãn a11y cụ thể hơn thay vì hạ chuẩn xuống nhãn chung, và không
sửa test. Đây là ví dụ cụ thể cho lý do phải chạy e2e thật thay vì chỉ tin
lint/unit/build: 3 công cụ đó đều xanh trong khi lỗi này tồn tại.

## Bối cảnh: các phát hiện từ review

## Bối cảnh: các phát hiện từ review

| # | Nhóm vấn đề | Mức độ | File tiêu biểu |
|---|---|---|---|
| F1 | Hệ thống modal có 3 pattern song song (native `<dialog>`, div overlay thủ công, shortcut overlay) | 🔴 | `AdminCommon.jsx`, `AssetPages.jsx`, `EnvironmentPages.jsx` |
| F2 | Modal div thiếu focus trap / initial focus / return focus / inert nền | 🔴 | `AssetPages.jsx` (`AssetModalFrame`), `EnvironmentPages.jsx` |
| F3 | 2×`<h1>` trên cùng trang (topbar + card) | 🔴 | `AdminApp.jsx`, `AccountPages.jsx`, `PublishReviewsPage.jsx` |
| F4 | Phân trang có 3 nguồn sự thật (URL vs client-side) | 🟠 | `AdminApp.jsx`, `AuditPage.jsx` vs `AccountPages.jsx`, `PublishReviewsPage.jsx` |
| F5 | 2 UI phân trang khác nhau (`<Pagination>` chung vs `admin-audit-pager` tự chế) | 🟠 | `AdminCommon.jsx` vs `AdminApp.jsx`/`AuditPage.jsx` |
| F6 | Logic filter/sort trùng lặp (hook `useListControls` có sẵn nhưng ProductList tự viết inline) | 🟠 | `AdminApp.jsx` |
| F7 | `SortableHeader` nhân đôi | 🟠 | `AdminApp.jsx` (`ProductSortableHeader`) + `AccountPages.jsx` (`SortableHeader`) |
| F8 | Create UX bất nhất (modal vs inline-form luôn hiện) | 🟠 | Products/Showrooms/Env (modal) vs Org/Users (inline) |
| F9 | Edit UX bất nhất (modal vs sửa inline trên hàng) | 🟠 | Env/Asset (modal) vs Users (inline row) |
| F10 | Toast lồng aria-live (`role=log` chứa `role=status`) | 🟡 | `AdminCommon.jsx` |
| F11 | `new Error(...)` để tái dùng `AdminError` | 🟡 | `OpsOverviewPage.jsx` |
| F12 | z-index tùy tiện (40/200/300/900/10000); backdrop/motion không đồng nhất | 🟡 | `admin.css` |

## Quyết định đã chốt

- **Create**: thống nhất TẤT CẢ resource tạo mới qua `<Modal>`. Bỏ inline-form
  luôn-hiện ở `OrganizationsPage`/`UsersPage`, thay bằng nút "＋ Tạo…" mở modal
  (giống Products). → giải quyết F8.
- **Edit**: thống nhất TẤT CẢ edit qua `<Modal>` ở giữa (không dùng drawer, bỏ kiểu
  sửa-inline-trên-hàng ở Users). → giải quyết F9.
- **List architecture**: chuẩn URL-driven (theo Products/Audit) để back-button &
  share-link nhất quán. Các trang client-side (Accounts/PublishReviews) chuyển dần sang.

## Phase 0 — Foundation: mở rộng Design Tokens

Nền tảng cho mọi phase sau. Thêm vào `:root` trong `frontend/src/index.css`
(khối `--adm-*`). Giải quyết F12 và chuẩn bị cho F1/F2.

```css
/* Z-index scale — thay các giá trị tùy tiện 40/200/300/900/10000 */
--adm-z-base: 1;
--adm-z-sticky: 100;      /* topbar, sticky table header */
--adm-z-sidebar: 200;     /* sidebar + overlay mobile */
--adm-z-dropdown: 300;
--adm-z-modal: 1000;      /* mọi modal/dialog dùng đúng 1 tầng */
--adm-z-toast: 1100;      /* toast luôn nổi trên modal */

/* Motion tokens — nhịp thống nhất (150–300ms, ease-out khi vào) */
--adm-motion-fast: 120ms;
--adm-motion: 200ms;
--adm-ease-out: cubic-bezier(0.16, 1, 0.3, 1);

/* Modal scrim 40–60% + focus ring dùng chung */
--adm-scrim: rgba(0, 0, 0, 0.55);
--adm-focus-ring: 0 0 0 2px var(--adm-bg), 0 0 0 4px var(--adm-blue);
```

Việc kèm theo: thay mọi `z-index: <số>` trong `admin.css` bằng token tương ứng;
gộp định nghĩa `:focus-visible` rải rác về dùng `--adm-focus-ring`.

Effort: ~0.5 ngày. Rủi ro: rất thấp.

## Phase 1 — Hệ thống Modal thống nhất (🔴 ưu tiên cao nhất)

Mục tiêu: 1 component `<Modal>` duy nhất trong `AdminCommon.jsx`, xoá cả 3 pattern.
Giải quyết F1, F2, phần lớn accessibility.

### API

```jsx
<Modal
  title                 // chuỗi tiêu đề; render <h2 id=…> và set aria-labelledby
  size="sm | wide"      // gộp .admin-dialog (sm) và .admin-dialog--wide
  onClose               // Esc + click backdrop + nút X đều gọi chung
  initialFocusRef       // ref phần tử nhận focus khi mở (mặc định: nút đóng / input đầu)
  dismissable={true}    // false: chặn Esc/backdrop (dùng cho tác vụ bắt buộc)
  footer                // vùng action cố định dưới đáy
  headerActions         // slot phải header (status badge…)
>
  {children}
</Modal>
```

### Hành vi bọc sẵn (một chỗ duy nhất)

- Focus trap (Tab/Shift+Tab vòng trong modal).
- Initial focus khi mở; return focus về phần tử đã trigger khi đóng (lưu
  `document.activeElement` lúc mount).
- Esc để đóng (gỡ listener trùng ở `AssetModalFrame`/`EnvironmentEditorModal`).
- `useBodyScrollLock` áp cho MỌI modal (kể cả ConfirmDialog — hiện native dialog
  không khoá scroll nền).
- `inert` (hoặc `aria-hidden`) cho `.admin-content` khi modal mở → screen reader
  không lọt ra nền.
- Backdrop `var(--adm-scrim)`, `z-index: var(--adm-z-modal)`.
- Animation scale+fade `var(--adm-motion)`/`--adm-ease-out`; tôn trọng
  `prefers-reduced-motion`.
- `aria-labelledby` trỏ tới `<h2>` tiêu đề (bỏ `aria-label` trùng lặp title).

### Migration (giữ nguyên props công khai, không đổi call-site logic)

- `ConfirmDialog` → viết lại trên nền `<Modal size="sm">`.
- `CreateProductDialog` (`AdminApp.jsx`), create dialog của `ShowroomsPage`,
  `EnvironmentPages`; `EnvironmentEditorModal`; `AssetModalFrame` → dùng `<Modal>`.
- `ImageLightbox` (`AssetPages.jsx`) → dùng `<Modal dismissable showCloseButton>`
  (bổ sung 2026-07-14, sót trong bản gốc — cũng là div-overlay tự viết Escape listener).
- `ShortcutHelp` overlay → dùng `<Modal>`.

Effort: ~2 ngày. Rủi ro: trung bình (nhiều call-site).

## Phase 2 — Kiến trúc List/Table thống nhất (🟠)

Mục tiêu: mọi trang list dùng chung primitive. Chuẩn URL-driven. Giải quyết F4–F7.

Trích vào `AdminCommon.jsx`:

| Primitive | Thay thế |
|---|---|
| `<DataTable>` (wrapper + `overflow-x:auto` + empty slot) | 6 chỗ lặp `admin-table-wrapper` |
| `<SortableHeader>` (một bản duy nhất) | gộp `ProductSortableHeader` + `SortableHeader` (F7) |
| `<Pagination>` (đã có) dùng DUY NHẤT | xoá `admin-audit-pager` tự chế ở Products/Audit (F5) |
| `useListControls` (đã có) dùng cho MỌI trang | xoá filter/sort inline ở ProductListPage (F6) |
| `<ListToolbar>` + `<FilterBar>` chuẩn | thống nhất `admin-assets-filters` |
| `<EmptyState>` (icon + message + action) | các `<p class="admin-muted">` rời rạc |

Việc kèm theo: chuyển `OrganizationsPage`/`UsersPage`/`PublishReviewsPage` từ
client-side pagination sang URL-driven để đồng nhất với Products/Audit (F4).

Effort: ~2–3 ngày. Rủi ro: trung bình.

## Phase 3 — Chuẩn hoá Create/Edit UX (🟠)

Theo quyết định đã chốt (create → modal, edit → modal ở giữa). Giải quyết F8, F9.

- Bỏ inline-form tạo mới ở `OrganizationsPage`/`UsersPage`; thêm nút "＋ Tạo…" mở
  `<Modal>` chứa form tạo.
- Bỏ sửa-inline-trên-hàng ở `UsersPage`; thay bằng nút "Sửa" mở `<Modal>` edit.
- Chuẩn hoá form dùng chung:
  - Lỗi field: `role="alert"`, đặt NGAY DƯỚI field liên quan (không chỉ tổng hợp trên đầu).
  - `focus-management`: sau submit lỗi, auto-focus field lỗi đầu tiên.
  - Confirm khi đóng modal có thay đổi chưa lưu (đã có ở Environment — nhân rộng).
  - `<FieldError>`/`<ValidationSummary>` (đã có trong `AdminCommon.jsx`) dùng nhất quán.

Effort: ~1.5 ngày. Rủi ro: trung bình (đổi luồng tương tác Users/Org).

## Phase 4 — Heading, Toast & dọn dẹp (🟡)

Rẻ, thắng a11y lớn — nên làm sớm. Giải quyết F3, F10, F11.

- `<PageHeader>` chuẩn: bỏ `<h1>` trùng trong card ở `AccountPages`/`PublishReviewsPage`.
  Topbar giữ `<h1>` duy nhất; page dùng `<h2>` (như OpsOverview) hoặc không heading.
  → hết 2×`<h1>`/trang (F3).
- Toast: bỏ `role="status"` lồng trong `role="log"` (F10); thêm pause-on-hover, giới
  hạn stack (max 3–4). Giữ `aria-live="polite"`, không cướp focus.
- `AdminError`: bỏ hack `new Error(...)` ở `OpsOverviewPage`; nhận `{message, area}`
  trực tiếp (F11).

Effort: ~1 ngày. Rủi ro: thấp.

## Lộ trình đề xuất (theo ROI)

Thứ tự: **0 → 1 → 4 → 2 → 3**. Làm Phase 4 sớm vì rẻ và thắng accessibility lớn;
Phase 3 cuối vì đụng chạm luồng tương tác nhiều nhất.

| Phase | Effort | Rủi ro |
|---|---|---|
| 0 Tokens | ~0.5 ngày | Rất thấp |
| 1 Modal | ~2 ngày | Trung bình |
| 4 Heading/Toast/dọn | ~1 ngày | Thấp |
| 2 List/Table | ~2–3 ngày | Trung bình |
| 3 Create/Edit | ~1.5 ngày | Trung bình |

## Tiêu chí nghiệm thu (QA checklist mỗi PR)

- [ ] Focus ring nhìn thấy trên mọi control; Tab không thoát khỏi modal đang mở.
- [ ] Đóng modal → focus quay về nút trigger; nền `inert` khi modal mở.
- [ ] Lỗi form dùng `role="alert"`, đặt dưới field, auto-focus field lỗi đầu.
- [ ] Chỉ 1 `<h1>`/trang; heading tuần tự (không nhảy cấp).
- [ ] `prefers-reduced-motion` tắt animation modal/toast.
- [ ] Contrast text ≥ 4.5:1 trên nền dark (kiểm riêng, không suy từ light mode).
- [ ] Bảng có `overflow-x:auto`; kiểm 375/768/1024/1440px.
- [ ] z-index chỉ dùng token; không còn giá trị tùy tiện trong `admin.css`.
- [ ] Modal/toast dùng đúng tầng z-index token (`--adm-z-modal` < `--adm-z-toast`).
- [ ] Không hồi quy i18n: mọi chuỗi mới đi qua `react-i18next` (namespace `admin`/`common`).

## Ghi chú phạm vi

- Không đụng editor/viewer 3D (`ProductVisualEditorPage`, `ShowroomEditorPage`,
  `editor/`, `showroom-editor/`, `viewer/`, `canvas/`).
- Không đổi schema hay luồng auth (cookie session + CSRF giữ nguyên). **Ngoại lệ
  duy nhất, có chủ đích**: khi hoàn thành khoản hoãn "URL-driven pagination"
  (xem "Hoàn thành 2 khoản hoãn"), đã thêm tham số `sort`/`order` (whitelist,
  optional, không phá tương thích ngược) vào 2 route GET list
  (`adminOrganizationRoutes.js`, `adminUserRoutes.js`), theo đúng pattern đã có
  sẵn ở `adminAssetRoutes.js`. Không đổi schema Prisma, không đổi route khác.
- Không đổi palette/design tokens màu; chỉ THÊM token cấu trúc (z-index/motion/focus).
