# Phase 5 - Personal Library Evidence

Status: LOCAL_COMPLETE
Updated: 2026-07-18
Spec: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Plan: tasks/plan-user-profile-system.md

## Execution identity

- Branch/worktree/base: `codex/user-profile-system`; `C:\Study\showroom-user-profile`; `40c15fea`.
- Relevant commits: 077c218a, fae91001, c9d0be5f, f7de1e89, 6e582ea9, 402738b5, b86dc2f7, dc04a867, a29e1d13.
- Implemented tasks: P5.1-P5.6 and P6.1a-P6.1b.

## Changes and decisions

- Explicit owner-scoped favorite/history rows with stable pagination, availability filtering and idempotent mutations.
- Viewer records only after a successful public product/showroom load; failures are isolated from 3D rendering.
- A non-sensitive local session hint suppresses anonymous `/me` probes; cookie-backed backend authorization remains authoritative.
- History opt-out locks the profile row and transactionally clears history, preventing racing writes after disable.

## Verification

| Command | Exit | Result |
| --- | ---: | --- |
| focused favorites/history/privacy backend tests | 0 | owner isolation, recency, idempotence and race/opt-out pass |
| focused frontend library/privacy tests | 0 | states, pagination, removal/clear, failure isolation pass |
| account lifecycle Playwright | 0 | favorite, recent view, clear and disable pass |
| full public/viewer E2E | 0 | 60/60 including anonymous smoke paths |

## Security and rollback evidence

- CUSTOMER-only guards precede handlers; public target checks prevent private/unpublished target exposure.
- CSRF protects every mutation; the hint stores only literal `1`, never credentials, permissions or identifiers.
- `ACCOUNT_LIBRARY_ENABLED` and `ACCOUNT_HISTORY_ENABLED` default false; disabling flags retains rows, while explicit privacy opt-out deletes only the owner's history.
