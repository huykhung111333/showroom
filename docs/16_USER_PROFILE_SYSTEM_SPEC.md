# User Profile And Customer Account System Spec

Status: Hardened draft for final review; no implementation has started.
Last revised: 2026-07-16.

## 1. Objective

Build one identity foundation for two mutually exclusive account types:

- STAFF: employees who access Admin/CMS through existing system or organization roles.
- CUSTOMER: ordinary users who self-register on the public website and use profile, favorites, recently viewed, and privacy controls.

The feature must add public accounts without weakening the existing Admin session, CSRF, RBAC, organization scoping, audit, or storage contracts.

Success means:

- Customers can register, sign in, manage profile/avatar/sessions, and use a personal library.
- Existing staff accounts and /api/admin/auth/* consumers continue to work.
- A CUSTOMER can never acquire Admin access merely by having a User row or changing frontend state.
- Avatar files are R2 user content, not Asset records and not visible in Asset Library.
- The design has additive paths for email verification/reset, Google/Microsoft OAuth, and MFA.

## 2. Confirmed decisions

1. The system serves both Admin/CMS staff and ordinary registered customers.
2. Personalization, security, favorites, and history are all in long-term scope.
3. Initial customer authentication is email + password; OAuth comes later.
4. Email verification is not required until an email service exists.
5. One normalized email maps to one User and one account type.
6. CUSTOMER and STAFF are mutually exclusive.
7. A staff user has one effective role. Existing role tables stay for compatibility; services prevent new invalid combinations.
8. Direct CUSTOMER-to-STAFF or STAFF-to-CUSTOMER conversion is out of scope. A later workflow must define personal-data retention first.
9. Email is read-only in the initial self-service profile.
10. Public/social profiles and purchased-product ownership are separate features.

## 3. Assumptions

- React/Vite, Express, Prisma, PostgreSQL, and cookie sessions remain the stack.
- No auth token is stored in localStorage.
- Cross-site deployment can require SameSite=None + Secure + CSRF; cookie flags stay env-driven.
- Customer pages use /account/*; staff pages use /admin/*.
- Avatars are private-by-default. APIs return a short-lived resolved URL; PostgreSQL stores only a safe relative key.
- Existing unverified staff emails remain valid. The existing emailVerifiedAt field does not gate initial features.
- Customer signup/navigation and each major surface are independently feature-flagged.

## 4. Domain invariants

Server-side source of truth:

    User(accountType=CUSTOMER)
      -> no OrganizationMembership
      -> no SystemRoleAssignment
      -> may own favorites and view history

    User(accountType=STAFF)
      -> no customer favorites or view history
      -> one system role OR one active organization membership role
      -> SYSTEM_ADMIN/SYSTEM_EDITOR has no organization membership
      -> ORG_ADMIN/ORG_EDITOR/ORG_VIEWER has one organization membership

Additional rules:

- Normalize email by trim + lowercase before uniqueness checks.
- Client payloads never set accountType, role, permission, organization, owner user id, avatar key, or verification timestamps.
- /api/admin/* requires STAFF before permission and organization checks.
- Owner ids always come from the session, never a write payload.
- Out-of-scope owned resources return 404; authenticated actors missing a known capability return 403.
- Do not silently rewrite existing ambiguous role combinations; audit and resolve them explicitly.

## 5. User experience

### Customer routes

- /account/register
- /account/login
- /account/profile
- /account/security
- /account/favorites
- /account/recently-viewed
- /account/privacy

The account shell is separate from Admin and must not load Three.js merely to render account pages. It includes loading, empty, error, expired-session, keyboard/focus, and responsive states.

### Staff routes

- /admin/profile
- /admin/profile/security

Staff can edit common preferences and manage their own password/sessions. Organization, role, permissions, status, and email are read-only.

### Common fields

- displayName: editable, trimmed, 1-200 characters.
- email: visible and read-only initially.
- avatar: upload/replace/delete with initials fallback.
- locale: vi or en.
- theme: system, light, or dark.
- timezone: valid IANA timezone.
- isHistoryEnabled: customer preference, default true.
- account type, organization, role, createdAt, and lastLoginAt: read-only as applicable.

## 6. Data model

### Additive User changes

Add AccountType enum with STAFF and CUSTOMER. Add User.accountType with migration-safe default STAFF. Add an optional one-to-one UserProfile and relations to customer library tables.

Migration contract:

- Every existing user becomes STAFF and keeps role, membership, and session data.
- Audit users with both system role and organization membership, or more than one effective role, before strict service enforcement.
- Keep User.avatarUrl during a compatibility window.
- New serializers prefer UserProfile.avatarKey; remove avatarUrl only in a later audited deprecation.
- emailVerifiedAt already exists and stays nullable.

### UserProfile

Fields:

- id
- userId, unique, cascade on user delete
- avatarKey, nullable
- locale, default vi
- theme, default system
- timezone, default Asia/Ho_Chi_Minh
- isHistoryEnabled, default true
- createdAt, updatedAt

Locale, theme, and timezone remain strings validated by Zod so future values do not require database enum migrations.

### Customer library

Use explicit foreign-key tables:

- ProductFavorite(userId, productId, createdAt), unique userId + productId.
- ShowroomFavorite(userId, showroomId, createdAt), unique userId + showroomId.
- ProductViewHistory(userId, productId, lastViewedAt, viewCount), unique userId + productId.
- ShowroomViewHistory(userId, showroomId, lastViewedAt, viewCount), unique userId + showroomId.

Index favorite tables by userId + createdAt and history tables by userId + lastViewedAt. User deletion cascades. A real Product/Showroom hard delete cascades its favorite/history rows. Archive/unpublish does not delete personal rows; unavailable targets are filtered from API output and reappear if republished.

### ProfileAvatarUpload

Persist every direct upload attempt so completion is owner-bound and retry-safe:

- id, userId, stagingKey, finalKey, contentType, declaredSizeBytes.
- state: PENDING, PROCESSING, COMPLETED, FAILED, EXPIRED, CANCELED.
- expiresAt, failureCode, createdAt, updatedAt, completedAt.
- Unique finalKey and index userId + state + createdAt.
- User deletion cascades; no relation to Asset.

Allowed transitions:

    PENDING -> PROCESSING -> COMPLETED
       |           |-----> FAILED
       |-----> EXPIRED
       |-----> CANCELED

Complete is idempotent: COMPLETED returns the active result, PROCESSING returns 409, and terminal failure states return 409 without restarting. A new attempt is required after failure/expiry/cancel. Upload TTL is 15 minutes. Staged objects older than 24 hours are eligible for idempotent cleanup.

History is an upserted recency summary, not a clickstream, limiting data growth and privacy exposure.

### Future OAuth

Do not implement now. Later add AuthIdentity(userId, provider, providerSubject) with unique provider + providerSubject. Link an existing email only after the provider verifies it and the user completes explicit linking; never auto-merge by unverified email.

## 7. API contract

All bodies use Zod boundary validation. Unsafe cookie-authenticated methods require CSRF. Errors preserve the repository shape { message, details, requestId }.

### Customer authentication

- POST /api/account/auth/register
  - input: email, password, displayName
  - output: 201 user + csrfToken
- POST /api/account/auth/login
  - input: email, password, optional rememberMe
  - output: 200 user + csrfToken
- POST /api/account/auth/logout -> 204
- GET /api/account/auth/me -> user + profile

Registration always creates ACTIVE CUSTOMER plus default UserProfile. It never accepts role/organization fields. Existing Admin auth routes remain stable and reject CUSTOMER actors.

### Common profile

- GET /api/profile
- PATCH /api/profile
  - writable subset: displayName, locale, theme, timezone, isHistoryEnabled
- PATCH /api/profile/password
  - currentPassword, newPassword
- GET /api/profile/sessions?limit=&offset=
- DELETE /api/profile/sessions/:sessionId
- DELETE /api/profile/sessions/others

Responses expose a resolved avatar URL but not avatarKey, password hash, session token/hash, or lockout internals. Password change revokes all other sessions as current Admin behavior does.

Session list fields: id, isCurrent, createdAt, lastUsedAt, expiresAt, bounded user-agent description, and the user's own IP. Deleting an already-revoked owned session is idempotent.

### Avatar workflow

- POST /api/profile/avatar-uploads
  - input: contentType, sizeBytes
  - output: 201 uploadId, uploadUrl, headers, expiresAt
- POST /api/profile/avatar-uploads/:uploadId/complete
  - output: avatarUrl
- DELETE /api/profile/avatar -> 204

Server generates staging/final keys. Complete verifies owner, expiry, object, size, magic bytes, and decodability before promotion and profile update. Old/staged cleanup is best-effort, observable, redacted, and retryable.

### Favorites

- GET /api/account/favorites?targetType=&limit=&offset=
- PUT/DELETE /api/account/favorites/products/:productId
- PUT/DELETE /api/account/favorites/showrooms/:showroomId

### Recently viewed

- GET /api/account/recently-viewed?targetType=&limit=&offset=
- PUT /api/account/recently-viewed/products/:productId
- PUT /api/account/recently-viewed/showrooms/:showroomId
- DELETE /api/account/recently-viewed

PUT/DELETE are idempotent. The server validates that the target exists and is publicly viewable. Rate limits prevent write amplification. With history disabled, PUT returns 204 without persistence. Disabling history deletes both history tables in the same transaction.

List envelope:

    {
      "data": [],
      "pagination": { "limit": 20, "offset": 0, "total": 0 }
    }

Order is newest first with id as a stable tie-breaker.

## 8. Avatar storage contract

Final key:

    user-content/avatars/<userId>/<version>.webp

Staging key:

    user-content/avatar-uploads/<userId>/<uploadId>/<server-generated-name>

Rules:

- Safe relative server-generated keys validated by the existing provider.
- No Asset row, preview job, asset dedup, Asset permission, or public asset metadata.
- Input JPEG/PNG/WebP, maximum 5 MiB.
- Output metadata-stripped, orientation-normalized WebP, maximum 512x512.
- Image processing uses sharp. This dependency is approved by this hardened design; implementation must still review its lockfile diff, install scripts, license, and npm audit result.
- Private R2 uses a presigned GetObject URL with a 5-minute TTL through a new provider capability. Local development uses an authenticated /api/profile/avatar-content endpoint. R2_PUBLIC_READ_ONLY cannot write private profile media, so avatar mutation capability is false in that mode.
- The profile-media provider contract is explicit: profileMediaWrite, signedRead, authenticatedRead, createPresignedUpload, createPresignedRead, readObject(maxBytes), putObject, promoteObject, and deleteObject as applicable. readObject must abort/reject above 5 MiB before image decoding.
- Read URLs are short-lived and resolved at serialization, never stored. Profile media must not use R2_PUBLIC_BASE_URL or the public Worker prefix.
- Provider capability checks fail safely; dashboard state is not assumed.
- Local development implements the same service contract.

## 9. Security and abuse model

Trust boundaries: signup/login, cookies, profile input, avatar bytes and storage callbacks, target ids, and future provider responses.

| Threat | Required control |
| --- | --- |
| Signup/login spam | Per-IP and per-identifier throttle, bounded bodies, existing password policy |
| Account enumeration | Consistent login errors; registration conflict reveals no internal role/type |
| CUSTOMER elevation | requireStaff at Admin boundary; server-derived actor |
| Cross-user access | Owner from session and ownership in query predicate |
| CSRF | Existing CSRF policy on every unsafe route |
| Session theft | Opaque hashed tokens, httpOnly/Secure/SameSite, revoke on password change |
| Malicious avatar | Size cap, magic-byte/decode/re-encode, no SVG |
| Key traversal | Server-generated versioned keys + existing validator |
| History leak/growth | Owner-only, deduplicated rows, indexes, opt-out/delete |
| Write amplification | Idempotent upserts and route rate limits |
| Future OAuth takeover | Verified provider subject, explicit linking, no email-only merge |

Audit registration, auth, password/session changes, avatar replace/delete, history opt-out/delete, and later account closure. Never audit password, cookie, token/hash, presigned URL, avatar bytes, or unbounded metadata.

## 10. Delivery phases

1. Identity foundation: audit, migration, accountType, actor guards, register/login.
2. Common profile: profile/preferences API and customer/staff profile UI.
3. Avatar: independent R2 user-content upload/process/read lifecycle.
4. Security center: sessions and common password flow.
5. Personal library: favorites and recently viewed.
6. Privacy and rollout: opt-out/delete, flags, docs, staging/release verification.
7. Future specs: export/closure and email/reset/OAuth/MFA.

Each phase is additive and deployable. Do not expose navigation before its backend contract is deployed.

## 11. Likely project structure

Backend additions:

- prisma/schema.prisma and additive migrations
- src/routes/accountAuthRoutes.js
- src/routes/profileRoutes.js
- src/routes/accountLibraryRoutes.js
- src/lib/accountService.js
- src/lib/profileService.js
- src/lib/avatarService.js
- src/lib/accountLibraryService.js
- src/validation/accountSchemas.js
- focused integration tests for auth/profile/avatar/library

Frontend additions:

- src/account/AccountApp.jsx
- src/account/AccountAuthPages.jsx
- src/account/ProfilePage.jsx
- src/account/SecurityPage.jsx
- src/account/PersonalLibraryPage.jsx
- src/account/accountApi.js
- src/admin/ProfilePage.jsx
- src/i18n/locales/{vi,en}/account.json

Exact files may change to reuse current primitives without adding unnecessary abstractions.

## 12. Code and interface style

- Node ESM and React function components/hooks.
- Validate HTTP/storage inputs at boundaries; internal services receive parsed data.
- Put ownership in Prisma query predicates, not only post-fetch checks.
- PATCH partial profile changes; PUT/DELETE idempotent memberships.
- Enum values UPPER_SNAKE; JSON fields camelCase.
- Add response fields without incompatible Admin changes.
- React escapes profile text; no raw HTML profile fields.
- Keep account state outside Three.js/R3F stores.
- Resolve storage URLs only in serializers.

## 13. Testing strategy

Backend:

- Migration/backfill and role invariant audit.
- CUSTOMER register/login/logout/me, duplicate email, rate limits.
- CUSTOMER rejection across representative Admin route classes.
- STAFF auth/permissions unchanged.
- Profile allowlist, timezone, owner isolation, CSRF.
- Session ownership/revocation/current/password behavior.
- Avatar type/size/magic/expiry/cross-user/provider/promotion/cleanup.
- Favorite/history idempotency, target visibility, pagination/order, opt-out.
- Audit attribution and redaction.

Frontend:

- Account routes/auth gates.
- Auth/profile validation and all async states.
- Avatar lifecycle and Object URL cleanup.
- Security center.
- Favorite/history empty/populated/remove flows.
- CUSTOMER cannot render Admin; STAFF smoke remains green.
- vi/en parity, keyboard/focus, responsive layout, bundle isolation.

## 14. Commands

Backend:

    cd backend
    npm run prisma:generate
    npm test

Frontend:

    cd frontend
    npm run test:unit
    npm run lint
    npm run check:i18n
    npm run build
    npm run check:bundle
    npm run test:e2e:ci

Full gate:

    npm run release:verify

Dependency security gate:

    cd backend
    npm audit --omit=dev
    cd ../frontend
    npm audit

Run narrow tests per vertical slice before phase gates. Run Worker tests whenever its prefix/serving contract changes.

## 15. Boundaries

Always:

- Preserve Admin auth/CSRF/request-id/errors/RBAC/org/audit.
- Use safe relative keys and serializer-resolved URLs.
- Validate all external input and storage responses.
- Update this spec when decisions change.
- Run narrow tests and phase gates.

Ask first:

- Add any runtime dependency other than the locked sharp dependency, or deviate from the locked sharp version review process.
- Deviate from the specified rate limits, or change CORS, cookie flags, unrelated storage prefixes/provider config, or Worker allowlist.
- Add email/OAuth providers, account conversion, or new PII.
- Remove avatarUrl or change existing Admin response fields.

Never:

- Commit credentials, tokens, cookies, signed URLs, or provider secrets.
- Store avatar/public URLs in the database.
- Put avatars in Asset or reuse Asset authorization.
- Give CUSTOMER a role/membership or trust frontend Admin guards.
- Expose hashes, internal stack traces, or cross-user data.

## 16. Rollout and rollback

- Ship migration/STAFF backfill before public signup.
- Gate registration until staging privilege-isolation smoke passes.
- Gate profile/avatar/library independently.
- Rollback disables routes/navigation but keeps additive tables/data.
- Storage degradation keeps profile readable with initials and returns sanitized avatar-write errors.
- Document flags/config in .env.example with placeholders only.

## 17. Non-goals

- Social profiles, follows, comments, reviews, messaging.
- Purchased-product ownership/warranty/serial registration.
- Initial email verification/reset, OAuth, MFA.
- Self-service email change or account-type conversion.
- Billing, notifications, full clickstream.
- Avatar in Asset Library.

## 18. Acceptance criteria

- Existing users are STAFF with no lost roles/memberships/sessions.
- CUSTOMER registration cannot set or obtain Admin capability.
- CUSTOMER denial is server-tested across Admin route classes.
- Both account types edit only allowed self fields and own sessions/avatar.
- Avatar is validated/re-encoded; DB stores only a relative key; no Asset row.
- Favorites/history are isolated, idempotent, paginated, and public-target-only.
- Disabling history clears it and prevents persistence.
- Public routes and Admin auth stay backward compatible.
- Backend/frontend/full release gates pass; Worker tests pass if changed.
- Runtime dependency audit has no unmitigated reachable critical/high finding; every deferral records reachability, mitigation, owner, and review date.
- Canonical account/architecture/current/deployment docs are updated.

## 19. Locked execution decisions

These decisions remove implementation-time guesswork:

| Topic | Locked decision |
| --- | --- |
| Avatar processor | Use sharp; review supply-chain evidence when installing |
| R2 avatar read | Presigned GetObject, 300-second TTL |
| Local avatar read | Authenticated /api/profile/avatar-content |
| Public-read-only R2 | Avatar mutation capability is false; do not fall back to public URL |
| Upload tracking | ProfileAvatarUpload state machine in section 6 |
| Upload expiry | 15 minutes; staged-object cleanup eligibility after 24 hours |
| Hard delete | Cascade related favorite/history rows |
| Archive/unpublish | Retain rows but filter unavailable targets from responses |
| Existing invalid roles | Stop and report; never auto-repair |
| Account conversion | Excluded; never convert CUSTOMER and STAFF in place |
| Future auth/privacy | OAuth/email/MFA/export/closure excluded from current Definition of Done |

## 20. Feature flag contract

Backend flags, all false when absent in every environment:

    CUSTOMER_REGISTRATION_ENABLED=false
    ACCOUNT_PROFILE_ENABLED=false
    PROFILE_AVATAR_ENABLED=false
    ACCOUNT_LIBRARY_ENABLED=false
    ACCOUNT_HISTORY_ENABLED=false

Tests explicitly set the flags they exercise. Production never inherits a development default. GET /api/account/capabilities is anonymous, cacheable for at most 60 seconds, and returns only these booleans in camelCase. Frontend navigation follows capabilities, but authorization never does.

Dependencies:

- PROFILE_AVATAR_ENABLED requires ACCOUNT_PROFILE_ENABLED and a storage provider with profileMediaWrite plus either signedRead or authenticated local read.
- ACCOUNT_HISTORY_ENABLED requires ACCOUNT_LIBRARY_ENABLED and ACCOUNT_PROFILE_ENABLED.
- Invalid enabled combinations fail configuration parsing at process startup; they do not silently downgrade, except R2_PUBLIC_READ_ONLY which reports avatar mutation false while the flag remains off.
- Disabling a flag hides/rejects new feature traffic with 404 and never deletes data.

## 21. Rate-limit contract

All limits are additive to the existing global API limit of 180 requests/minute. Tests may disable time-based limiters only through NODE_ENV=test while separately unit-testing limiter configuration.

| Surface | Limit |
| --- | --- |
| CUSTOMER registration | 5 attempts/hour/IP and 3 attempts/hour/normalized email |
| CUSTOMER login | Reuse existing policy: lock after 5 failed passwords/user for 15 minutes; throttle after 20 failed attempts/IP in 15 minutes |
| Profile PATCH | 20 attempts/hour/user |
| Password PATCH | 5 attempts/hour/user |
| Avatar initiate | 10 attempts/hour/user and 20 attempts/hour/IP |
| Avatar complete/delete | 30 attempts/hour/user |
| Favorite/history mutations | 60 attempts/minute/user |

Add env overrides with bounded integer parsing; defaults above remain authoritative. Rate-limit keys are normalized and never logged raw when they contain email. A successful request does not reset abuse counters unless the existing auth policy already specifies it.

Exact override names, each bounded from 1 to 10000:

    CUSTOMER_REGISTRATION_PER_HOUR_IP=5
    CUSTOMER_REGISTRATION_PER_HOUR_EMAIL=3
    PROFILE_MUTATION_PER_HOUR_USER=20
    PROFILE_PASSWORD_PER_HOUR_USER=5
    PROFILE_AVATAR_INIT_PER_HOUR_USER=10
    PROFILE_AVATAR_INIT_PER_HOUR_IP=20
    PROFILE_AVATAR_COMPLETE_PER_HOUR_USER=30
    ACCOUNT_LIBRARY_MUTATION_PER_MINUTE_USER=60

## 22. Authorization matrix

| Surface | Anonymous | CUSTOMER | STAFF |
| --- | --- | --- | --- |
| GET /api/account/capabilities | 200 | 200 | 200 |
| POST /api/account/auth/register | Flag-dependent | 409 when already signed in | 403 |
| POST /api/account/auth/login | 200 contract | 409 when already signed in | 403 |
| GET/POST /api/account/auth/me/logout | 401 | Own session | 403 |
| /api/profile/* except avatar content | 401 | Own profile | Own profile |
| GET /api/profile/avatar-content | 401 | Own avatar | Own avatar |
| /api/account/favorites/* | 401 | Own data | 403 |
| /api/account/recently-viewed/* | 401 | Own data | 403 |
| /api/admin/* | 401 | 403 before handler | Existing permission/RBAC behavior |

An integration test must enumerate every mounted /api/admin router class and prove a CUSTOMER actor cannot reach its handler. Frontend route guards are UX only.

## 23. Autonomous execution preconditions

Implementation may start only when all are true:

1. Human explicitly approves this hardened spec and plan.
2. Work occurs in a clean dedicated worktree/branch or the owner explicitly identifies which existing dirty changes belong to this feature. The current dirty worktree is not implicitly authorized for implementation.
3. P0.1 audit completes with zero ambiguous role combinations, or the human supplies an explicit resolution for every finding.
4. Baseline STAFF auth tests pass before production code changes.
5. Local test database and Prisma migration workflow are available.
6. Storage capability tests confirm private R2 sign/read/write for the configured staging target before avatar is enabled there.
7. No concurrent migration is modifying User, Session, OrganizationMembership, SystemRoleAssignment, Product, or Showroom.

## 24. Stop, retry, and rollback policy

Stop and request direction when:

- Account audit finds ambiguous effective roles or implementation would rewrite/delete existing user data.
- A baseline relevant test fails before the feature changes it.
- CORS, cookie domain/SameSite, CSRF, public Worker allowlist, or production secrets must change outside this spec.
- Private R2 capability differs from the locked contract in staging.
- CUSTOMER reaches an Admin handler in any test.
- A task expands beyond five files or two independent subsystems without being split.
- Production deployment or destructive data action lacks explicit authority.

Retry policy:

- Diagnose the root cause, add or tighten a failing test, make the smallest scoped fix, and rerun the narrow command followed by adjacent regressions.
- After three materially identical failed fix cycles, stop with evidence rather than changing architecture silently.
- Transient storage/network checks may retry three times with bounded exponential backoff; never retry validation, authorization, or conflict responses.

Rollback policy:

- Prefer feature-flag disable over destructive schema rollback.
- Never drop additive tables or CUSTOMER data during rollback.
- AvatarKey changes only after processed object promotion succeeds; cleanup failure queues retry and does not invalidate the new avatar.
- Revert only the current vertical slice; never reset or overwrite unrelated worktree changes.
- Frontend navigation stays hidden until backend capability is enabled.

## 25. Evidence contract

Each phase writes the exact evidence filename listed in tasks/plan-user-profile-system.md and tasks/evidence/user-profile/README.md, using TEMPLATE.md. Evidence includes:

- Branch/worktree and relevant commit or diff identity.
- Decisions and assumptions used.
- Migration name and result when applicable.
- Exact commands, exit status, and concise test counts.
- Security/authorization cases exercised.
- Manual checks and anything not verified.
- Rollback/feature-flag check.
- Remaining risks and next allowed task.

Do not paste secrets, cookies, tokens, signed URLs, raw emails, full IPs, or provider credentials into evidence.

## 26. Autonomous Definition of Done

The current autonomous program is complete only when CUSTOMER auth, common profile/preferences, private avatar lifecycle, session/password security center, favorites/recently viewed, history privacy controls, flags, documentation, staging smoke, and all acceptance gates pass.

OAuth, email verification/reset, MFA, data export, account closure, account-type conversion, and production deployment without explicit authority do not block completion. They require separate approved specs or authorization.
