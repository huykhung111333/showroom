# Task Checklist: User Profile And Customer Account System

Source: docs/16_USER_PROFILE_SYSTEM_SPEC.md
Plan: tasks/plan-user-profile-system.md
Status: Local implementation complete; external staging capability/smoke and human rollout approval remain pending.

Browser-test note: the P1.7b, P3.4b, P4.4, P5.4b, P5.6, and P6.1b customer journeys are implemented in one serial lifecycle spec, `frontend/tests/account-system.e2e.spec.js`, while each task keeps its focused unit/integration gate.

Each task targets at most five files. If discovery expands a task beyond that, split it before editing.

Autonomous execution rules:

- Spec sections 19-26 are normative for decisions, preconditions, flags, rate limits, authorization, retries, rollback, evidence, and completion.
- Start each behavior task with a narrow failing test and finish it with phase evidence.
- Stop after three materially identical failed fix cycles.
- The current dirty worktree is not an implementation target until a clean dedicated worktree/branch or explicit ownership map exists.

## Phase 0 - Preflight

### P0.1 Audit effective roles

Description: Add a read-only audit for existing User, system-role, and organization-membership combinations.

Acceptance:

- [x] Report counts and non-secret user ids for every invalid combination.
- [x] Do not mutate users, roles, memberships, or sessions.
- [x] Record required manual resolutions.

Verify: cd backend && node scripts/auditAccountTypes.js --dry-run

Dependencies: None.

Likely files: backend/scripts/auditAccountTypes.js, backend/test/accountTypeAudit.test.js, this spec.

Scope: Medium, 3 files.

### P0.2 Lock STAFF auth regressions

Description: Extend tests for current login, me, password change, session revocation, cookie/CSRF, disabled, and pending-password behavior.

Acceptance:

- [x] Current STAFF behavior is captured before refactoring.
- [x] Representative Admin authorization remains covered.
- [x] Production behavior does not change.

Verify: cd backend && node --test test/authRoutes.integration.test.js test/sessionAuth.integration.test.js

Dependencies: None.

Likely files: backend/test/authRoutes.integration.test.js, backend/test/sessionAuth.integration.test.js.

Scope: Small, 2 files.

### P0.3 Verify locked avatar contract

Description: Verify sharp, private-R2 presigned GetObject, authenticated local read, and public-read-only disable behavior.

Acceptance:

- [ ] Target-environment capabilities are evidenced without trusting dashboard state.
- [x] Private R2 sign/read/write primitives are confirmed by tests.
- [x] Local authenticated read and public-read-only disable behavior are testable.
- [x] No provider state is changed.

Verify: read-only capability check and documented approval.

Dependencies: None.

Likely files: backend/test/profileMediaStorage.test.js, tasks/evidence/user-profile/phase-0-preflight.md.

Scope: Small, 2 files.

## Phase 1 - Identity and customer auth

### P1.1 Add account/profile schema

Description: Add AccountType, UserProfile, relations, and STAFF backfill without removing avatarUrl.

Acceptance:

- [x] Existing users become STAFF.
- [x] Existing roles, memberships, and sessions are unchanged.
- [x] Migration and Prisma generation pass.

Verify: cd backend && npm run prisma:generate && npm test

Dependencies: P0.1.

Likely files: backend/prisma/schema.prisma, backend/prisma/migrations/20260716120000_add_account_type_and_profile/migration.sql, backend/test/accountSchema.test.js.

Scope: Medium, 3 files.

### P1.2 Introduce account-type guards

Description: Include accountType in resolved actors and add requireSession, requireStaff, requireCustomer.

Acceptance:

- [x] STAFF permission derivation is unchanged.
- [x] CUSTOMER fails before Admin handlers run.
- [x] Revoked/expired/disabled sessions remain rejected.

Verify: focused session/admin auth tests.

Dependencies: P1.1, P0.2.

Likely files: backend/src/lib/sessionService.js, backend/src/middleware/auth.js, backend/src/lib/authService.js, backend/test/sessionAuth.integration.test.js, backend/test/adminAuth.test.js.

Scope: Medium, 5 files.

### P1.3 Enforce staff invariants

Description: Prevent new system-role + organization-role mixing and multiple effective roles.

Acceptance:

- [x] Admin create/update rejects invalid combinations.
- [x] Existing valid user management remains compatible.
- [x] Errors keep message/details/requestId shape.

