# Kế hoạch xử lý Production Launch Readiness

Ngày lập: 2026-07-16  
Nguồn: audit UI/UX/frontend/runtime trước launch ngày 2026-07-16.  
Trạng thái ban đầu: **NO-GO**.

## 1. Mục tiêu

Đưa Showroom từ trạng thái test tự động xanh nhưng còn lỗi runtime/layout sang một release có thể chứng minh được trên dữ liệu hiện tại và dữ liệu legacy. Kế hoạch ưu tiên theo rủi ro người dùng: lỗi 5xx và mất khả năng hoàn thành tác vụ trước, sau đó mới đến layout, accessibility, table workflow, editor UX và polish.

## 2. Ranh giới

### Trong scope launch

- Public catalog và admin product editor không còn lỗi 5xx.
- Dữ liệu hiện tại/legacy được migrate, backfill hoặc đọc an toàn.
- List page không còn grid stretch, clipping hoặc table geometry lỗi.
- Loading, empty, error, success và undo có contract nhất quán.
- WCAG 2.2 AA cho các màn hình và luồng cốt lõi.
- Luồng create -> edit -> publish -> public view được browser E2E kiểm chứng.
- Visual regression và stale-data regression là release gate.

### Sau launch

- Global search, saved views và advanced filter builder.
- Configurable/resizable columns và density preference theo user.
- Mobile admin đầy đủ.
- Virtualization, analytics nâng cao, onboarding và help center.

## 3. Quyết định triển khai

- Không viết lại toàn bộ admin; sửa theo vertical slice và primitive hiện có.
- Không đổi schema/API contract trước khi có failing regression test tái hiện lỗi.
- Với dữ liệu cũ, ưu tiên migration/backfill idempotent; tolerant reader chỉ là lớp phòng thủ.
- Không dùng public URL làm asset identity nếu codebase đang dùng safe relative asset key.
- Không thay đổi auth production/staging để phục vụ test; E2E tiếp tục dùng môi trường cô lập.
- Tạm giữ desktop-only admin trong launch scope; tablet/mobile là product decision riêng.
- Working tree đang có nhiều thay đổi chưa commit. Mỗi task phải xác nhận ownership trước khi sửa và không được revert hunk ngoài scope.

## 4. Dependency graph

```text
R0 ownership/baseline
  |
  +-- R1 editor 500 regression -- R2 editor fix ------------+
  +-- R3 public catalog 500 fix -- R4 legacy backfill -------+-- Gate A
                                                             |
F1 layout -- F2 tokens -- F3 table geometry -- F4 clipping --+-- Gate B
                         |                                   |
                         +-- S1/S2/S3/S4 states + a11y -------+-- Gate C
                                                             |
T1 pagination -- T2 bulk -- T3 undo -- T4 responsive policy -+
                                                             |
E1 inspector -- E2 hotspot -- E3 recovery -- E4/E5 keyboard -+-- Gate D
                                                             |
P1/P2 public/content readiness ------------------------------+
                                                             |
Q1 visual + Q2 axe + Q3 core E2E + Q4 release gate ----------+-- GO/NO-GO
```

## 5. Definition of Done

Một task chỉ hoàn thành khi:

- Acceptance criteria có bằng chứng kiểm tra.
- Test hẹp liên quan pass; lint/build pass nếu chạm source.
- Không phát sinh console error, unhandled rejection hoặc request 5xx trong luồng sửa.
- UI được kiểm tra ở light/dark và viewport liên quan.
- Thay đổi API/schema/storage/auth có tài liệu hoặc migration tương ứng.
- Không có secret, asset URL sai contract hoặc thay đổi ngoài scope trong diff.

## 6. Kế hoạch task-level

## Phase 0 — Runtime blockers và dữ liệu

### R0 — Chốt baseline và ownership của working tree

**Mô tả:** Lập bản đồ các hunk đang thay đổi, xác định phần nào đã xử lý audit và ghi baseline trước khi triển khai.

**Acceptance criteria:**
- [ ] Có danh sách file/hunk thuộc remediation và thuộc công việc khác.
- [ ] Có baseline lint, unit, backend, build và core E2E.
- [ ] Không có thay đổi hiện hữu nào bị revert ngoài chủ ý.

