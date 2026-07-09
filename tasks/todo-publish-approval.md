# Phase 7 Publish Approval — Todo

Nguồn: [tasks/plan-publish-approval.md](plan-publish-approval.md) ·
Spec: [docs/10_PUBLISH_APPROVAL_SPEC.md](../docs/10_PUBLISH_APPROVAL_SPEC.md).
Tạo 2026-07-09. Đánh dấu `[x]` khi task + verify của nó xanh.

## Phase 1 — Schema & Permission Foundation
- [x] T1.1 Schema PublishReview (additive) — model + 2 enum, migration `20260709120000_add_publish_review`; test `backend/test/publishReviewSchema.test.js` (222/222 backend suite pass, +5 mới). Commit `784927d2`.
- [x] T1.2 Permission catalog + publishPolicy-aware derivePermissions + canAccessResource "publish" action — 4 permission mới, `ORG_EDITOR.org.content.publish` giờ điều kiện theo `publishPolicy` (mặc định DIRECT = tương thích ngược); `authService.js`/`sessionService.js` truyền `membership.organization.publishPolicy`. Test: `authPrimitives.test.js` + `authz.test.js` (230/230 backend suite, +8 mới, 1 test cũ SYSTEM_EDITOR cập nhật đúng theo spec).
- [x] ▣ CHECKPOINT A — prisma validate pass (T1.1); test cũ xanh (chỉ 1 assertion SYSTEM_EDITOR cập nhật có chủ đích theo spec, không phải regression); test mới cho REQUIRE_APPROVAL xanh.

## Phase 2 — Product Review Workflow (Backend)
- [x] T2.1 publishReviewService.js — create/list/draftHash/stale; test `backend/test/publishReviewService.test.js` (239/239 backend suite, +9 mới)
- [x] T2.2 Product submit-for-review `POST /:id/reviews` — gate `org.content.submit_publish`, 400 khi org không REQUIRE_APPROVAL hoặc content shared/system, 404 cross-org, 409 khi đã có review active, 400 khi draft invalid. Test `backend/test/publishReviewProduct.integration.test.js` (245/245 backend suite, +6 mới).
- [x] T2.3 Product approve (atomic publish) + vá gap scoping route `/publish` — `POST /:id/reviews/:reviewId/approve` gate `review_publish`, validate draftHash (lệch → STALE + 409), reject nếu review không SUBMITTED (409), 404 cross-org/review sai target. Vá `/publish` cũ: thêm `requireProductExists(id, actor, "publish")` còn thiếu từ trước — ORG_EDITOR org REQUIRE_APPROVAL giờ 403 đúng ý, ORG_ADMIN/DIRECT không đổi. Phát hiện + sửa bug lồng transaction (`publishProductDraft` tự mở `$transaction` riêng, không nhận transaction client lồng được) — đổi thành 2 lời gọi tuần tự thay vì `prisma.$transaction` bọc ngoài. Test: 252/252 backend suite (+7 mới, bao gồm 2 test regression cho route `/publish`).
- [x] T2.4 Reject / Cancel — `POST /:id/reviews/:reviewId/{reject,cancel}`. Reject: chỉ reviewer (`review_publish`/`system.publish.review`), không phải submitter tự reject. Cancel: submitter chính họ HOẶC reviewer. Cả 2 chỉ áp dụng khi review đang SUBMITTED (409 nếu không). Rút helper `loadProductReview`/`canReviewOrReject` dùng chung với approve. Test: 258/258 backend suite (+6 mới).
- [x] T2.5 Queue endpoint `GET /api/admin/publish-reviews` — MỚI `adminPublishReviewRoutes.js`, mount ở server.js. Gate `org.content.review_publish` (own-org) hoặc `system.publish.review` (cross-org). Dùng `parsePagination` (limit/offset) thay vì `cursor=` trong spec draft — nhất quán với mọi list endpoint khác trong repo, quyết định kỹ thuật nhỏ không cần hỏi lại. Test: 263/263 backend suite (+5 mới).
- [x] T2.6 Override-publish — `POST /:id/reviews/:reviewId/override-publish` gate `system.publish.override`. Force-publish draft hiện tại bất kể draftHash/status (SUBMITTED/STALE/REJECTED), chặn nếu đã PUBLISHED/CANCELED (409). Test: 266/266 backend suite (+3 mới).
- [x] T2.7 Audit wiring (describeAuditedMutation) — 5 action `publish_review.{submit,approve,reject,cancel,override_publish}`. Rút gọn từ 7 xuống 5 action so với spec draft: `AuditEvent.requestId @unique` khiến 1 request chỉ ghi được 1 event — `publish`/`stale` không tách action riêng mà gộp vào `metadata.resultStatus` của event `approve` (đã cập nhật spec §Audit Events). Test: 267/267 backend suite (+1 mới, verify cả 5 action đều ghi đúng targetType=Product, reviewId, organizationId).
- [x] ▣ CHECKPOINT B — full Product lifecycle integration xanh (267/267); cross-org + DIRECT-bypass test xanh; regression `/publish` cũ xanh; audit wiring xanh.

## Phase 3 — Product Frontend
- [x] T3.1 adminApi.js client functions — `listProductReviews`, `submitProductReview`, `approveProductReview`, `rejectProductReview`, `cancelProductReview`, `overrideProductReview`, `listPublishReviews`.
- [x] T3.2 Nút submit/publish điều kiện + trạng thái review — Không dùng React Testing Library (repo không có, không cài thêm) — tách logic quyết định thuần (`publishReviewLogic.js`: canPublishDirect/canSubmitForReview/findActiveReview/findLastResolvedReview) unit-test riêng theo đúng pattern `accountNav.test.js` có sẵn (11/11 pass, đăng ký vào `test:unit`). Thread `me` prop qua AdminApp→ProductVisualEditorPage→EditorHeader→PublishButton. i18n en/vi thêm luôn (cần cho UI render). Verify: test:unit 394/394, lint, build, check:i18n, check:bundle đều xanh. **Chưa verify qua browser thật** — để T3.4 e2e phủ.
- [x] T3.3 Trang `/admin/publish-reviews` — `PublishReviewsPage.jsx` (list + filter status/targetType + approve/reject/cancel inline), route + nav item (`anyPermission: ["org.content.review_publish","system.publish.review"]`) trong AdminApp.jsx, i18n en/vi. Sửa 1 bug lint thật khi viết (setState đồng bộ trong effect) bằng cách theo đúng pattern `loaded`-derive có sẵn ở `useList`. Sửa luôn thứ tự tham số sai của `listPublishReviews` (đã viết nhầm `(params, adminApiKey)`, đúng convention repo là `(adminApiKey, params)`) trước khi trang này kịp dùng sai. Verify: test:unit 394/394, lint, build, check:i18n, check:bundle đều xanh.
- [ ] T3.4 e2e smoke (i18n đã làm ở T3.2)
- [ ] ▣ CHECKPOINT C — release:verify xanh toàn bộ

## Phase 4 — Showroom (tái dùng PublishReview)
- [ ] T4.1 Showroom backend endpoints (mirror)
- [ ] T4.2 Showroom frontend mirror
- [ ] ▣ CHECKPOINT D — release:verify xanh full + staging read/write smoke lại