Verify: userRoutes.integration.test.js and accountSchema.test.js.

Dependencies: P1.2.

Likely files: backend/src/routes/adminUserRoutes.js, backend/src/validation/userSchemas.js, backend/src/lib/accountService.js, backend/test/userRoutes.integration.test.js, backend/test/accountSchema.test.js.

Scope: Medium, 5 files.

### P1.4 Add feature/rate configuration and capabilities

Description: Parse the five false-by-default flags and bounded rate-limit overrides; expose anonymous GET /api/account/capabilities.

Acceptance:

- [x] Invalid flag dependency combinations fail configuration parsing.
- [x] Capability response contains booleans only and never grants authorization.
- [x] Defaults and bounds exactly match spec sections 20-21.

Verify: cd backend && node --test test/accountFeatureConfig.test.js

Dependencies: P1.1.

Likely files: backend/src/lib/accountFeatureConfig.js, backend/src/routes/accountCapabilitiesRoutes.js, backend/src/server.js, backend/.env.example, backend/test/accountFeatureConfig.test.js.

Scope: Medium, 5 files.

### P1.5 Implement CUSTOMER auth backend

Description: Add register/login/logout/me using existing password, throttle, session, CSRF, and login-attempt primitives.

Acceptance:

- [x] Register accepts only email/password/displayName and creates CUSTOMER.
- [x] Account login rejects STAFF; Admin login rejects CUSTOMER.
- [x] Duplicate email, throttling, and safe errors are tested.

Verify: cd backend && node --test test/accountAuth.integration.test.js

Dependencies: P1.2, P1.3, P1.4.

Likely files: backend/src/routes/accountAuthRoutes.js, backend/src/validation/accountSchemas.js, backend/src/lib/accountService.js, backend/src/server.js, backend/test/accountAuth.integration.test.js.

Scope: Medium, 5 files.

### P1.6 Build account shell and API client

Description: Add lazy account route resolution, capability/session boot, shell, and account API client without page copy.

Acceptance:

- [x] Account pages do not import Admin/editor/R3F bundles.
- [x] CUSTOMER capability/session boot and logout paths work.
- [x] STAFF and expired-session states are safe.

Verify: cd frontend && node --test tests/accountRoutes.test.js && npm run lint && npm run build && npm run check:bundle

Dependencies: P1.5.

Likely files: frontend/src/AppRoot.jsx, frontend/src/account/AccountApp.jsx, frontend/src/account/accountApi.js, frontend/src/account/accountRoutes.js, frontend/tests/accountRoutes.test.js.

Scope: Medium, 5 files.

### P1.7a Build account auth page logic

Description: Build registration/login form logic and focused component tests against the locked P1.5 contract without changing locale tooling or shared account styles in this slice.

Acceptance:

- [x] Register/login validation and all async states are accessible.
- [x] No role, organization, or accountType field is accepted or rendered.
- [x] Component tests cover success, validation, conflict, throttle, and expired-session behavior.

Verify: cd frontend && node --test tests/accountAuthPages.test.js

Dependencies: P1.5, P1.6.

Likely files: frontend/src/account/AccountAuthPages.jsx, frontend/tests/accountAuthPages.test.js.

Scope: Small, 2 files.

### P1.7b Integrate auth locale, tooling, and styles

Description: Add matched vi/en account-auth copy, register the account locale namespace, and integrate practical responsive auth-page styles after form behavior is stable.

Acceptance:

- [x] vi/en keys match and all auth states have user-facing copy.
- [x] Account auth pages use the existing i18n/tooling conventions without loading Admin or R3F bundles.
- [x] Responsive, keyboard/focus, lint, i18n, build, and login/register E2E gates pass.

Verify: cd frontend && npm run check:i18n && npm run lint && npm run build && npm run check:bundle && npx playwright test tests/account-auth.e2e.spec.js

Dependencies: P1.7a.

Likely files: frontend/src/i18n/index.js, frontend/src/i18n/locales/vi/account.json, frontend/src/i18n/locales/en/account.json, frontend/src/account/account.css, frontend/tests/account-auth.e2e.spec.js.

Scope: Medium, 5 files.

## Phase 2 - Profile

### P2.1 Implement profile API

Description: Add owner-scoped GET/PATCH and additive profile serializer.

Acceptance:

- [x] Only allowlisted fields are writable.
- [x] Locale/theme/timezone/history values validate.
- [x] Sensitive fields and avatarKey never leave serializer.

Verify: cd backend && node --test test/profileRoutes.integration.test.js

Dependencies: P1.2, P1.5.

Likely files: backend/src/routes/profileRoutes.js, backend/src/lib/profileService.js, backend/src/validation/profileSchemas.js, backend/src/server.js, backend/test/profileRoutes.integration.test.js.

Scope: Medium, 5 files.

### P2.2 Add frontend profile client

Description: Add credential/CSRF profile helpers and signed-in preference hydration outside R3F stores.

Acceptance:

- [x] Server is source of truth for signed-in preferences.
- [x] Anonymous theme/language behavior remains unchanged.
- [x] Timeout/session-expiry errors match current conventions.

Verify: focused profile/theme/i18n unit tests.

Dependencies: P2.1.

Likely files: frontend/src/account/profileApi.js, frontend/src/account/profilePreferences.js, frontend/tests/profileApi.test.js, frontend/tests/profilePreferences.test.js.

Scope: Medium, 4 files.

### P2.3 Build customer profile page

Description: Add editable identity/preferences form with all async and validation states.

Acceptance:

- [x] Allowed fields persist; email/type are read-only.
- [x] Dirty/save/error handling is accessible.
- [x] Responsive and keyboard behavior passes review.

Verify: frontend unit, lint, i18n, build.

Dependencies: P2.2, P1.7b.

Likely files: frontend/src/account/ProfilePage.jsx, frontend/src/account/account.css, frontend/src/i18n/locales/vi/account.json, frontend/src/i18n/locales/en/account.json, frontend/tests/accountProfile.test.js.

Scope: Medium, 5 files.

### P2.4 Build staff profile page

Description: Add Admin profile route using the same API with read-only role/org context.

Acceptance:

- [x] Admin navigation remains permission-safe.
- [x] Only common fields are editable.
- [x] Pending-password and session expiry behavior remains intact.

Verify: accountNav/adminProfile tests, lint, build.

Dependencies: P2.2.

Likely files: frontend/src/admin/AdminApp.jsx, frontend/src/admin/ProfilePage.jsx, frontend/src/i18n/locales/vi/admin.json, frontend/src/i18n/locales/en/admin.json, frontend/tests/adminProfile.test.js.

Scope: Medium, 5 files.

## Phase 3 - Avatar

### P3.0 Add avatar-upload state model

Description: Add ProfileAvatarUpload, state enum, indexes, ownership relation, 15-minute expiry, and terminal-state contract.

Acceptance:

- [x] Schema and migration match spec section 6 exactly.
- [x] Existing profile/user data is unchanged.
- [x] Transition helper tests reject every illegal transition.

Verify: cd backend && npm run prisma:generate && node --test test/profileAvatarUploadState.test.js

Dependencies: P1.1.

Likely files: backend/prisma/schema.prisma, backend/prisma/migrations/20260716130000_add_profile_avatar_upload/migration.sql, backend/src/lib/profileAvatarUploadState.js, backend/test/profileAvatarUploadState.test.js.

Scope: Medium, 4 files.

### P3.1 Extend profile-media storage

Description: Add staging, promotion, 300-second private-R2 presigned read, authenticated local read, and cleanup helpers.

Acceptance:

- [x] Safe server-generated keys work locally and on R2.
- [x] R2_PUBLIC_READ_ONLY reports avatar mutation unavailable and never returns a public avatar URL.
- [x] Asset service/permissions are not reused.

Verify: focused provider tests; Worker tests if Worker changes.

Dependencies: P0.3, P2.1.

Likely files: backend/src/lib/storageProvider.js, backend/src/lib/storageProviders/r2StorageProvider.js, backend/src/lib/storageProviders/localStorageProvider.js, backend/src/lib/profileMediaStorage.js, backend/test/profileMediaStorage.test.js.

Scope: Medium.

### P3.2 Implement avatar lifecycle

Description: Add initiate/complete/delete with ownership, expiry, inspection, atomic profile update, and cleanup.

Acceptance:

- [x] Client cannot choose a key or complete another user's upload.
- [x] Replacement activates only after successful promotion/update.
- [x] No Asset/preview/dedup row or job is created.

Verify: avatarRoutes.integration.test.js.

Dependencies: P3.0, P3.1.

