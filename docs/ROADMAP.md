# Roadmap

Only unfinished work belongs here. Completed implementation detail is in Git and
the current contract is in `PROJECT.md`.

## P0 — Before staging or production confidence

- Before integration, preserve the green local full-gate candidate in a clean
  release branch and require remote CI, except for the owner-approved PR #35
  billing exception documented in `OPERATIONS.md`; never infer push/deploy
  state from a local checkout.
- Verification is risk-based: each change runs its focused regression test and
  the relevant build/lint check once. Run `npm run release:verify` once for the
  final unchanged release candidate, then rely on remote CI for that same
  commit. Re-run a full gate only when the candidate changes or evidence shows
  a failure. One read-only smoke per environment after deployment is enough;
  do not repeat broad suites merely as reassurance. Physical-device, restore,
  security and real-user acceptance evidence remain mandatory where listed.
- GitHub Actions monitor is operational on the dedicated non-root VPS
  `uptime-monitor` runner: it probes public live/ready, Worker and frontend
  endpoints every 15 minutes with three retries and a deduplicated owner-assigned
  issue. A healthy manual dispatch passed on 2026-09-05; a controlled `.invalid`
  dispatch created, assigned, and then audit-closed a separate test incident.
  The private repository had exhausted its 2,000 GitHub Free hosted-runner
  minutes, so this monitor consumes no hosted-runner quota. Cloudflare Full
  (strict) and Always Use HTTPS are verified; retain 30 days before asserting
  uptime compliance.
- The isolated VPS staging stack passed the all-false Customer capability and
  STAFF/CUSTOMER cookie/CSRF smoke. Its dedicated least-privilege R2 credential
  passed direct private-avatar upload and signed-read verification. Keep all
  Customer rollout flags false until the separately reviewed rollout order.
- The production Sentry controlled event reached the project, triggered its
  Email rule, and the mailbox owner confirmed the received “New issue” email.
  The alert destination is routed to `huykhugclone98@gmail.com`. Retain 30 days
  of SLO, queue/audit and uptime evidence before claiming compliance.
- Private off-host backup uses a root-only RSA recipient certificate and a
  private R2 bucket. An encrypted R2 download, decrypt and disposable
  PostgreSQL restore drill passed. Daily retention keeps 14 archives and Sunday
  duplication retains eight ISO weeks; a remote retention manifest is written
  before any named encrypted candidate is deleted.
- Retain V2/V3 rollout evidence: the 2026-08-28 production canary applied the
  pg-boss, composition and heartbeat migrations, verified queue setup, worker
  heartbeat and V3 audit, and retired the V1/GitHub cron. Review bounded
  backfill and 30-day queue/audit evidence before declaring P95 <2 minutes.
- The cover-preview staging dry run and one-item backfill produced a 1280x720
  WebP and an audit event. The failed pre-fix job remains in the staging DLQ as
  diagnostic evidence. Keep `SHOWROOM_PREVIEW_ENABLED=false` in production;
  manual/gallery precedence, stale-generation fencing and production exposure
  require a separate reviewed rollout.
- Provision the dedicated `showroom-staging-assets` R2 bucket and staging Worker,
  issue least-privilege credentials, then prove presign freeze/drain,
  hold-preservation, late-PUT controls and quarantine restore. Cloudflare R2
  currently exposes no atomic conditional DeleteObject contract; HEAD→DELETE
  and age-only lifecycle are both forbidden outside the controlled freeze.
  Production cleanup remains blocked
  until the staging apply/rollback rehearsal, selective DB graph rollback, and
  external append-only approval/journal authority pass.
- The staging derivative worker ran one GLB at concurrency one; BALANCED and
  CONSTRAINED artifacts both reached READY with provenance and public read-back.
  Android ROOM1 on a physical mid-range device and any production rollout remain
  deferred until real-device evidence and explicit production authorization.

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
