# Phase 2 - Profile Evidence

Status: LOCAL_COMPLETE
Updated: 2026-07-18
Spec: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Plan: tasks/plan-user-profile-system.md

## Execution identity

- Branch/worktree/base: `codex/user-profile-system`; `C:\Study\showroom-user-profile`; `40c15fea`.
- Relevant commits: e7536af7, 649781b3, 79d9d3c1, b9586182, 9034f81a, 1b7b0584, 765a1763.
- Implemented tasks: P2.1-P2.4.

## Changes and decisions

- Owner-scoped GET/PATCH serializer with strict allowlist; email, account type and STAFF role/org context remain read-only.
- Signed-in server preferences hydrate locale/theme/timezone; anonymous preferences retain existing local behavior.
- Customer and Staff use separate route shells over the same profile contract and private-avatar URL resolver.

## Verification

| Command | Exit | Result |
| --- | ---: | --- |
| focused backend profile integration tests | 0 | owner scope, validation, serialization, timeout/session cases pass |
| focused frontend profile/API/preferences tests | 0 | included in full 729-test unit gate |
| frontend lint, i18n, build, bundle | 0 | pass; 68 chunks within budget |
| account lifecycle Playwright | 0 | profile edit/preferences and Staff isolation pass |

## Security, rollback, and deferred work

- Backend session actor is authoritative; CUSTOMER cannot enter Admin handlers and neither account type can write role/org/email/accountType through profile.
- `ACCOUNT_PROFILE_ENABLED=false` hides/rejects the feature without deleting additive profile rows.
- No profile work remains locally; staging cookie/storage verification remains external and is recorded in Phase 6.