Likely files: backend/src/routes/profileAvatarRoutes.js, backend/src/lib/avatarService.js, backend/src/validation/avatarSchemas.js, backend/src/server.js, backend/test/avatarRoutes.integration.test.js.

Scope: Medium, 5 files.

### P3.3a Review and install sharp

Description: Install the locked sharp dependency and record its lockfile, install-script, license, and npm-audit supply-chain review before image processing code is added.

Acceptance:

- [x] The selected sharp version and lockfile diff are explicitly reviewed.
- [x] Install scripts, license, and npm-audit findings are recorded without secrets.
- [x] No unrelated runtime dependency is added.

Verify: cd backend && npm audit --omit=dev, with reachability/mitigation recorded for any finding.

Dependencies: P0.3.

Likely files: backend/package.json, backend/package-lock.json, tasks/evidence/user-profile/phase-3-avatar.md.

Scope: Small, 3 files.

### P3.3b Normalize avatar images

Description: Decode, strip metadata, normalize orientation, resize, and encode WebP using the reviewed sharp dependency.

Acceptance:

- [x] JPEG/PNG/WebP only, maximum 5 MiB input and 512x512 output.
- [x] Spoofed/corrupt/decompression-limit cases fail.
- [x] Output contains no source metadata.

Verify: cd backend && node --test test/avatarImage.test.js

Dependencies: P3.2, P3.3a.

Likely files: backend/src/lib/avatarImage.js, backend/test/avatarImage.test.js, backend/test/fixtures/avatar/.

Scope: Medium, 2 files plus one fixture directory; split again before editing if fixture discovery would make the task exceed five files.

### P3.4a Build avatar UI

Description: Add upload/progress/preview/replace/delete and initials fallback to both profile surfaces without adding E2E files in this slice.

Acceptance:

- [x] Object URLs are revoked on replace/unmount.
- [x] Failed replacement preserves the current avatar.
- [x] Controls are keyboard accessible and retryable.

Verify: cd frontend && npm run lint && npm run build

Dependencies: P3.2, P3.3b.

Likely files: frontend/src/account/AvatarEditor.jsx, frontend/src/account/profileApi.js, frontend/src/account/ProfilePage.jsx, frontend/src/admin/ProfilePage.jsx.

Scope: Medium, 4 files.

### P3.4b Add avatar UI tests

Description: Add deterministic unit and focused customer/Admin Playwright coverage after the shared avatar UI is stable.

Acceptance:

- [x] Object URL cleanup, failed replacement, and initials fallback are covered.
- [x] Customer and Admin upload/replace/delete flows are covered.
- [x] Keyboard, retry, and expired-session behavior are asserted.

Verify: cd frontend && node --test tests/avatarEditor.test.js && npx playwright test tests/account-avatar.e2e.spec.js

Dependencies: P3.4a.

Likely files: frontend/tests/avatarEditor.test.js, frontend/tests/account-avatar.e2e.spec.js.

Scope: Small, 2 files.

### P3.5 Add cleanup observability

Description: Make old/staged cleanup failures redacted, visible, and idempotently retryable.

Acceptance:

- [x] Cleanup failure does not undo an activated avatar.
- [x] Logs contain correlation but no signed URL/secret.
- [x] Maintenance path is idempotent.

Verify: failure-injection and log-redaction tests.

Dependencies: P3.2.

Likely files: backend/src/lib/avatarService.js, backend/scripts/cleanupProfileAvatarUploads.js, backend/test/avatarCleanup.test.js.

Scope: Medium, 3 files.

## Phase 4 - Security center

### P4.1 Implement self-session management

Description: Add paginated session list and idempotent own/other-session revocation.

Acceptance:

- [x] Current session is identified without token/hash.
- [x] Cross-user ids return 404.
- [x] Revoking current session clears cookie safely.

Verify: profileSessions.integration.test.js.

Dependencies: P1.2, P2.1.

Likely files: backend/src/routes/profileSessionRoutes.js, backend/src/lib/profileSessionService.js, backend/src/lib/profileSessionSerializer.js, backend/src/server.js, backend/test/profileSessions.integration.test.js.

Scope: Medium, 5 files.

### P4.2 Unify password change

Description: Reuse one service for /api/profile/password and the backward-compatible Admin wrapper.

Acceptance:

