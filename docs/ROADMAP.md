# Roadmap

Only unfinished work belongs here. Completed implementation detail is in Git and
the current contract is in `PROJECT.md`.

## P0 — Before staging or production confidence

- Before integration, preserve the green local full-gate candidate in a clean
  release branch and require remote CI; never infer push/deploy state from a
  local checkout.
- During approved provider review, confirm Render has synchronized the
  `R2_ACCOUNT_ID` variables and uses `/api/ready` for its single routing health
  check. Prove the old signer has drained before presign-deployment attestation;
  `RENDER_INSTANCE_ID` alone identifies only the current instance. Any move to
  multiple instances first requires deployment-wide convergence evidence.
  Configure the separate uptime monitor to call `/api/live`. Render executes a
  pre-deploy command only on a paid eligible service: before relying on the
  migration preflight, upgrade/provision that capability or run the exact gate
  independently with recorded evidence.
- Run User Profile integration and staging smoke with all five flags explicitly
  false, then enable registration, profile, avatar, library, and history in
  dependency order. Verify private R2 avatar access/cleanup and STAFF/CUSTOMER
  cookie/CSRF isolation before human rollout approval.
- Confirm production domains, Render plan/settings, R2 CORS/lifecycle/token,
  PostgreSQL retention/restore owner, Sentry destinations, uptime alerts,
  incident ownership, traffic/SLOs, and supported device/browser matrix. The
  restore rehearsal must rotate the external `ASSET_DATABASE_GENERATION` and
  `AssetRuntimeIdentity.installationId`, reconcile copied active cleanup state
  before service resumes, and prove old approval/barrier fingerprints fail closed.
- Audit production preview metadata/storage read-only before proposing a
  separately approved repair.
- Provision the dedicated `showroom-staging-assets` R2 bucket and staging Worker,
  issue least-privilege credentials, then prove presign freeze/drain,
  hold-preservation, late-PUT controls and quarantine restore. Cloudflare R2
  currently exposes no atomic conditional DeleteObject contract; HEAD→DELETE
  and age-only lifecycle are both forbidden outside the controlled freeze.
  Production cleanup remains blocked
  until the staging apply/rollback rehearsal, selective DB graph rollback, and
  external append-only approval/journal authority pass.
- Complete the cleanup executor after the implemented DB journal, verified
  local/R2 quarantine copy, and durable presign leases: fence every HTTP and
  background content/reference writer, persist external approval/journal/result
  records, implement idempotent apply/compensation, separately fenced recovery
  for crashed active leases, and exact-key restore; prove crash recovery before
  exposing any staging apply command. Manifest-derived candidate-set digest
  binding, logical cleanup-unit limits, singleton activation, exact journal
  replay, reserved private/reconcilable quarantine, environment-bound evidence,
  and environment/DB/revision/deployment-epoch-attested pre-lease capability
  drain are implemented but do not
  authorize deletion by themselves.

## P1 — Product and editor completion

- Run the Product 3D staging benchmark on the accepted integrated-GPU desktop and
  a physical mid-range Android 2023+ device using file-cabinets, Orion, broken HDR
  and rapid model/environment switching fixtures. Tune global tiers/budgets when
  needed; do not introduce per-model exceptions.
- Complete manual Showroom editor QA at 1280×720 and 1440×900: load/edit/media,
  save/publish, keyboard flow, scale boundary, telemetry and thumbnail fallback.
  Run final screenshot, axe, Lighthouse, console and network review.
- Benchmark Showroom scene budgets on accepted devices with representative
  light/medium/heavy scenes, including 0/4/8/12 ceiling lights and 0/1/2 shadow
  spotlights at high/balanced/constrained quality. Keep the 12-light and
  two-shadow limits until physical-device evidence supports changing them.
- Run real GLB floor-clamp, local-import reload/recovery, promotion fault
  injection, and 200/500-placement performance matrices.
- Finish Guided Tour migration: audit approved environments, resolve class C
  records, instrument dual-read usage, canary selected products, switch new
  products to hotspot navigation, prove an observation window with zero legacy
  usage, then separately approve removal of viewer/backend `TourStep` paths and
  its table. Keep published snapshots untouched until normal publish.
- Add deterministic visual regression for critical public/Admin/WebGL states and
  real-browser performance traces.

## P2 — Architecture and scale