**Verification:**
- [ ] Lưu `git status --short`, `git diff --stat` và request-id evidence.

**Dependencies:** Không.  
**Files có thể chạm:** `tasks/evidence/launch-readiness/*`, không sửa source.  
**Scope:** S.

### R1 — Tạo regression test cho Product Editor 500

**Mô tả:** Tạo fixture tối thiểu tái hiện `GET /api/admin/products/:id/editor` bằng dữ liệu legacy/null/không đồng bộ tìm được khi trace request-id.

**Acceptance criteria:**
- [ ] Test fail trước fix bằng đúng nguyên nhân browser đã thấy.
- [ ] Test xác nhận auth/org scoping không đổi.
- [ ] Log có request-id nhưng không lộ dữ liệu nhạy cảm.

**Verification:**
- [ ] Chạy integration test hẹp và gọi endpoint trong E2E DB.

**Dependencies:** R0.  
**Files có thể chạm:** `backend/test/productEditor.integration.test.js`, fixture/helper test.  
**Scope:** S.

### R2 — Sửa contract dữ liệu Product Editor

**Mô tả:** Sửa nguyên nhân gốc trong service/reference access; không dùng catch-all để che lỗi dữ liệu.

**Acceptance criteria:**
- [ ] Record hiện tại và legacy trả payload hợp lệ hoặc lỗi domain 4xx rõ.
- [ ] Không mở quyền cross-org và không trả raw internal error.
- [ ] Editor mở từ table và refresh trực tiếp đều hoạt động.

**Verification:**
- [ ] R1 và toàn bộ product editor integration/E2E pass.

**Dependencies:** R1.  
**Files có thể chạm:** `productDraftService.js`, `productReferenceAccess.js`, `adminProductEditorRoutes.js`, test R1.  
**Scope:** M.

### R3 — Tái hiện và sửa Public Products 500

**Mô tả:** Tạo regression cho `GET /api/products` bằng dataset tồn tại rồi sửa query/serialization/reference handling.

**Acceptance criteria:**
- [ ] Catalog không 5xx khi gặp record legacy, asset thiếu hoặc optional field null.
- [ ] Record không public vẫn không bị lộ.
- [ ] Response giữ pagination contract hiện tại.

**Verification:**
- [ ] Backend integration test và browser `/products` pass.

**Dependencies:** R0.  
**Files có thể chạm:** public product route/service và integration test, tối đa 5 file.  
**Scope:** M.

### R4 — Backfill/migration dữ liệu legacy có dry-run

**Mô tả:** Sau khi biết root cause R2/R3, bổ sung script idempotent audit và sửa record cũ; không sửa tay production DB.

**Acceptance criteria:**
- [ ] Script có `--dry-run` và thống kê scanned/changed/skipped/failed.
- [ ] Chạy lần hai không tạo thay đổi mới.
- [ ] Có hướng dẫn staging verification và rollback/backup.

**Verification:**
- [ ] Chạy trên snapshot/test DB; R2/R3 regression vẫn pass.

**Dependencies:** R2, R3.  
**Files có thể chạm:** `backend/scripts/*`, `backend/package.json`, tài liệu vận hành.  
**Scope:** M.

### Checkpoint A — Runtime stable

- [ ] Editor và public catalog không có unhandled 5xx trên current + legacy fixtures.
- [ ] Backend full suite và core browser smoke pass.
- [ ] Human review root cause/backfill report trước Phase 1.

## Phase 1 — Foundation và layout blockers

### F1 — Sửa grid stretch của admin list pages

**Mô tả:** Sửa `.admin-list-page` để content bám đầu trang; loại bỏ toolbar/filter cao bất thường ở Products và Publish Reviews.

**Acceptance criteria:**
- [ ] Toolbar/filter chỉ cao theo content ở 1024, 1280 và 1440.
- [ ] Empty state không bị kéo giãn.
- [ ] Audit giữ internal scroll/sticky behavior riêng.

**Verification:**
- [ ] Playwright kiểm tra Products, Assets, Reviews, Audit; mở rộng `adminStickyLayout.test.js`.

**Dependencies:** R0.  
**Files có thể chạm:** `frontend/src/admin/admin.css`, `frontend/tests/adminStickyLayout.test.js`.  
**Scope:** S.

### F2 — Chốt design tokens tối thiểu cho launch

