# Roadmap

Only unfinished work belongs here. Completed implementation detail is in Git and
the current contract is in `PROJECT.md`.

## P0 — Before staging or production confidence

- Before integration, preserve the green local full-gate candidate in a clean
  release branch and require remote CI; never infer push/deploy state from a
  local checkout.
- GitHub Actions monitor configuration is merged on `main`: it probes the
  public VPS live/ready, Worker and frontend endpoints every 15 minutes, with
  three retries and a deduplicated incident issue assigned to the owner.
  A manual dispatch on 2026-09-05 was rejected before job startup because the
  GitHub account reported failed recent payment or a spending-limit condition.
  Do not claim monitoring is operational until the account condition is
  resolved and a dispatch passes. Cloudflare Full (strict) and Always Use HTTPS
  are verified.
- Run User Profile integration and staging smoke with all five flags explicitly
  false, then enable registration, profile, avatar, library, and history in
  dependency order. Verify private R2 avatar access/cleanup and STAFF/CUSTOMER
  cookie/CSRF isolation before human rollout approval.
- The production Sentry controlled event reached the project, triggered its
  Email rule, and the mailbox owner confirmed the received “New issue” email.
  The alert destination is routed to `huykhugclone98@gmail.com`. Retain 30 days
  of SLO, queue/audit and uptime evidence before claiming compliance.
- Retain V2/V3 rollout evidence: the 2026-08-28 production canary applied the
  pg-boss, composition and heartbeat migrations, verified queue setup, worker
  heartbeat and V3 audit, and retired the V1/GitHub cron. Review bounded
  backfill and 30-day queue/audit evidence before declaring P95 <2 minutes.
- Run the separate Showroom-cover-preview rollout: apply the additive
  `ShowroomPreviewJob` migration, keep `SHOWROOM_PREVIEW_ENABLED=false` through
  local/staging smoke, inspect the dry-run candidate list, then start one
  `showroom-previews` worker and submit a bounded backfill. Verify manual and
  gallery precedence, stale-generation fencing, queue/DLQ counts and rendered
  card quality before enabling any production exposure.
- Provision the dedicated `showroom-staging-assets` R2 bucket and staging Worker,
  issue least-privilege credentials, then prove presign freeze/drain,
  hold-preservation, late-PUT controls and quarantine restore. Cloudflare R2
  currently exposes no atomic conditional DeleteObject contract; HEAD→DELETE
  and age-only lifecycle are both forbidden outside the controlled freeze.
  Production cleanup remains blocked
  until the staging apply/rollback rehearsal, selective DB graph rollback, and
  external append-only approval/journal authority pass.
- Provision the adaptive MODEL derivative worker in staging with concurrency 1,
  its enable flag initially false, least-privilege R2 credentials and queue
  monitoring. Reproduce the ROOM1 baseline on a physical mid-range Android,
  run fixture/visual/browser gates, then perform a separately approved staging
  backfill. Production canary, rollback drill and ROOM1 rollout remain blocked
  until those measurements and explicit production authorization exist.

## P1 — Product and editor completion

- Run the Product 3D local release-candidate benchmark on the accepted
  integrated-GPU desktop and a physical mid-range Android 2023+ device using
  file-cabinets, Orion, broken HDR and rapid model/environment switching
  fixtures. Tune global tiers/budgets when needed; do not introduce per-model
  exceptions.
- Collect the remaining external Showroom editor evidence on accepted physical
  hardware: headed 1280×720/1440×900 load/edit/media, save/publish, keyboard,
  scale-boundary, telemetry and thumbnail-fallback checks, plus the five-user
  desirability study. Local production-build flows, axe, Lighthouse,
  console/network review, and deterministic editor visual baselines are
  complete; do not treat those local results as a substitute for user/device
  evidence.
- Benchmark Showroom scene budgets on accepted devices with representative
  light/medium/heavy scenes, including 0/4/8/12 ceiling lights and 0/1/2 shadow
  spotlights at high/balanced/constrained quality. Keep the 12-light and
  two-shadow limits until physical-device evidence supports changing them.
- Run real GLB floor-clamp, local-import reload/recovery and promotion fault
  injection on accepted devices. The local 50/200/500-placement harness is in
  place; collect its headed integrated-GPU/device evidence before setting or
  changing performance budgets.
- Collect public Viewer cold/warm 50/200/500 streaming evidence on Chrome and
  Edge using the accepted 8 GB integrated-GPU desktop, then release the two
  reversible flags in order: complete derivative/content-cap coverage first,
  Viewer streaming second. Require initial-region readiness, active-frame p95
  at most 33 ms, no interaction long task over 100 ms and zero false WebGL
  fallbacks before enabling either production artifact. These Vite flags are
  global, not a percentage canary; retain the preceding immutable artifact for
  rollback. Cache eviction remains out of scope until a cross-Viewer/Product-
  Modal lease contract exists.
- Finish Guided Tour migration: audit approved environments, resolve class C
  records, instrument dual-read usage, canary selected products, switch new
  products to hotspot navigation, prove an observation window with zero legacy
  usage, then separately approve removal of viewer/backend `TourStep` paths and
  its table. Keep published snapshots untouched until normal publish.
- Extend deterministic visual regression beyond the completed Showroom editor
  coverage to the remaining critical public/Admin/WebGL states, and collect
  headed real-browser performance traces on accepted hardware.

## P2 — Architecture and scale

- Finish the existing indexable `AssetUsage` projection with transactional
  writers, backfill parity, and a delete-guard rollout that retains authoritative
  scanning until parity is proven. The current production projection is missing
  209 live references and cannot authorize deletion.
- Finish converging Showroom camera ownership to the reusable Product motion
  primitives after Product accepted-device evidence is collected. Showroom resource
  preparation already uses the generation/attempt-scoped lifecycle with model
  retry and HDR degradation; do not extend the remaining dedicated camera/
  warm-up interaction pattern meanwhile.
- Add an initial-route total bundle budget and use the new Viewer telemetry to
  decide whether further prefetch or a cache-lease/eviction design has measured
  benefit; do not add unconditional GPU eviction without that ownership model.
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
  configurations are deployed behind the default-false Customer flags. The local web client has completed a real
  Customer callback against the migrated local database; Production remains
  deliberately disabled until a controlled callback window is approved. Do
  not store Google access/refresh tokens
  or auto-link by email.
- Implement Customer Product reviews (one 1--5 rating plus plain-text body per
  Product), plain-text Showroom comments, reason-coded reporting, Customer
  activity management and SYSTEM_ADMIN moderation/audit. The Customer activity,
  public Product/Showroom contribution and report surfaces, and the System
  Admin moderation workspace are deployed behind the default-false
  capability. Preserve public
  privacy boundaries, pagination, ownership checks, email-verification gates,
  rate limits and account export/closure semantics. Accept writes and publish
  reads only for `PUBLISHED` targets; `UNLISTED`, drafts and archives must not
  leak community content.
- Distinct local and production Google OAuth web credentials and exact redirect
  URIs are configured. Prove real verification-email delivery, Customer/STAFF
  cookie isolation, OAuth replay protection and moderation/report handling in
  an approved controlled rollout before enabling either Customer flag.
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