- Finish the existing indexable `AssetUsage` projection with transactional
  writers, backfill parity, and a delete-guard rollout that retains authoritative
  scanning until parity is proven. The current production projection is missing
  209 live references and cannot authorize deletion.
- Continue decomposing the 4,000+ line Showroom editor by capability: inspector,
  save/API orchestration, camera/keyboard controller, and layout shell.
- Migrate Showroom camera ownership and scene preparation to the reusable Product
  motion/coordinator modules after Product staging evidence is accepted; do not
  extend the older multi-writer/warm-up pattern meanwhile.
- Add an initial-route total bundle budget, optional viewer prefetch based on
  measured benefit, and GPU/material lifecycle browser measurements.
- Remove dead/shared base CSS only after page-by-page visual regression exists.
- Add operational dashboards for API health, failed upload/preview/publish, audit
  failures, and stale content.
- Finish the `AssetUploadSession` rollout with explicit resume/discard UI and
  E2E coverage across every upload surface. Add a DB-backed presign-freeze
  authority, drain all persisted capabilities plus grace, and reconcile staging
  only while that freeze is held. Preserve hold/recovery objects. Never use
  HEAD→DELETE or an age-only lifecycle as a substitute for this authority.

## P1 — Customer identity and community V1

- Complete the Google OIDC rollout. The default-false server authorization-code
  flow, state/nonce/S256 PKCE, ID-token verification, opaque session creation,
  identity collision refusal, explicit password-confirmed linking, and fresh
  Google reauthentication before Google-only closure are in the checkout.
  LINK/CLOSE callback completion is exact-session bound. Closure is atomic for
  database data, queues external avatar cleanup after commit, stores only a
  versioned HMAC Google-sub tombstone for 90 days, and has explicit tombstone
  and OAuth-transaction cleanup commands; it never relies on a foreign-key cascade. The
  production migration and separate server-only local/production web-client
  configurations are in place. The local web client has completed a real
  Customer callback against the migrated local database; Production remains
  deliberately disabled until a controlled callback window is approved. Do
  not store Google access/refresh tokens
  or auto-link by email.
- Implement Customer Product reviews (one 1--5 rating plus plain-text body per
  Product), plain-text Showroom comments, reason-coded reporting, Customer
  activity management and SYSTEM_ADMIN moderation/audit. The Customer activity,
  public Product/Showroom contribution and report surfaces, and the System
  Admin moderation workspace are in the checkout behind the default-false
  capability. Preserve public
  privacy boundaries, pagination, ownership checks, email-verification gates,
  rate limits and account export/closure semantics. Accept writes and publish
  reads only for `PUBLISHED` targets; `UNLISTED`, drafts and archives must not
  leak community content.
- Distinct local and production Google OAuth web credentials and exact redirect
  URIs are configured. Resend transport from the verified production sender
  has passed a controlled delivery check; prove the application verification-
  email flow, Customer/STAFF cookie isolation, OAuth replay protection and
  moderation/report handling in an approved controlled rollout before enabling
  either Customer flag.
  Repository configuration alone is not rollout evidence. Account closure
  deletes public bodies/ratings immediately, keeps reports/moderation/audit for
  365 days under legal hold, and keeps only a server-HMAC Google-sub tombstone
  for 90 days; do not let foreign-key cascade or anonymization alter that
  approved policy.

## Future product work

- MFA, additional identity providers, SSO, Customer comparison, comment
  replies/reactions/media, and multi-organization STAFF membership.
- Video hotspot media after introducing a validated `VIDEO` AssetKind.
- Rich hotspot marker shapes/icons/labels, a first-class layer registry, richer
  analytics without unnecessary PII, and per-mesh material mapping.
- Richer collision/custom meshes, optional image optimization/provenance,
  collaborative editing and version history.
- Mobile Admin only after an explicit product decision; current policy is a
  desktop workspace. Public viewer mobile support is a separate concern.

## Pending decisions

- Production Google OAuth credential owner, redirect domains, sender-domain
  verification and future MFA requirements.
- Backup retention, restore owner, source-asset retention and legal requirements.
- Expected traffic, SLOs and supported browser/device matrix.
- Infinite Studio fallback for legacy radii and cross-device local-import
  recovery.
- Whether visitor look sensitivity is configurable.
- Whether Guided Waypoint `introMode: play_intro` should be implemented or
  removed during legacy cleanup.