**Mô tả:** Bổ sung token spacing, radius, typography, control height và elevation; giữ semantic color/theme hiện có.

**Acceptance criteria:**
- [ ] Có spacing `4/8/12/16/24/32/48`, radius `6/8/10/999` với mục đích rõ.
- [ ] Có type/control/table-density tokens cho light/dark.
- [ ] Không đổi status semantics ngoài scope.

**Verification:**
- [ ] Token audit bằng `rg`, manual light/dark, unit/lint/build pass.

**Dependencies:** F1.  
**Files có thể chạm:** admin token section trong `index.css`, `admin.css`, tài liệu design system.  
**Scope:** M.

### F3 — Chuẩn hóa geometry cho table và toolbar

**Mô tả:** Dùng token đưa header về 40–44px, product row 56–64px, asset row 64–72px, control desktop 36px và action column 48px.

**Acceptance criteria:**
- [ ] Products/Assets hiển thị tối thiểu 8–10 row ở viewport cao 900px.
- [ ] Header chung sticky; Audit không regression.
- [ ] Action column không bị cắt hoặc đè nội dung.

**Verification:**
- [ ] Screenshot ở 1024×768, 1280×800, 1440×900; keyboard focus/menu vẫn thấy khi scroll.

**Dependencies:** F2.  
**Files có thể chạm:** `admin.css`, `DataTable.jsx`, screen CSS/tests liên quan.  
**Scope:** M.

### F4 — Sửa clipping ở Ops Overview

**Mô tả:** Điều chỉnh grid/cột attention table để action không bị crop trên card hẹp.

**Acceptance criteria:**
- [ ] Action luôn nhìn thấy ở mọi admin viewport hỗ trợ.
- [ ] ID/name truncate trước action.
- [ ] Không tạo horizontal scroll toàn trang.

**Verification:**
- [ ] Visual check 1024/1280/1440 light/dark và geometry assertion.

**Dependencies:** F2.  
**Files có thể chạm:** `OpsOverviewPage.jsx`, `admin.css`, overview test.  
**Scope:** S.

### Checkpoint B — Layout stable

- [ ] Products, Assets, Reviews, Audit và Overview không stretch/clip.
- [ ] Light/dark và 1024/1280/1440 đã kiểm tra.
- [ ] Lint, unit, build, bundle pass.

## Phase 2 — State consistency và accessibility

### S1 — Chuẩn hóa loading và empty state

**Mô tả:** Dùng table skeleton giữ column geometry; phân biệt genuine empty và no-filter-results.

**Acceptance criteria:**
- [ ] Không còn loading text đơn độc trên core list pages.
- [ ] Genuine empty có create action; filtered empty có clear-filter action.
- [ ] Skeleton không gây layout shift đáng kể.

**Verification:**
- [ ] Test Products/Assets/Reviews ở loading, empty, filtered-empty và slow network.

**Dependencies:** F3.  
**Files có thể chạm:** primitive và tối đa 3 list screens; chia PR nếu vượt 5 file.  
**Scope:** M mỗi slice.

### S2 — Chuẩn hóa error, success và retry

**Mô tả:** Giữ request-id, sửa contrast retry và thống nhất copy/CTA/dismiss behavior.

**Acceptance criteria:**
- [ ] Retry đạt contrast text 4.5:1 và focus 3:1.
- [ ] Error không lộ internal detail và luôn có recovery phù hợp.
- [ ] Success toast không thay thế trạng thái cần đọc lâu.

**Verification:**
- [ ] Axe/contrast và browser retry success/failure pass.

**Dependencies:** R3, F2.  
**Files có thể chạm:** public CSS, error/retry components, locale, tests.  
**Scope:** M.

### S3 — Chuẩn hóa touch target và focus

**Mô tả:** Đưa mobile actions về 44px và admin desktop controls tối thiểu 32–36px; mọi icon button có accessible name.

**Acceptance criteria:**
- [ ] Language/grid/list controls đạt 44×44px.
- [ ] Admin target không nhỏ hơn 24×24px và có khoảng cách hợp lệ.
- [ ] Focus ring không bị clip trong table/modal/menu/topbar.

**Verification:**
- [ ] Playwright đo bounding box; keyboard-only pass navigation/dialog/menu.

