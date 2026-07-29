# Roadmap

Only unfinished work belongs here. Completed implementation detail is in Git and
the current contract is in `PROJECT.md`.

## P0 — Before staging or production confidence

- Before integration, review worktree ownership, create a clean baseline, and
  rerun the full gate; never infer push/deploy state from a local checkout.
- During approved provider review, confirm Render has synchronized the
  `R2_ACCOUNT_ID` variables and uses `/api/ready` for its single routing health
  check. Configure the separate uptime monitor to call `/api/live`.
- Run User Profile integration and staging smoke with all five flags explicitly
  false, then enable registration, profile, avatar, library, and history in
  dependency order. Verify private R2 avatar access/cleanup and STAFF/CUSTOMER
  cookie/CSRF isolation before human rollout approval.
- Confirm production domains, Render plan/settings, R2 CORS/lifecycle/token,
  PostgreSQL retention/restore owner, Sentry destinations, uptime alerts,
  incident ownership, traffic/SLOs, and supported device/browser matrix.
- Audit production preview metadata/storage read-only before proposing a
  separately approved repair.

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

- Implement an indexable `AssetUsage` projection with schema, idempotent backfill,
  transactional writers, reconciliation, scoped indexes, and a delete-guard
  rollout that retains authoritative scanning until parity is proven.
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

## Future product work

- MFA, OAuth/OIDC/SSO, verified email, invite/password reset, recovery and
  multi-organization user membership.
- CUSTOMER export and account closure. This requires retention/legal-hold rules,
  async encrypted exports, recent reauthentication, cooling-off, idempotent
  deletion/anonymization, audit, rollback and operator approval; no endpoint is
  implemented today.
- Video hotspot media after introducing a validated `VIDEO` AssetKind.
- Rich hotspot marker shapes/icons/labels, a first-class layer registry, richer
  analytics without unnecessary PII, and per-mesh material mapping.
- Richer collision/custom meshes, optional image optimization/provenance,
  collaborative editing and version history.
- Mobile Admin only after an explicit product decision; current policy is a
  desktop workspace. Public viewer mobile support is a separate concern.

## Pending decisions

- Production identity provider and MFA requirements.
- Production domains and provider ownership.
- Backup retention, restore owner, source-asset retention and legal requirements.
- Expected traffic, SLOs and supported browser/device matrix.
- Infinite Studio fallback for legacy radii and cross-device local-import
  recovery.
- Whether visitor look sensitivity is configurable.
- Whether Guided Waypoint `introMode: play_intro` should be implemented or
  removed during legacy cleanup.
