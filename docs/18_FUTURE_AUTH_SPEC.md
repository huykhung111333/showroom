# Future Customer Authentication — Specification Boundary

Status: FUTURE / NOT IMPLEMENTED  
Owner: Product, Security, Identity, Operations  
Depends on: `16_USER_PROFILE_SYSTEM_SPEC.md`

## Purpose and non-goals

This document reserves the design boundary for email verification, password reset, OAuth/OIDC linking, and MFA. The current release implements email/password registration and cookie sessions only. It must not display a provider, verification, reset, or MFA flow as available.

No test-only API key, seeded credential, Admin bootstrap path, or frontend route guard may become a production identity mechanism.

## Common identity rules

- Normalize email exactly once using the existing account contract and preserve one canonical unique identity.
- Provider callbacks, reset links, verification links, and MFA challenges use server-generated, single-use, purpose-bound, short-lived secrets stored only as hashes.
- Authentication responses remain non-enumerating. Throttles apply by normalized account and privacy-preserving network signal.
- Successful credential recovery or MFA reset revokes all existing sessions. Ordinary provider linking requires recent password/MFA reauthentication and keeps the current session only when explicitly reviewed.
- CUSTOMER identity flows never grant STAFF account type, role, permission, or organization membership. STAFF federation is a separate project.

## Email verification and password reset

- Verification is optional for account creation only after Product decides which features require a verified address. Resend is idempotent and rate-limited.
- Password reset request returns the same response for known and unknown addresses. A valid reset proof expires within 30 minutes and is invalidated on first use or password change.
- Changing the account email requires recent reauthentication, verification of the new address, notification to the old address, and a rollback window defined with Support/Security.
- Email delivery requires reviewed SPF, DKIM, DMARC, bounce, complaint, template localization, and provider data-processing terms before enablement.

## OAuth/OIDC provider linking

- Use Authorization Code with PKCE and exact redirect URI allowlists. Validate issuer, audience, state, nonce, timestamps, and signature using current provider metadata.
- Never auto-link solely because provider email text matches an existing account. Linking requires an authenticated current account or a separately approved verified-email proof with collision handling.
- Store provider subject plus issuer as the stable external key; do not use display name or mutable email as identity.
- Unlink requires recent reauthentication and must be blocked when it would leave the user with no usable login method.
- Provider outage does not bypass local policy or convert CUSTOMER to STAFF. Callback errors are generic and provider tokens never reach the browser, logs, analytics, or audit metadata.

## MFA and recovery

- Start with standards-based TOTP or WebAuthn after a separate usability/security decision. SMS is not a default recovery factor.
- Enrollment requires recent reauthentication and confirmation of the new factor. Recovery codes are one-time, hashed, shown once, and regenerating them invalidates the old set.
- Step-up policy must name protected actions: password/email change, provider link/unlink, MFA changes, export, and closure.
- Recovery and factor reset require a high-assurance support process with audit, delay, notifications, and abuse monitoring. Support cannot read or generate a user's factor secret.

## Data model and API review gates

Before implementation, approve separate tables for hashed purpose tokens, external identities, factors, recovery codes, and security events. Every table needs ownership, uniqueness, expiry, cascade/retention, and key-rotation contracts. Public API shapes require an addendum to the account API contract before code is merged.

## Rollout and rollback

- Each capability has an independent false-by-default server flag and anonymous capability boolean. Frontend flags are presentation only.
- Roll out to synthetic/internal accounts, then a small CUSTOMER cohort. Monitor login success, callback/reset failure, lockout, recovery, abuse, mail delivery, and support volume.
- Rollback disables new enrollment/linking first. Existing users must retain at least one safe login path; never remove provider/factor data before migration evidence confirms fallback credentials.
- Provider secret/key rotation is rehearsed with overlapping validity. Emergency provider disablement revokes affected sessions only according to the approved incident runbook.

## Human gates and acceptance evidence

Production work requires Product, Security, Privacy/Legal, Support, Accessibility, and Operations review. Provider-specific legal terms and threat models are mandatory. Staging must prove CSRF/state/nonce/replay defenses, account-collision handling, session revocation, recovery, key rotation, provider outage, localization, and rollback using non-production identities.