- [x] Password policy/current-password behavior is unchanged.
- [x] Other sessions revoke atomically.
- [x] Existing Admin response remains compatible.

Verify: existing auth tests plus profile password tests.

Dependencies: P4.1.

Likely files: backend/src/lib/passwordService.js, backend/src/routes/profileRoutes.js, backend/src/routes/adminAuthRoutes.js, backend/test/profilePassword.integration.test.js, backend/test/authRoutes.integration.test.js.

Scope: Medium, 5 files.

### P4.3a Extend the shared security client

Description: Add session inventory/revocation and common password operations to the existing credentialed profile client instead of creating a second request stack inside the page.

Acceptance:

- [x] Unsafe methods echo the current shell's CSRF token.
- [x] Session-expiry, validation, timeout, and sanitized API errors preserve the shared client contract.
- [x] The client exposes no session token/hash or password value.

Verify: cd frontend && node --test tests/profileApi.test.js

Dependencies: P4.1, P4.2.

Likely files: frontend/src/account/profileApi.js, frontend/tests/profileApi.test.js.

Scope: Small, 2 files.

### P4.3b Build customer security page

Description: Add the customer session/device list, accessible revoke confirmations, and password form using the shared profile client.

Acceptance:

- [x] Current session is distinct; destructive actions confirm without native `window.confirm`.
- [x] Current-session revoke redirects correctly.
- [x] Keyboard/focus/status behavior follows current account primitives.

Verify: frontend unit/lint/build and focused E2E.

Dependencies: P4.3a.

Likely files: frontend/src/account/SecurityPage.jsx, frontend/src/account/AccountApp.jsx, frontend/src/account/account.css, frontend/src/i18n/locales/vi/account.json, frontend/src/i18n/locales/en/account.json.

Scope: Medium, 5 files.

### P4.3c Integrate STAFF security route

Description: Reuse the security page in Admin at the locked `/admin/profile/security` route without changing STAFF permissions or pending-password gates.

Acceptance:

- [x] Every authenticated STAFF actor can reach the route without a new permission.
- [x] Existing Admin authentication, pending-password, CSRF, and profile behavior remain intact.
- [x] CUSTOMER cannot reach the route because the server Admin boundary remains authoritative.

Verify: frontend unit/lint/build and focused E2E.

Dependencies: P4.3b.

Likely files: frontend/src/admin/AdminApp.jsx, frontend/tests/adminProfile.test.js.

Scope: Small, 2 files.

### P4.4 Add security-page tests

Description: Add deterministic unit and Playwright coverage for customer/staff password and session-management UI.

Acceptance:

- [x] Current/other-session rendering and confirmations are covered.
- [x] Current-session revoke redirects and expired-session behavior are covered.
- [x] CUSTOMER and STAFF variants both pass keyboard/focus assertions.

Verify: cd frontend && node --test tests/accountSecurity.test.js && npx playwright test tests/account-security.e2e.spec.js

Dependencies: P4.3c.

Likely files: frontend/tests/accountSecurity.test.js, frontend/tests/account-security.e2e.spec.js.

Scope: Small, 2 files.

### P4.5 Add security audit events

Description: Register sanitized profile/session/password/avatar/history audit actions.

Acceptance:

- [x] Actor/request/IP/UA attribution is present.
- [x] Password, cookie, token/hash, avatar key, signed URL are absent.
- [x] Failure metadata is bounded and non-enumerating.

Verify: audit.integration.test.js and auditRegistry.test.js.

Dependencies: P4.2, P3.2.

Likely files: backend/src/lib/audit.js, backend/src/middleware/audit.js, backend/test/audit.integration.test.js, backend/test/auditRegistry.test.js.

Scope: Medium, 4 files.

## Phase 5 - Personal library

### P5.1 Add library schema

Description: Add explicit favorite/history models, indexes, relations, and delete/archive behavior.

Acceptance:

- [x] Schema matches uniqueness/index contracts.
- [x] Existing catalog data is not rewritten.
- [x] Prisma generation/migration tests pass.

Verify: prisma generate and accountLibrarySchema.test.js.

Dependencies: P1.1.

Likely files: backend/prisma/schema.prisma, backend/prisma/migrations/20260716140000_add_customer_library/migration.sql, backend/test/accountLibrarySchema.test.js.

Scope: Medium, 3 files.

### P5.2 Implement favorites API

