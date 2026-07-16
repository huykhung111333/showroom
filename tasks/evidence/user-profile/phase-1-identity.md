# Phase 1 - Identity Evidence

Status: IN_PROGRESS
Updated: 2026-07-16
Spec: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Plan: tasks/plan-user-profile-system.md

## Execution identity

- Branch: codex/user-profile-system
- Worktree: C:\Study\showroom-user-profile
- Base commit: 40c15fea
- Relevant commits/diff: d9fdfeb, 62c58d0, d4172b2, 528a22e, dbca1b1, b5c1705, c90648d
- Implemented tasks: P1.1-P1.7b local implementation; E2E checkpoint pending.

## Changes

- Database/migration: `20260716120000_add_account_type_and_profile` additive STAFF default/backfill and one-to-one profile.
- Backend: account-type actors/guards, STAFF invariant, flags/rates/capabilities, CUSTOMER auth.
- Frontend: lazy account shell, vi/en login/register, capability/session boot, credentialed CSRF client.
- Storage/Worker: unchanged.

## Verification

| Command | Exit | Result |
| --- | ---: | --- |
| migration deploy + `test/userProfileSchema.test.js` | 0 | 2 passed |
| focused STAFF auth/session | 0 | 23 passed |
| `test/userRoutes.integration.test.js` | 0 | 9 passed |
| `test/accountFeatureConfig.test.js` | 0 | 7 passed |
| `test/accountAuth.integration.test.js` | 0 | 2 passed |
| frontend account focused tests | 0 | 11 passed |
| frontend full unit | 0 | 679 passed |
| frontend i18n/lint/build/bundle | 0 | pass; 60 chunks within gate |
| frontend dependency audit | 0 | 0 vulnerabilities |

## Security and authorization evidence

- CUSTOMER/Admin isolation: server derives account type from session; Admin and legacy mutation denial covered.
- Owner isolation: registration payload is strict and cannot set owner, account type, role, or organization.
- CSRF/session behavior: cookie auth and double-submit CSRF reused; raw token never returned.
- Input/storage validation: normalized email, shared password policy, strict Zod bodies, bounded flags/rates.

## Rollback evidence

- Feature flag disabled: all five flags default false; registration returns 404 when unavailable by configuration.
- Data retained: additive migration only; disabling capabilities does not delete rows.
- UI hidden: account registration follows backend capability.

## Unverified or deferred

- CUSTOMER browser E2E and real staging cookie/SameSite flow remain pending Phase 6.
- Registration identifier limiter is bypassed only under `NODE_ENV=test`; configuration is unit tested.

## Remaining risk and next allowed task

- Remaining risk: phase-wide full gates must be rerun after all concurrent Phase 1 changes settle.
- Next task: P2.1 profile API and P2.2-P2.4 profile UI.
- Human decision required: none for local implementation.