**Dependencies:** F2, F3.  
**Files có thể chạm:** public/admin CSS, toggle components, accessibility E2E.  
**Scope:** M.

### S4 — Accessible-name contract cho DataTable

**Mô tả:** Bắt buộc caption hoặc `aria-label`, contextual action label và live pagination summary.

**Acceptance criteria:**
- [ ] Mọi core table có accessible name duy nhất.
- [ ] Row action đọc được tên resource, không chỉ “More actions”.
- [ ] Sort/pagination update được screen reader thông báo.

**Verification:**
- [ ] Axe và Playwright role assertions pass.

**Dependencies:** F3.  
**Files có thể chạm:** `DataTable.jsx`, `ActionMenu.jsx`, pagination primitive, tests; migrate screen theo PR nhỏ.  
**Scope:** M mỗi slice.

### Checkpoint C — State và a11y stable

- [ ] Core pages có state contract nhất quán.
- [ ] Axe không có serious/critical finding.
- [ ] Contrast và target-size acceptance pass.

## Phase 3 — Table workflow cho vận hành

### T1 — Pagination cho dataset lớn

**Mô tả:** Thêm page-size `20/50/100`, page navigation phù hợp và giữ state trong URL.

**Acceptance criteria:**
- [ ] Reload/back/forward giữ q/filter/sort/page/page-size.
- [ ] Offset reset khi filter/page-size đổi.
- [ ] Server giới hạn page size bằng allowlist.

**Verification:**
- [ ] Unit URL round-trip, backend validation và E2E search -> sort -> page -> back pass.

**Dependencies:** S4.  
**Files có thể chạm:** URL params, pagination primitive, một vertical list slice, backend route nếu cần.  
**Scope:** M.

### T2a — Row-selection và bulk-bar primitive

**Mô tả:** Xây selection state, select-all-on-page, selected row style và bulk bar độc lập với resource cụ thể.

**Acceptance criteria:**
- [ ] Select page/individual có trạng thái nhìn và đọc được.
- [ ] Space/keyboard chọn row mà không kích hoạt row action ngoài ý muốn.
- [ ] Primitive không giữ stale selection khi dataset identity thay đổi.

**Verification:**
- [ ] Unit selection reducer và component interaction test pass.

**Dependencies:** S4, T1.  
**Files có thể chạm:** `DataTable.jsx`, selection helper/hook, admin CSS, tests.  
**Scope:** M.

### T2b — Bulk API contract cho một action ưu tiên

**Mô tả:** Sau khi PM chọn resource/action, xây endpoint batch có validation, org scoping, audit và kết quả theo từng item.

**Acceptance criteria:**
- [ ] Request bị giới hạn số ID, reject ID sai và không vượt org scope.
- [ ] Response phân biệt succeeded/failed/skipped, không biến partial failure thành success mơ hồ.
- [ ] Mỗi thay đổi được ghi audit nhất quán.

**Verification:**
- [ ] Backend integration test cho success, partial failure, unauthorized và cross-org pass.

**Dependencies:** T2a và quyết định PM về bulk action.  
**Files có thể chạm:** một route, một service, validation schema/helper, integration test.  
**Scope:** M.

### T2c — Tích hợp bulk flow vào một list screen

**Mô tả:** Nối primitive T2a với API T2b trên resource đã chọn, có confirm và summary sau thao tác.

**Acceptance criteria:**
- [ ] Selection reset có chủ ý khi query/page đổi hoặc action hoàn tất.
- [ ] Confirm nêu số lượng và hậu quả; partial failure có recovery rõ.
- [ ] Mouse và keyboard hoàn thành được cùng một flow.

**Verification:**
- [ ] E2E select -> bulk action -> partial result -> refresh pass.

**Dependencies:** T2a, T2b.  
**Files có thể chạm:** một list screen, API client, locale, E2E test.  
**Scope:** M.

### T3 — Undo contract cho reversible actions

**Mô tả:** Chuẩn hóa archive/unpublish/remove có undo khi server cho phép; delete vĩnh viễn vẫn confirm rõ hậu quả.

**Acceptance criteria:**
- [ ] Undo toast nêu resource/action và thời hạn.
- [ ] Undo idempotent; lỗi undo có recovery/request-id.
- [ ] Không giả vờ undo cho irreversible delete.