Description: Add CUSTOMER-only idempotent favorite routes, public-target checks, list serialization, and pagination.

Acceptance:

- [x] PUT/DELETE are idempotent and owner-scoped.
- [x] Unpublished/unavailable targets are handled as specified.
- [x] Stable pagination works for product/showroom.

Verify: accountFavorites.integration.test.js.

Dependencies: P5.1, P1.2.

Likely files: backend/src/routes/accountLibraryRoutes.js, backend/src/lib/accountLibraryService.js, backend/src/validation/accountLibrarySchemas.js, backend/src/server.js, backend/test/accountFavorites.integration.test.js.

Scope: Medium, 5 files.

### P5.3 Implement recently viewed

Description: Add recency upsert/list/clear, rate limit, and atomic history opt-out.

Acceptance:

- [x] Repeated PUT updates recency/count without duplicates.
- [x] Disabled history stores nothing.
- [x] Opt-out deletes both history tables transactionally.

Verify: accountHistory.integration.test.js.

Dependencies: P5.1, P2.1.

Likely files: backend/src/routes/accountLibraryRoutes.js, backend/src/lib/accountLibraryService.js, backend/src/lib/accountFeatureConfig.js, backend/src/validation/accountLibrarySchemas.js, backend/test/accountHistory.integration.test.js.

Scope: Medium, 5 files.

### P5.4a Integrate public favorite actions

Description: Add signed-in favorite controls to public product/showroom detail UI without coupling the action to 3D viewer lifecycle.

Acceptance:

- [x] Anonymous browsing is unchanged.
- [x] Product/showroom favorite state and idempotent add/remove work.
- [x] Favorite write failure does not break detail rendering.

Verify: cd frontend && node --test tests/accountFavoriteActions.test.js

Dependencies: P5.2.

Likely files: frontend/src/public/PublicWebsite.jsx, frontend/src/account/accountLibraryApi.js, frontend/tests/accountFavoriteActions.test.js.

Scope: Medium, 3 files.

### P5.4b Integrate viewer recency and E2E

Description: Upsert recent history only after a successful product/showroom view and prove favorite/recency behavior with focused public/viewer smoke coverage.

Acceptance:

- [x] Successful product/showroom views upsert recency; failed loads do not.
- [x] Library write failure never breaks 3D loading.
- [x] No Three.js/Object URL lifecycle regression and anonymous browsing remains unchanged.

Verify: cd frontend && node --test tests/accountRecentView.test.js && npx playwright test tests/public-account-actions.e2e.spec.js

Dependencies: P5.3, P5.4a.

Likely files: frontend/src/viewer/ProductViewerExperience.jsx, frontend/tests/accountRecentView.test.js, frontend/tests/public-account-actions.e2e.spec.js.

Scope: Medium, 3 files.

### P5.5 Build library pages

Description: Add mixed product/showroom favorites and recent pages with filters and removal/clear actions.

Acceptance:

- [x] Both target types and stable pagination render.
- [x] Empty/loading/error/remove states are accessible.
- [x] Unavailable targets do not produce broken links.

Verify: unit/lint/i18n/build/bundle and focused account E2E.

Dependencies: P5.2, P5.3.

Likely files: frontend/src/account/PersonalLibraryPage.jsx, frontend/src/account/accountLibraryApi.js, frontend/src/account/account.css, frontend/src/i18n/locales/vi/account.json, frontend/src/i18n/locales/en/account.json.

Scope: Medium, 5 files.

### P5.6 Add personal-library page tests

Description: Cover favorites/recent pages, pagination, unavailable targets, clear/remove actions, and bundle isolation.

Acceptance:

- [x] Empty/loading/error/populated states are deterministic.
- [x] Remove/clear actions and focus updates are covered.
- [x] Account E2E proves no Admin/editor bundle is required.

Verify: cd frontend && node --test tests/personalLibrary.test.js && npx playwright test tests/account-library.e2e.spec.js && npm run check:bundle

Dependencies: P5.5.

Likely files: frontend/tests/personalLibrary.test.js, frontend/tests/account-library.e2e.spec.js.

Scope: Small, 2 files.

## Phase 6 - Privacy and release

### P6.1a Complete current privacy center UI

Description: Explain stored history and implement disable/clear controls without implying export/closure already exists; backend and E2E regression files remain in P6.1b.

Acceptance:

