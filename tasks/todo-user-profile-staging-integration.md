# Checklist — User Profile staging integration

- [ ] Được phê duyệt push/deploy staging và xác nhận backup staging.
- [ ] Tạo worktree/branch integration từ `origin/main`.
- [ ] Tích hợp User Profile, giải quyết conflict và review diff.
- [ ] Full release gate pass trên nhánh integration.
- [ ] Push branch integration và deploy staging với 5 flags explicit `false`.
- [ ] Health, Admin smoke và capability contract pass.
- [ ] Private R2 avatar contract pass với cleanup xác minh.
- [ ] CUSTOMER/STAFF synthetic smoke credentials được provision qua secret store.
- [ ] Flag rollout theo từng lớp và smoke pass.
- [ ] Evidence staging, monitoring window và human rollout decision được ghi lại.