**Verification:**
- [ ] E2E archive -> undo và expired/failed undo; audit log đúng.

**Dependencies:** S2.  
**Files có thể chạm:** undo primitive, một resource route/service/screen, tests.  
**Scope:** M theo resource.

### T4 — Chốt admin responsive policy

**Mô tả:** Chọn desktop-only, tablet read-only hoặc responsive đầy đủ; launch scope ít nhất phải có gate không dead end.

**Acceptance criteria:**
- [ ] Breakpoint/support policy có trong docs và UI copy.
- [ ] Gate nêu lý do, minimum width và đường quay lại phù hợp.
- [ ] Không có focus leak vào content ẩn.

**Verification:**
- [ ] E2E tại 768, 1023, 1024px và keyboard/screen-reader check.

**Dependencies:** S3.  
**Files có thể chạm:** `AdminApp.jsx`, admin CSS, locale, docs/test.  
**Scope:** M.

## Phase 4 — Product Visual Editor

### E1 — Giữ product/publish context khi đổi selection

**Mô tả:** Recompose inspector để selection details không thay thế product và publish context.

**Acceptance criteria:**
- [ ] Chọn hotspot vẫn thấy product identity, save state, publish readiness.
- [ ] Inspector có hierarchy Selection / Product / Publish rõ.
- [ ] Không mất unsaved state khi đổi selection hợp lệ.

**Verification:**
- [ ] E2E select -> edit -> switch -> save/publish; visual/keyboard check.

**Dependencies:** R2, F2.  
**Files có thể chạm:** `RightPanel.jsx`, `EditorLayout.jsx`, editor page, test.  
**Scope:** M.

### E2a — Chuẩn hóa state machine của hotspot placement

**Mô tả:** Tạo một state contract idle/armed/placing/complete/cancelled, tách khỏi hai entry point UI hiện tại.

**Acceptance criteria:**
- [ ] Transition hợp lệ được định nghĩa rõ; transition sai không tạo hotspot.
- [ ] Escape/cancel luôn trở về idle và dọn preview state.
- [ ] Complete tạo đúng một command có thể undo.

**Verification:**
- [ ] Unit test toàn bộ transition và duplicate-click edge case pass.

**Dependencies:** E1.  
**Files có thể chạm:** editor store/placement helper và unit tests.  
**Scope:** M.

### E2b — Hợp nhất hotspot placement UI vào canvas tool

**Mô tả:** Nối toolbar, canvas và panel vào state machine E2a; loại bỏ entry point cạnh tranh.

**Acceptance criteria:**
- [ ] Chỉ có một Add hotspot action chính.
- [ ] Armed/placing/cancelled state được thông báo bằng text và visual cue.
- [ ] Pointer và keyboard đều hoàn thành/hủy được placement.

**Verification:**
- [ ] E2E pointer/keyboard placement, cancel và undo pass.

**Dependencies:** E2a.  
**Files có thể chạm:** canvas toolbar, placer/scene, hotspot panel, E2E test.  
**Scope:** M.

### E3 — Publish Checklist thành recovery workflow

**Mô tả:** Mỗi publish issue có action dẫn tới field/panel/object cần sửa.

**Acceptance criteria:**
- [ ] Mỗi issue có action hoặc giải thích rõ không tự xử lý được.
- [ ] Action focus/select đúng control và dùng được bằng keyboard.
- [ ] Checklist cập nhật sau fix không cần reload.

**Verification:**
- [ ] Unit issue->action và E2E ít nhất ba issue types.

**Dependencies:** E1.  
**Files có thể chạm:** `PublishChecklist.jsx`, `publishChecklistActions.js`, editor page/store, tests.  
**Scope:** M.

### E4 — Hợp nhất undo/redo và command palette

**Mô tả:** Đối chiếu WIP hiện có, giữ một history source of truth và shortcut discoverable.

**Acceptance criteria:**
- [ ] Ctrl/Cmd+Z và redo tác động đúng command gần nhất xuyên panel/canvas.
- [ ] Toast/history không báo hai kết quả mâu thuẫn.
- [ ] Palette hiển thị shortcut/disabled reason và không phá input typing.

**Verification:**
- [ ] Unit history/coalescing, E2E cross-panel undo/redo, Windows/macOS mapping.

