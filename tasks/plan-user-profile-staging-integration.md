# Kế hoạch tích hợp User Profile lên staging an toàn

Created: 2026-07-18
Source: `docs/16_USER_PROFILE_SYSTEM_SPEC.md`, `docs/06_DEPLOYMENT.md`
Scope: chỉ tích hợp branch User Profile với `origin/main`, staging verification và rollout theo feature flag. Không chạm worktree `C:\Study\showroom` đang có thay đổi PRD chưa commit.

## Trạng thái đã xác minh

- `codex/user-profile-system` có 54 commit chưa nằm trong `origin/main`; `origin/main` có 1 commit chưa nằm trong feature branch (`d3acb69c`).
- Staging service đang live một deploy cũ và deploy mới nhất thất bại; capability endpoint hiện timeout.
- Staging có các biến R2 cần thiết, nhưng chưa khai báo năm account feature flags nên tất cả mặc định tắt.
- Chưa có CUSTOMER smoke credential. Không log, commit hoặc hiển thị credential.

## Quyết định bắt buộc

- Không chuyển trực tiếp staging sang `codex/user-profile-system`: làm vậy bỏ commit Admin mới trên `main`.
- Tạo nhánh integration mới từ `origin/main`; giữ feature branch và `main` nguyên vẹn để rollback/review.
- Deploy staging với mọi account flag `false`. Migration additive được áp dụng trước khi bật bất kỳ flag nào.
- Không chạy script R2 public pilot cũ làm bằng chứng avatar private; dùng kiểm tra owner-scoped private avatar có cleanup thay thế.

## Phase 1 — Khóa baseline tích hợp

1. Fetch `origin/main`, xác nhận worktree chính vẫn dirty nhưng không bị đụng.
2. Tạo worktree mới từ `origin/main`, branch `codex/user-profile-staging-integration`.
3. Cherry-pick/rebase toàn bộ tập commit User Profile; không dùng force-push hoặc reset hard.
4. Nếu xung đột ở Admin shell/profile/account pages, giải quyết theo API contract hiện có và thêm regression test.

Acceptance:

- Nhánh integration chứa cả `d3acb69c` và User Profile.
- Không có file PRD uncommitted từ workspace chính xuất hiện trong diff.
- `git diff --check origin/main...HEAD` sạch.

## Phase 2 — Gate cục bộ sau tích hợp

1. Chạy migration readiness và full `npm run release:verify` với PostgreSQL cô lập.
2. Chạy audit backend/frontend/Worker, ghi rõ advisory Prisma CLI hiện hữu nếu còn.
3. Chạy review diff tập trung vào Admin authorization, cookie/CSRF, R2 private keys và feature defaults.

Acceptance:

- Release gate pass trên nhánh integration.
- Không có high/critical reachable vulnerability.
- CUSTOMER vẫn bị chặn trước mọi Admin handler; STAFF workflow cũ pass.

## Phase 3 — Deploy staging, không bật tính năng

Precondition: người dùng phê duyệt push/deploy staging và có backup database staging gần đây.

1. Push branch integration; mở PR hoặc deploy commit chính xác theo quy trình Render.
2. Đảm bảo migration deploy thành công.
3. Explicitly cấu hình năm flag false: registration, profile, avatar, library, history.
4. Xác minh `/api/live`, `/api/ready`, `/api/health`, Admin login và capability booleans.

Acceptance:

- Staging phục hồi từ timeout và báo health 200.
- Account capability contract hợp lệ, toàn bộ flag false.
- PRD/Admin hiện tại không regression khi feature tắt.

Rollback: giữ flags false; nếu backend không healthy, rollback deploy về deploy live gần nhất. Không drop bảng migration.

## Phase 4 — Staging storage và quyền

1. Kiểm tra R2 connectivity bằng capability chỉ đọc.
2. Dùng CUSTOMER test riêng để upload một avatar PNG tổng hợp, lấy avatar qua owner-only profile, thử cross-account denial, xóa avatar và xác nhận cleanup.
3. Chỉ thực hiện test object nếu prefix private, định danh ngẫu nhiên và cleanup `finally` đã được kiểm chứng; không dùng public asset pilot làm bằng chứng private-avatar.
4. Xác minh signed-read TTL 300 giây và DB giữ relative key, không URL public.

Acceptance:

- Không có object test còn lại sau pass/fail.
- Không có public URL/key/signed URL xuất hiện trong log/evidence.
- R2 lỗi thì avatar flag giữ false.

## Phase 5 — Smoke theo feature flag

1. Provision một CUSTOMER smoke synthetic và một STAFF least-privilege riêng; lưu credentials trong provider secret, không trong repo.
2. Bật `CUSTOMER_REGISTRATION_ENABLED`, `ACCOUNT_PROFILE_ENABLED` và `ACCOUNT_LIBRARY_ENABLED`; chạy `npm run staging:account`.
3. Bật `ACCOUNT_HISTORY_ENABLED`; lặp smoke và xác minh disable/clear history.
4. Bật `PROFILE_AVATAR_ENABLED` chỉ sau Phase 4; chạy avatar lifecycle riêng.
5. Sau mỗi bước theo dõi health, 401/403, 5xx và latency; rollback bằng flag tương ứng nếu vượt ngưỡng.

Acceptance:

- CUSTOMER và STAFF cookie/CSRF smoke pass.
- Customer không có Admin capability; Staff không vào account customer surface.
- Flags tắt độc lập và dữ liệu additive còn nguyên.

## Phase 6 — Quyết định rollout

1. Cập nhật `tasks/evidence/user-profile/phase-0-preflight.md` và `phase-6-release.md` bằng kết quả staging, không chứa secret.
2. Review 24 giờ cho error rate, latency, audit/log sanitization và cleanup queue.
3. Người phụ trách Product/Security/Operations duyệt rollout; nếu không đủ bằng chứng thì giữ flags false.

## Rủi ro và giảm thiểu

| Rủi ro | Giảm thiểu |
| --- | --- |
| Staging chạy deploy cũ/thất bại | Khôi phục health trước khi smoke; không suy luận từ dashboard status một mình. |
| Branch thiếu commit PRD/Admin mới | Nhánh integration bắt đầu từ `origin/main`, không deploy feature branch trực tiếp. |
| R2 test để lại object | Prefix private riêng, cleanup trong `finally`, kiểm tra tồn tại sau test. |
| Cookie cross-site không gửi lại | Xác minh `SameSite=None; Secure` theo topology frontend/backend thực tế. |
| Rollout làm ảnh hưởng Admin | Flags mặc định false, Staff smoke trước Customer, rollback bằng flags. |
