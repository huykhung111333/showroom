# Account Export and Closure — Future Specification

Status: FUTURE / NOT IMPLEMENTED  
Owner: Product, Security, Privacy, Operations  
Depends on: `16_USER_PROFILE_SYSTEM_SPEC.md`

## Purpose and boundary

This document defines a future, separately reviewed capability for CUSTOMER data export and account closure. The current profile system does not expose export, closure, deletion, or anonymization endpoints. UI may describe these controls only as unavailable.

STAFF account removal remains an operator workflow and is out of scope. No implementation may reuse Admin delete actions for CUSTOMER self-service closure.

## Export contract

- Require a live CUSTOMER session and recent password reauthentication. The reauthentication proof expires after 10 minutes, is single-purpose, and is never persisted as plaintext.
- Create an asynchronous export job with an opaque id owned by the session user. Cross-user ids return 404.
- Export only the user's profile/preferences, favorite ids and timestamps, view-history data, and account/security metadata that policy permits. Never export password hashes, session tokens/hashes, login-attempt internals, audit records belonging to other actors, storage keys, signed URLs, or provider credentials.
- Produce a documented, versioned JSON archive. Any downloadable archive is encrypted at rest, delivered through a short-lived private URL, and automatically expires.
- Rate-limit job creation and download. Audit requested/completed/downloaded/expired states with bounded metadata and request correlation.

## Closure lifecycle

1. Require recent password reauthentication and an explicit typed confirmation.
2. Revoke all sessions and block new login immediately after acceptance.
3. Enter a 14-day recoverable closure window. Login during this window requires reauthentication and explicit cancellation of closure.
4. After the window, enqueue deletion/anonymization. The job is idempotent and resumes safely after partial failure.
5. Delete private avatar objects and CUSTOMER-owned profile/library rows. Retain only records required by law, fraud prevention, financial obligations, or security investigations; retained rows must be minimized and access-controlled.
6. Replace identifiers in retained operational/audit records with a non-reversible closure reference where feasible. Do not silently reassign CUSTOMER content to STAFF or another organization.

Database cascades are not the orchestration mechanism: provider objects and retention exceptions require a durable job with retry state. A successful API response means closure was scheduled, not that every downstream byte was already erased.

## Retention policy decisions required before implementation

- Legal/product approval for the 14-day recovery window.
- Exact retention periods for audit, security, abuse, backup, and support records.
- Backup deletion semantics and the maximum time until expired backups rotate out.
- Treatment of future purchases, invoices, consent records, shared content, and legal holds.
- User-facing wording and support escalation for failed or delayed deletion.

## Failure, rollback, and recovery

- Feature flags default off independently for export and closure.
- Before irreversible deletion begins, rollback cancels queued jobs and restores login only after a security review.
- After irreversible deletion begins, rollback means safely resuming to completion; deleted data is not reconstructed from analytics, audit logs, or backups.
- Export failures preserve source data and expose a retryable generic state. Closure failures keep login blocked and alert operators without logging PII or object keys.
- Deployment rollback must not remove job-state tables while jobs exist.

## Human gates

Implementation requires privacy/legal approval, security threat-model review, data-map review, disaster-recovery rehearsal, accessibility review, and staging evidence with synthetic accounts. Production enablement requires named Product, Security, Privacy, and Operations approvers.

## Acceptance evidence for a future project

- Owner isolation, reauthentication expiry, CSRF, throttling, and generic errors have automated coverage.
- Export schema and retention manifest are versioned and reviewed.
- Closure is idempotent across database, private storage, audit, queues, and backups.
- Recovery-window cancellation and post-window no-restore behavior pass staging drills.
- No secret, password material, session token/hash, private key, or signed URL appears in responses, exports, logs, or audit metadata.