**Dependencies:** E2b, E3.  
**Files có thể chạm:** editor store, palette, undo toast, editor page, tests.  
**Scope:** M.

### E5 — Keyboard alternative cho drag và 3D actions

**Mô tả:** Bổ sung nudge/numeric controls và focus-safe actions cho thao tác pointer-only.

**Acceptance criteria:**
- [ ] Selection chính có thể điều chỉnh không dùng drag.
- [ ] Shortcut không bắt phím khi focus ở input/textarea/select.
- [ ] Shortcut help mô tả canvas actions.

**Verification:**
- [ ] Keyboard-only E2E select, adjust, save, cancel; axe/focus check editor.

**Dependencies:** E4.  
**Files có thể chạm:** toolbar/scene, form panel, shortcut help, tests.  
**Scope:** M.

### Checkpoint D — Editor usable

- [ ] Editor mở được với current/legacy product.
- [ ] Selection, placement, checklist, undo/redo và keyboard flow pass.
- [ ] Không mất dữ liệu hoặc duplicate command trong E2E.

## Phase 5 — Public polish và content readiness

### P1 — Sửa mobile hero và controls

**Mô tả:** Giảm H1 mobile, spacing hero và bỏ full-width language pill awkward.

**Acceptance criteria:**
- [ ] H1 khoảng `36/38px`, không chiếm phần lớn first viewport ở 375px.
- [ ] Language và grid/list controls đạt 44×44px.
- [ ] Không horizontal overflow ở 320/375/390px.

**Verification:**
- [ ] Screenshot public home/catalog và Lighthouse/axe regression check.

**Dependencies:** F2, S3.  
**Files có thể chạm:** public CSS/component và visual/a11y test.  
**Scope:** M.

### P2a — Media fallback không hiển thị broken-image icon

**Mô tả:** Chuẩn hóa loading/error/fallback cho thumbnail và public product media mà không che lỗi dữ liệu khỏi monitoring.

**Acceptance criteria:**
- [ ] Image load failure hiển thị fallback có chủ đích và alt phù hợp.
- [ ] Client ghi telemetry sanitized cho media lỗi, không retry vô hạn.
- [ ] Layout card không shift khi ảnh lỗi.

**Verification:**
- [ ] Component/browser test image success, timeout và 404 pass.

**Dependencies:** R3.  
**Files có thể chạm:** public media/card component, public CSS, tests.  
**Scope:** M.

### P2b — Publish content policy và staging audit report

**Mô tả:** Chốt required content/media cho published product và tạo báo cáo read-only để content owner dọn staging set.

**Acceptance criteria:**
- [ ] Publish validation flag/chặn đúng theo policy PM đã duyệt.
- [ ] Audit report liệt kê product ID/slug và loại lỗi, không chứa secret/public URL sai contract.
- [ ] Report chạy read-only mặc định và có hướng dẫn remediation.

**Verification:**
- [ ] Backend validation tests và audit trên staging snapshot pass.

**Dependencies:** E3, quyết định content policy.  
**Files có thể chạm:** publish validation service/test, audit script, runbook.  
**Scope:** M.

## Phase 6 — Release gates

### Q1 — Visual regression cho critical screens

**Mô tả:** Baseline public home/catalog/error và admin Products/Assets/Reviews/Overview/Editor ở viewport hỗ trợ.

**Acceptance criteria:**
- [ ] Baseline có light/dark và dữ liệu deterministic.
- [ ] Layout diff vượt threshold làm CI fail.
- [ ] Font/animation/network được ổn định để tránh flaky diff.

**Verification:**
- [ ] Chạy screenshot suite hai lần liên tiếp cùng kết quả.

**Dependencies:** F4, S1–S4, E5, P1.  
**Files có thể chạm:** Playwright specs/config/snapshots.  
**Scope:** M theo nhóm screen.

### Q2 — Accessibility gate

**Mô tả:** Dùng `@axe-core/playwright` hiện có cho core routes, thêm target-size/focus assertions.

**Acceptance criteria:**
- [ ] Không serious/critical axe violation.
- [ ] Contrast, accessible name, focus return và keyboard path được kiểm chứng.
- [ ] Không blanket-disable rule; exception phải có owner/deadline.

