# Roadmap

Only unfinished work belongs here. Completed implementation detail is in Git and
the current contract is in `PROJECT.md`.

## P0 — Before staging or production confidence

- Resolve the existing backend `proxy-addr` critical advisory (IPv4-mapped
  IPv6 trust-subnet spoofing) and `sharp` high advisory (librsvg
  CVE-2026-96889), then rerun the complete local release gate and remote CI
  before a full application release. Do not suppress the audit or infer green
  CI from frontend checks. The approved UI is deployed at
  `release-homepage-20261015-23eb2997`; backend/worker runtime remains at
  `871d4711`, and CI run `38767950683` failed at that audit gate.
- Observe the HTTPS clock fallback, restored scheduled health probes and daily
  backup chain over a fresh window before claiming 30-day uptime/SLO compliance.
  Review authenticated session/token expiry and Google callbacks after the
  clock correction; server timestamps alone cannot date the earlier drift.
- Preserve the repaired executable bits, backup ordering, recovery
  configuration and runner restart settings during future releases. The
  homepage source archive includes the recovery changes and extraction
  verified the deployment/off-site-backup executables; the UI-only operation
  did not reinstall system units or restart the runner.
- Reconcile all seven enabled production Customer capabilities with their
  required evidence and release-owner intent, especially avatar cleanup and
  Google callbacks. Staging currently has all seven false; its earlier smoke
  does not prove the production rollout. Do not silently toggle flags.
- Verify the staging candidate frontend/hostname and dedicated asset Worker;
  the isolated staging API and database exist, but are not by themselves a
  complete browser/asset acceptance environment.
- Recheck Sentry delivery and retain current queue/audit/SLO evidence. Healthy
  preview-worker status does not establish queue P95 or 30-day compliance.
- Keep `SHOWROOM_PREVIEW_ENABLED=false` in production until manual/gallery
  precedence, stale-generation fencing and production exposure pass a reviewed
  rollout. The one-item staging cover result is not production acceptance.
- Verify/provision the dedicated `showroom-staging-assets` R2 bucket and staging
  Worker, verify least-privilege credentials, then prove presign freeze/drain,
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
  scanning until parity is proven. The earlier finding of 209 missing live
  references is historical; repeat the inventory before using any count or
  authorizing deletion. The August cleanup task baselines also need fresh
  inventory and cannot authorize a current destructive batch.
- Finish converging Showroom camera ownership to the reusable Product motion
  primitives after Product accepted-device evidence is collected. Showroom resource
  preparation already uses the generation/attempt-scoped lifecycle with model
  retry and HDR degradation; do not extend the remaining dedicated camera/
  warm-up interaction pattern meanwhile.
- Preserve headroom in the existing initial-route total bundle budget
  (242.7/250 KB gzip in the current local build) and use Viewer telemetry to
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

- Prove the enabled production Google flow after clock recovery: callback,
  replay protection, identity collision refusal, password-confirmed linking,
  exact-session LINK/CLOSE completion and fresh Google-only reauthentication.
  Verify the configured credential owner and exact redirect URI against provider
  state. Never store Google access/refresh tokens or auto-link by email.
- Exercise the implemented Product reviews, Showroom comments, reason-coded
  reporting, Customer activity and SYSTEM_ADMIN moderation/audit with approved
  test accounts. Public sampled reads already return 200, but writes,
  ownership, verified-email, pagination, rate-limit and non-PUBLISHED-target
  boundaries need current end-to-end evidence.
- Prove real verification/recovery email delivery with the configured Resend
  adapter, Customer/STAFF cookie isolation, avatar write/private-read/cleanup,
  export and closure. Preserve immediate body/rating erasure, 365-day
  report/moderation/audit retention under legal hold, 90-day HMAC-only Google
  tombstones and post-commit avatar cleanup. Do not treat enabled flags or
  signed-out browser checks as acceptance of these transactions.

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
