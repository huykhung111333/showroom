# Roadmap

Last consolidated: 2026-07-09.

This roadmap is canonical. `SPEC.md` and `tasks/plan.md`/`tasks/todo.md` remain
tracked as historical implementation notes and may contain lower-level status
that has not yet been consolidated.

## Immediate Manual Review

These items are complete in code according to the previous task lists, but still
need human/manual validation before production confidence:

- Keyboard-only tour of Showroom V2 editor: remove-all, lock, reset, sort.
- Real GLB QA matrix for floor clamp and snap-to-floor behavior.
- Imported GLB re-render, tab switch, and same-browser reload recovery.
- Fault-injection for local-product promotion: no duplicate Product creation
  and no snapshot reference to a local-only ID.
- Performance profiling at 200 placements and, if needed, 500 placements.

## Production Infrastructure

1. Confirm Vercel project, production branch, env vars, and deployment policy.
2. Confirm Render service plan, health check, environment values, and database
   settings.
3. Confirm Cloudflare R2 bucket CORS, lifecycle rules, scoped token, Worker
   binding, and public/custom domain.
4. Run an end-to-end R2 pilot with real credentials.
5. Confirm PostgreSQL backup retention, restore owner, and perform a restore
   drill.
6. Configure Sentry DSNs, alert destinations, severity ownership, and uptime
   checks.
7. Require GitHub Actions release verification before merging to the production
   branch.

## Asset Readiness

1. Run `backend/scripts/verifyAssetSizes.js` against production assets.
2. Run `backend/scripts/optimizeAssets.js --dry-run` before any live
   optimization.
3. Target GLB below 10 MB where visual quality permits.
4. Target HDR below 8 MB, ideally closer to 2 MB for web delivery.
5. Remove duplicate static runtime assets from `frontend/public/` only after R2
   is proven as the canonical production delivery path.
6. Define source-asset backup and version retention policy.

## Admin And Product UX

Product Visual Editor remaining work:

- Complete publish validation for hotspot and tour data.
- Persist and publish the remaining tour transition fields.
- Add ProductPreset backend/API support and preset picker UI.
- Add version/revert UI, richer product information editing, shortcut help,
  loading skeletons, and a canvas error boundary.
- Lazy-load the editor canvas and complete publish/revert/validation E2E and
  visual regression coverage.

Pending Admin UX follow-up:

- Add visual regression coverage for dense Admin catalog screens.
- Decide whether mobile-specific Admin pages are needed or whether mobile
  should remain unsupported for operator workflows.
- Add saved audit queries or dashboard shortcuts for common operational
  investigations.
- Continue consolidating shared Admin table/filter/modal primitives only where
  duplication creates maintenance risk.

Product editor Admin follow-up:

- Shared `CollapsibleSection`.
- Drag reorder for product config collections.
- Product editor draft recovery.
- Shortcut help overlay.

Showroom V2 deferred improvements:

- Product owner confirmation for Infinite Studio fallback behavior on legacy
  showrooms without explicit radii.
- Decide whether same-browser recovery is enough for imported files.
- Decide whether camera look sensitivity is a real visitor requirement.
- Decide whether Image Placement needs richer authoring controls beyond the
  implemented decoration-only textured-plane MVP.
- Add optional image optimization/versioning/provenance workflow.
- Add READY thumbnail orphan reporting before automatic cleanup.

## Security And Identity

The account system MVP (`docs/08_ACCOUNT_SYSTEM_SPEC.md`) shipped real user
accounts, org-scoped roles, session revocation, login throttling, CSRF, and
per-operator audit attribution — this is no longer future work. Remaining
gaps before broad external customer onboarding:

- Enforce `PENDING_PASSWORD_CHANGE`: users created with a temporary password
  are never forced to change it, and no self-service change-password endpoint
  exists yet.
- MFA and an SSO/production identity provider (Google/Microsoft).
- Email provider for invite/reset flows.
- Multi-organization membership per user (schema already supports it via
  zero-migration `@@unique([userId, organizationId])`, only enforced
  single-org today).
- Full list in `docs/08_ACCOUNT_SYSTEM_SPEC.md` § Deferred Phase Backlog.

## Testing And Observability

- Add visual regression or screenshot assertions for critical 3D states where
  stable enough.
- Add real-browser performance traces for V2 viewer and editor.
- Confirm production Sentry is receiving frontend/backend events with safe
  redaction.
- Add dashboards or saved queries for API health, failed uploads, failed
  publish attempts, and audit write failures.
- Re-run dependency audits after Prisma-compatible upstream security updates.

## Future Product Ideas

- Richer hotspot and guided-tour authoring beyond the current placement and
  camera-capture tools.
- Per-mesh/material variant mapping.
- Richer room collision, quality presets, and custom collision meshes.
- Localization/i18n. The first frontend-only UI pass is specified in
  `docs/09_I18N_SPEC.md`.
- Visitor favorites.
- Analytics and content lifecycle dashboards.
- Collaborative editing and version history beyond one live version plus one
  working copy.