**Verification:**
- [ ] Accessibility spec pass trong CI ở public/admin/editor.

**Dependencies:** S2–S4, E5, P1.  
**Files có thể chạm:** accessibility spec và helpers.  
**Scope:** M.

### Q3 — Core journey E2E trên current + legacy fixtures

**Mô tả:** Login -> create product -> attach asset -> edit -> publish -> public view -> archive/undo.

**Acceptance criteria:**
- [ ] Journey pass với clean và legacy fixture.
- [ ] Không request 5xx, console error hoặc broken asset.
- [ ] DB/R2 mock cô lập, không dùng production credentials.

**Verification:**
- [ ] Chạy riêng ba lần không flaky và pass trong `test:e2e:ci`.

**Dependencies:** R4, T3, E5, P2a, P2b.  
**Files có thể chạm:** E2E spec, DB fixtures, Playwright config nếu cần.  
**Scope:** M.

### Q4 — Khóa root release gate và go/no-go checklist

**Mô tả:** Đưa backend, frontend, bundle, i18n, accessibility, visual và core journey vào `release:verify`.

**Acceptance criteria:**
- [ ] `npm run release:verify` pass từ clean checkout + clean test DB.
- [ ] Migration readiness, R2/worker config và staging smoke có evidence.
- [ ] Rollback, monitoring và launch-day owner được ghi rõ.

**Verification:**
- [ ] Full gate pass; log/artifact gắn commit SHA; Product/Design/Engineering/QA ký GO.

**Dependencies:** Q1, Q2, Q3.  
**Files có thể chạm:** `scripts/release-verify.js`, root scripts, release docs.  
**Scope:** M.

## 7. Timeline và ownership gợi ý

| Tuần | Trọng tâm | Owner chính |
|---|---|---|
| 1 | R0–R4: runtime, legacy data, migration | Backend + QA |
| 2 | F1–F4: tokens, layout, table geometry | Frontend + Product Design |
| 3 | S1–S4, T1: states, a11y, pagination | Frontend + QA |
| 4 | T2–T4, E1: bulk/undo/policy/inspector | Frontend + PM |
| 5 | E2–E5, P1–P2 | Frontend + Design + QA |
| 6 | Q1–Q4, staging soak, GO/NO-GO | Toàn đội |

Ước tính giả định 2 frontend, 1 backend, 1 QA và Designer/PM part-time. Một frontend duy nhất nên dự kiến 10–14 tuần.

## 8. Rủi ro và mitigation

| Rủi ro | Mức | Giảm thiểu |
|---|---|---|
| Working tree có thay đổi chồng lấn | Cao | R0 ownership map, diff nhỏ, không revert ngoài scope |
| Clean DB không phản ánh record cũ | Cao | Legacy fixture + backfill + Q3 dual dataset |
| Fix UI trước token gây làm lại | Trung bình | F2 trước F3/S/T; F1 là hotfix độc lập |
| Bulk action mở rộng backend | Cao | Tách primitive/API/screen; authz/audit test trước UI |
| Editor refactor gây mất state | Cao | E1–E5 vertical slice, E2E sau từng task |
| Visual test flaky do 3D/font | Trung bình | Deterministic fixture, reduced motion, asset-ready signal |
| Content không kịp dọn | Cao | P2 report sớm và publish policy |
| Mobile admin làm phình scope | Trung bình | T4 chốt policy; full mobile để post-launch |

## 9. Câu hỏi cần chốt trước Phase 3

1. Launch v1 giữ admin desktop-only hay cần tablet read-only?
2. Bulk action nào cần trước launch: archive, validate asset, publish hay export?
3. Published product bắt buộc cover/gallery/model ở mức nào?
4. Record legacy lỗi sẽ tự backfill, quarantine hay chặn publish?
5. Ai ký GO cuối và ai chịu trách nhiệm rollback/monitoring?

## 10. GO criteria

- Không còn P0/P1 issue mở trong core journey.
- Không có unhandled 5xx trên current + legacy release fixtures.
- `release:verify` pass từ clean environment.
- Axe không serious/critical; contrast và target-size cốt lõi pass.
- Không broken media/placeholder-quality content trong staging publish set.
- Staging soak tối thiểu 24 giờ không có spike error mới.
- Có rollback plan, monitoring dashboard và owner trực launch.
