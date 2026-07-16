# Production Launch Readiness — Todo

Ngày lập: 2026-07-16. Chi tiết xem `tasks/plan-production-launch-remediation.md`.

Legend: `[ ]` chưa làm · `[~]` đang làm · `[x]` hoàn thành · `[!]` blocked.

## Phase 0 — Runtime blockers

- [ ] R0 Baseline và ownership working tree.
- [ ] R1 Regression test Product Editor 500.
- [ ] R2 Sửa contract dữ liệu Product Editor.
- [ ] R3 Tái hiện và sửa Public Products 500.
- [ ] R4 Backfill/migration legacy có dry-run.
- [ ] Checkpoint A: current + legacy không còn core 5xx.

## Phase 1 — Foundation và layout

- [ ] F1 Sửa `.admin-list-page` grid stretch.
- [ ] F2 Chốt spacing/radius/type/control/elevation tokens.
- [ ] F3 Chuẩn hóa toolbar/table geometry và sticky header.
- [ ] F4 Sửa clipping ở Ops Overview.
- [ ] Checkpoint B: admin ổn ở 1024/1280/1440, light/dark.

## Phase 2 — State và accessibility

- [ ] S1 Chuẩn hóa table skeleton và empty/no-results.
- [ ] S2 Chuẩn hóa error/success/retry; sửa contrast.
- [ ] S3 Chuẩn hóa touch target và focus.
- [ ] S4 Accessible-name contract cho DataTable.
- [ ] Checkpoint C: axe không serious/critical; state contract nhất quán.

## Phase 3 — Table workflow

- [ ] T1 Page-size/page navigation và URL persistence.
- [ ] T2a Row-selection/bulk-bar primitive.
- [ ] T2b Bulk API có validation/authz/audit.
- [ ] T2c Áp dụng bulk flow cho resource được PM chọn.
- [ ] T3 Undo contract cho reversible actions.
- [ ] T4 Chốt admin responsive policy.

## Phase 4 — Product Visual Editor

- [ ] E1 Giữ product/publish context khi đổi selection.
- [ ] E2a Chuẩn hóa state machine của hotspot placement.
- [ ] E2b Hợp nhất hotspot placement UI vào canvas tool.
- [ ] E3 Publish Checklist thành recovery workflow.
- [ ] E4 Hợp nhất undo/redo và command palette.
- [ ] E5 Keyboard alternative cho drag/3D actions.
- [ ] Checkpoint D: editor current/legacy, pointer/keyboard đều pass.

## Phase 5 — Public/content readiness

- [ ] P1 Sửa mobile hero và language/view controls.
- [ ] P2a Media fallback không render broken-image icon.
- [ ] P2b Publish/content audit policy và staging report.

## Phase 6 — Release gates

- [ ] Q1 Deterministic visual regression suite.
- [ ] Q2 Axe/keyboard/target-size gate.
- [ ] Q3 Core journey E2E cho current + legacy fixtures.
- [ ] Q4 Tích hợp mọi gate vào `npm run release:verify`.
- [ ] Staging soak tối thiểu 24 giờ.
- [ ] Product/Design/Engineering/QA ký GO/NO-GO.

## Post-launch backlog

- [ ] Saved views và advanced filters.
- [ ] Global cross-resource search/command workflow.
- [ ] Column visibility/resize/reorder và density preference.
- [ ] Mobile admin hoặc tablet read-only đầy đủ.
- [ ] Virtualization cho dataset lớn.
- [ ] Progressive 3D loading và asset-quality diagnostics.
- [ ] Analytics, onboarding và contextual help.
