# Phase 1 - Identity Evidence

Status: LOCAL_COMPLETE
Updated: 2026-07-18
Spec: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Plan: tasks/plan-user-profile-system.md

## Execution identity

- Branch: codex/user-profile-system
- Worktree: C:\Study\showroom-user-profile
- Base commit: 40c15fea
- Relevant commits/diff: d9fdfeb, 62c58d0, d4172b2, 528a22e, dbca1b1, b5c1705, c90648d
- Implemented tasks: P1.1-P1.7b local implementation and browser verification complete.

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
| frontend full unit | 0 | 729 passed |
| frontend i18n/lint/build/bundle | 0 | pass; 68 chunks within gate |
| frontend dependency audit | 0 | 0 vulnerabilities |
| `npm run test:e2e:ci` | 0 | 60 passed, including registration/login and STAFF isolation |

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

- Real staging cookie/SameSite flow remains pending Phase 6; local browser lifecycle is complete.
- Registration identifier limiter is bypassed only under `NODE_ENV=test`; configuration is unit tested.

## Remaining risk and next allowed task

- Remaining risk: staging deployment has not been authorized or exercised.
- Next task: external staging smoke after credentials and approval are supplied.
- Human decision required: staging enablement/rollout only.
