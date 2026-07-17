# Implementation Plan: User Profile And Customer Account System

Source: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Created: 2026-07-16.
Status: Autonomy-hardened; implementation waits for final human approval and preconditions.

This feature-specific plan does not replace tasks/plan.md, which currently tracks the Admin Console redesign.

## Overview

Deliver public CUSTOMER accounts and self-service profiles while preserving existing STAFF Admin behavior. Work is split into deployable vertical slices: identity isolation, profile, avatar, security center, personal library, privacy, and rollout. Email/OAuth/MFA remain later reviewed specs.

## Architecture decisions

- One User table with mutually exclusive accountType.
- Backfill all existing users to STAFF; only register service creates CUSTOMER.
- Keep /api/admin/auth/* stable; add /api/account/auth/*.
- Add shared authenticated /api/profile/* without implying Admin capability.
- Preserve current role tables; services reject new multi-effective-role states.
- Store common preferences in one-to-one UserProfile.
- Use explicit product/showroom favorite and history tables.
- Store avatar outside Asset; persist avatarKey only and resolve short-lived URLs.
- Independently gate registration, profile, avatar, and library.

## Locked execution contract

- Use sharp for avatar decode, metadata stripping, orientation, resize, and WebP output.
- Private R2 read uses a 300-second presigned GetObject URL. Local read uses authenticated /api/profile/avatar-content. R2_PUBLIC_READ_ONLY disables avatar mutation.
- Track uploads in ProfileAvatarUpload with PENDING -> PROCESSING -> COMPLETED and terminal FAILED/EXPIRED/CANCELED states; 15-minute upload TTL and 24-hour staging cleanup eligibility.
- Hard delete cascades favorite/history; archive/unpublish retains but filters them.
- All five feature flags default false; backend capabilities drive frontend exposure.
- Rate limits and authorization behavior are exactly those in spec sections 21-22.
- Existing ambiguous roles are a stop condition, not an automatic migration.
- OAuth/email/MFA/export/closure/account conversion are outside this program's Definition of Done.

## Execution preconditions

1. Human approves the hardened spec/plan.
2. Commit or otherwise preserve this spec/plan/evidence template, then use a clean dedicated worktree/branch, or receive an explicit ownership map for overlapping dirty files.
3. Account audit is clean or every finding has a human-authored resolution.
4. Baseline STAFF auth tests pass.
5. Test database/migrations are available.
6. No concurrent migration touches identity or catalog relation tables.
7. Staging private R2 capabilities pass before PROFILE_AVATAR_ENABLED is turned on.

The repository is currently dirty with unrelated Admin/backend changes. Therefore implementation must not begin in the current worktree until precondition 2 is satisfied.

## Dependency graph

    Existing-role audit
      -> additive migration + STAFF backfill
        -> session actor + requireStaff/requireCustomer
          -> CUSTOMER register/login
          -> common profile
             -> customer/staff profile UI
             -> avatar lifecycle
                -> sharp review -> image pipeline -> avatar UI -> avatar E2E
             -> security center
          -> library schema/service
             -> public favorite actions -> viewer recency/E2E
             -> library UI -> privacy UI -> privacy verification
                -> rollout

Audit, migration, and actor guards are sequential. After profile contracts are stable, staff UI, customer UI, avatar work, and library work can proceed in independent coordinated sessions.

## Phase 0 - Preflight and contract lock

- P0.1 Audit existing system-role/membership combinations without mutation.
- P0.2 Add regression tests for current STAFF login, me, password change, session revocation, and representative Admin access.
- P0.3 Verify the locked storage contract: sharp, private-R2 signed read, authenticated local read, and public-read-only disable behavior.

Checkpoint:

- Non-secret audit report exists; no ambiguous user is silently changed.
- Existing STAFF auth tests pass.
- Storage/provider evidence matches the locked contract; otherwise execution stops.

## Phase 1 - Identity isolation and customer authentication

- P1.1 Add AccountType/UserProfile migration and STAFF backfill.
- P1.2 Expose accountType in session actor; add common, staff, customer guards.
- P1.3 Enforce mutually exclusive account/role invariants on Admin user writes.
- P1.4 Add bounded feature/rate configuration and anonymous account-capabilities endpoint.
- P1.5 Implement CUSTOMER register/login/logout/me backend behind flags and limiters.
- P1.6 Build lazy account shell, route resolution, and account API client from backend capabilities.
- P1.7a Build /account/register and /account/login form logic with focused tests.
- P1.7b Integrate bilingual locale, i18n tooling, and account auth styles.

Checkpoint:

- STAFF Admin smoke remains green.
- CUSTOMER register/login/logout/me works.
- CUSTOMER is denied across tested Admin route classes.
- Registration flag disables signup without affecting STAFF.

## Phase 2 - Common profile

- P2.1 Implement owner-scoped profile read/update and preference validation.
- P2.2 Add common frontend profile client/preferences hydration outside R3F stores.
- P2.3 Build customer profile page.
- P2.4 Build staff self-service profile page with read-only role/org context.

Checkpoint:

- Both account types update only allowlisted fields.
- Theme/locale/timezone persist.
- Cross-user/privileged writes fail server-side.
- Frontend unit/lint/i18n/build gates pass.

## Phase 3 - Avatar user content

- P3.0 Add ProfileAvatarUpload schema/state/index migration and tests.
- P3.1 Extend storage capabilities for staging, promotion, 300-second private-R2 signed read, authenticated local read, and cleanup.
- P3.2 Implement avatar initiate/complete/delete routes and service over the persisted upload state machine.
- P3.3a Review and install the locked sharp dependency with supply-chain evidence.
- P3.3b Add sharp image validation, metadata removal, orientation, resize, and WebP normalization.
- P3.4a Build shared customer/staff avatar UI.
- P3.4b Add customer/staff avatar unit and E2E coverage.
- P3.5 Add redacted cleanup observability and orphan maintenance.

Checkpoint:

- Invalid, oversized, expired, cross-user, and malformed uploads fail.
- Replace/delete works with no Asset row.
- DB stores only safe relative key.
- Storage failure falls back to initials.
- Local/R2 provider tests pass; Worker tests run if Worker changes.

## Phase 4 - Security center

- P4.1 Implement paginated owner-scoped session inventory/revocation.
- P4.2 Reuse common password service while preserving Admin wrapper contract.
- P4.3a Extend the shared profile client with session and password operations.
- P4.3b Build the customer security page with accessible confirmations.
- P4.3c Integrate the same security page at /admin/profile/security for STAFF.
- P4.4 Add security-page unit and E2E coverage.
- P4.5 Add security audit actions and redaction tests.

Checkpoint:

- Current/other session behavior is correct and idempotent.
- Password change revokes other sessions.
- Cross-user revocation fails.
- Logs contain no cookie/token/hash/password/signed URL.

## Phase 5 - Customer personal library

- P5.1 Add favorite/history models, relations, indexes, and delete policy.
- P5.2 Implement idempotent favorites API, visibility checks, pagination.
- P5.3 Implement recently-viewed upsert/list/clear and history opt-out.
- P5.4a Integrate signed-in favorite actions into public product/showroom detail UI.
- P5.4b Integrate viewer recency writes and add public/viewer E2E coverage.
- P5.5 Build favorites and recently-viewed account pages.
- P5.6 Add personal-library page unit and E2E coverage.

Checkpoint:

- Isolation, ordering, pagination, idempotency, archive filtering pass.
- Disabling history clears it atomically and prevents writes.
- Anonymous public browsing remains unchanged.
- Account pages do not load Admin/editor/R3F bundles unnecessarily.

## Phase 6 - Privacy, rollout, and docs

Cross-phase browser verification is consolidated in `frontend/tests/account-system.e2e.spec.js` so registration, profile/avatar, session security, public favorite/recency, library, and privacy behavior share one real customer lifecycle without duplicating slow Playwright provisioning.

- P6.1a Finish current privacy UI: explain storage, opt out, and clear history.
- P6.1b Add backend regression and account E2E verification for privacy behavior.
- P6.2 Write separate export/closure and email/OAuth/MFA specs.
- P6.3 Finalize feature-flag env documentation, staging smoke, and rollback checks.
- P6.4 Update architecture/current-state/decisions/deployment/account docs.
- P6.5 Run full security, dependency, release, accessibility, responsive QA.

Final checkpoint:

- Every spec criterion maps to a test or recorded manual verification.
- No reachable critical/high dependency issue remains.
- Real staging CUSTOMER and STAFF cookie/CSRF flows pass.
- Surfaces can be disabled independently without deleting data/breaking Admin.
- Human approves production rollout.

## Verification cadence

Every task:

1. Run the narrow test file.
2. Run adjacent auth/storage/frontend regressions.
3. Inspect git diff so unrelated dirty-worktree changes are not included.

Every phase:

    cd backend
    npm test

    cd ../frontend
    npm run test:unit
    npm run lint
    npm run check:i18n
    npm run build
    npm run check:bundle

Release candidate:

    cd frontend
    npm run test:e2e:ci

    cd ../backend
    npm audit --omit=dev

    cd ../frontend
    npm audit

    cd ..
    npm run release:verify

Run workers/asset-proxy tests whenever its serving/allowlist contract changes.

## Per-task autonomous loop

For each task:

1. Confirm dependencies and allowed files.
2. Write or identify the narrow failing test first.
3. Implement the smallest vertical change.
4. Run narrow test, then adjacent regressions.
5. Inspect diff for unrelated changes and secrets.
6. Write/update phase evidence.
7. Continue only if acceptance and stop-condition checks pass.

Retry a materially identical failure at most three diagnose/fix cycles. Transient storage/network verification may retry three times with bounded exponential backoff. Never retry validation, authorization, conflict, or migration-integrity failures as if transient.

## Stop conditions

- Audit finds ambiguous role combinations or a migration would rewrite/delete user data.
- A relevant baseline test already fails.
- CUSTOMER reaches an Admin handler.
- CORS/cookie/CSRF/public Worker behavior must change outside the spec.
- Private R2 behavior differs from the locked staging contract.
- A task exceeds five files/two subsystems without being split.
- Production credentials, deployment, or destructive action lacks authority.
- Three materially identical fix cycles fail.

When stopped, preserve the branch/worktree, record evidence, and request one concrete decision. Do not broaden scope or weaken security checks.

## Rollback contract

- Disable the affected backend feature flag; do not delete additive tables/data.
- Keep frontend navigation hidden when capability is disabled.
- Revert only the current vertical slice; never reset unrelated work.
- Activate a new avatar key only after processed object promotion; retry cleanup separately.
- Database down-migrations that drop CUSTOMER/profile/library data are forbidden.

## Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| CUSTOMER reaches Admin via shared session | Critical | requireStaff at Admin boundary; route-class integration tests |
| Existing users violate one-role invariant | High | Audit first; no destructive rewrite; enforce new writes |
| Migration creates wrong account type | High | Default/backfill STAFF; explicit CUSTOMER in registration only |
| Avatar bypasses Asset protections | High | Independent strict service, server keys, decode/re-encode, owner binding |
| R2 cannot sign private reads | High | Capability probe and approved backend-read fallback |
| New auth weakens CSRF/CORS | High | Reuse primitives; no config change without approval; cross-site E2E |
| History leaks/grows | Medium | Owner predicates, deduplicated rows, indexes, opt-out/delete |
| Preferences conflict with localStorage | Medium | Server source for signed-in user; migration/fallback tests |
| Bundle regression | Medium | Lazy account routes, no R3F imports, bundle gate |
| Dirty worktree staging | Medium | Feature files, narrow diffs, interactive staging only if requested |

## Parallelization

Safe after Phase 1 contracts:

- Customer profile UI and backend profile tests.
- Staff profile UI and library backend.
- Avatar UI after response shapes are locked; avatar E2E follows the UI slice.
- Documentation/E2E after corresponding slices exist.

Sequential:

- Audit -> migration -> actor guards -> signup.
- Avatar capability decision -> provider extension -> service -> sharp dependency review -> image pipeline -> UI -> E2E.
- Library schema -> API -> public favorite actions -> viewer recency/E2E; account pages follow the API contract independently.
- Privacy UI -> backend/E2E verification -> rollout docs -> release gate.

## Evidence outputs

- tasks/evidence/user-profile/phase-0-preflight.md
- tasks/evidence/user-profile/phase-1-identity.md
- tasks/evidence/user-profile/phase-2-profile.md
- tasks/evidence/user-profile/phase-3-avatar.md
- tasks/evidence/user-profile/phase-4-security.md
- tasks/evidence/user-profile/phase-5-library.md
- tasks/evidence/user-profile/phase-6-release.md

Every file follows tasks/evidence/user-profile/TEMPLATE.md and excludes secrets, raw identifiers, cookies, signed URLs, and credentials.

## Future approval gates outside current completion

- Review export/account-closure spec before implementation.
- Review OAuth/email/MFA spec before future auth work.
- Obtain explicit authority before production deployment.
