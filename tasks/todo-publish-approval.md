# Phase 7 Publish Approval — Todo

Nguồn: [tasks/plan-publish-approval.md](plan-publish-approval.md) ·
Spec: [docs/10_PUBLISH_APPROVAL_SPEC.md](../docs/10_PUBLISH_APPROVAL_SPEC.md).
Tạo 2026-07-09. Đánh dấu `[x]` khi task + verify của nó xanh.

## Phase 1 — Schema & Permission Foundation
- [x] T1.1 Schema PublishReview (additive) — model + 2 enum, migration `20260709120000_add_publish_review`; test `backend/test/publishReviewSchema.test.js` (222/222 backend suite pass, +5 mới). Commit `784927d2`.
- [ ] T1.2 Permission catalog + publishPolicy-aware derivePermissions + canAccessResource "publish" action
- [ ] ▣ CHECKPOINT A — prisma validate pass; test cũ xanh không sửa; test mới cho REQUIRE_APPROVAL xanh

## Phase 2 — Product Review Workflow (Backend)
- [ ] T2.1 publishReviewService.js — create/list/draftHash/stale
- [ ] T2.2 Product submit-for-review `POST /:id/reviews`
- [ ] T2.3 Product approve (atomic publish) + vá gap scoping route `/publish`
- [ ] T2.4 Reject / Cancel
- [ ] T2.5 Queue endpoint `GET /api/admin/publish-reviews`
- [ ] T2.6 Override-publish
- [ ] T2.7 Audit wiring (describeAuditedMutation)
- [ ] ▣ CHECKPOINT B — full Product lifecycle integration xanh; cross-org + DIRECT-bypass test xanh; regression `/publish` cũ xanh

## Phase 3 — Product Frontend
- [ ] T3.1 adminApi.js client functions
- [ ] T3.2 Nút submit/publish điều kiện + trạng thái review
- [ ] T3.3 Trang `/admin/publish-reviews`
- [ ] T3.4 i18n + e2e smoke
- [ ] ▣ CHECKPOINT C — release:verify xanh toàn bộ

## Phase 4 — Showroom (tái dùng PublishReview)
- [ ] T4.1 Showroom backend endpoints (mirror)
- [ ] T4.2 Showroom frontend mirror
- [ ] ▣ CHECKPOINT D — release:verify xanh full + staging read/write smoke lại