- [x] User can understand, disable, and clear current behavioral data.
- [x] Future controls are clearly labeled as unavailable.
- [x] Confirmation and API error/success states are accessible and unit-tested.

Verify: cd frontend && node --test tests/accountPrivacy.test.js && npm run check:i18n && npm run lint && npm run build

Dependencies: P5.3, P5.6.

Likely files: frontend/src/account/PrivacyPage.jsx, frontend/src/account/profileApi.js, frontend/src/i18n/locales/vi/account.json, frontend/src/i18n/locales/en/account.json, frontend/tests/accountPrivacy.test.js.

Scope: Medium, 5 files.

### P6.1b Verify privacy behavior end to end

Description: Add focused backend regression and account E2E evidence for history disable/clear behavior after the privacy UI is complete.

Acceptance:

- [x] Disabling history deletes both history tables transactionally and blocks new writes.
- [x] Clear/disable confirmation, success, failure, and expired-session behavior are covered.
- [x] Re-enabling history does not restore deleted rows.

Verify: cd backend && node --test test/accountHistory.integration.test.js; cd ../frontend && npx playwright test tests/account-privacy.e2e.spec.js

Dependencies: P5.3, P6.1a.

Likely files: backend/test/accountHistory.integration.test.js, frontend/tests/account-privacy.e2e.spec.js.

Scope: Small, 2 files.

### P6.2 Specify export/closure and future auth

Description: Write separate specs before export/deletion/email/reset/OAuth/MFA implementation.

Acceptance:

- [x] Retention, reauthentication, provider linking, rollback are explicit.
- [x] No destructive deletion/provider integration is implemented.
- [x] Human review gates are recorded.

Verify: documentation review.

Dependencies: P6.1b.

Likely files: docs/17_ACCOUNT_EXPORT_AND_CLOSURE_SPEC.md, docs/18_FUTURE_AUTH_SPEC.md.

Scope: Documentation.

### P6.3 Add rollout and staging smoke

Description: Finalize feature-flag env documentation, real cookie/CSRF staging smoke, and rollback checks for flags introduced in P1.4.

Acceptance:

- [x] Surfaces disable independently with safe defaults.
- [x] No secret is committed.
- [ ] STAFF and CUSTOMER staging smoke pass.

Verify: approved staging smoke and local config tests.

Dependencies: P1.7b, P2.3, P2.4, P3.4b, P3.5, P4.4, P4.5, P5.4b, P5.6, P6.1b.

Likely files: backend/.env.example, backend/src/lib/accountFeatureConfig.js, scripts/smoke-account-system.js, docs/06_DEPLOYMENT.md, frontend/tests/account-capabilities.e2e.spec.js.

Scope: Medium, 5 files.

### P6.4 Update canonical docs

Description: Reconcile architecture, current state, decisions, deployment, and account docs.

Acceptance:

- [x] No doc incorrectly keeps public accounts as a current non-goal.
- [x] Auth/storage/API/rollback descriptions match code.
- [x] Limitations and future work are explicit.

Verify: cross-reference review and rg for stale statements.

Dependencies: P6.3.

Likely files: docs/02_ARCHITECTURE.md, docs/03_CURRENT_STATE.md, docs/05_DECISIONS.md, docs/06_DEPLOYMENT.md, docs/08_ACCOUNT_SYSTEM_SPEC.md.

Scope: Medium, 5 files.

### P6.5 Final release/security gate

Description: Execute full tests, dependency/security review, accessibility QA, storage cleanup checks, and rollback rehearsal.

Acceptance:

- [x] Every locally executable spec criterion has automated or recorded evidence; external criteria are explicitly deferred below.
- [x] No reachable critical/high vulnerability remains.
- [ ] Human approves rollout from staging evidence.

Verify:

- [x] cd backend && npm test
- [x] cd backend && npm audit --omit=dev, with reachability/mitigation recorded for any finding
- [x] cd frontend && npm run test:unit && npm run lint && npm run check:i18n && npm run build && npm run check:bundle && npm run test:e2e:ci
- [x] cd frontend && npm audit, with reachability/mitigation recorded for any finding
- [x] cd workers/asset-proxy && npm test, if changed
- [x] npm run release:verify

Dependencies: All prior tasks.

Likely files: tasks/evidence/user-profile/phase-6-release.md. Any code finding becomes a new separately scoped task before modification.

Scope: Checkpoint.
