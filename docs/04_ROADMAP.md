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

Product Visual Editor: ProductPreset backend/API + preset picker, revert UI,
loading skeletons, canvas error boundary, lazy-loaded canvas, draft recovery
(server-side autosave), a shared `CollapsibleSection`, and drag reorder for
tour steps/colors/materials/gallery/hotspots are all implemented. Publish-time
validation covers hotspot and tour duplicate-id/bounds/ref checks, and
`dwellDuration` round-trips through publish, revert, and duplication. A
shortcut-help overlay is mounted in the editor's own header. Remaining open
idea, not a gap:

- Richer product information editing (e.g. SEO meta/keywords) — nothing
  currently requires it; revisit if content/SEO needs surface.

Full visual-regression/screenshot-diff coverage for the editor canvas remains
a known gap — see `docs/07_KNOWN_ISSUES.md` ("Visual WebGL regression coverage
is limited"), not tracked separately here.

Pending Admin UX follow-up:

- Add visual regression coverage for dense Admin catalog screens.
- Decide whether mobile-specific Admin pages are needed or whether mobile
  should remain unsupported for operator workflows.
- Add saved audit queries or dashboard shortcuts for common operational
  investigations.
- Continue consolidating shared Admin table/filter/modal primitives only where
  duplication creates maintenance risk.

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

- Video hotspot media: `action.media.type: "video"` already round-trips
  losslessly, but there is no upload path — the only spare `AssetKind` is
  `OTHER`, which skips extension/content-type/header validation, so wiring
  video through it would be a real regression rather than a shortcut. Needs a
  `VIDEO` `AssetKind` (schema decision) before the editor can offer it.
- Hotspot marker shape/icon/always-on-label variants (`marker.style.shape`
  already reserves room for `numbered`/`icon`/`label`, only `dot` ships).
- A real layer registry (rename/delete/reorder as first-class operations) if
  freeform per-hotspot layer names ever prove insufficient.
- Richer per-hotspot analytics beyond count-only clicks (e.g. dwell time,
  funnel/conversion views) if the count-only aggregate proves insufficient —
  would need a product decision on what additional data is worth collecting
  without becoming PII.
- Per-mesh/material variant mapping.
- Richer room collision, quality presets, and custom collision meshes.
- Localization/i18n. The first frontend-only UI pass is specified in
  `docs/09_I18N_SPEC.md`.
- Visitor favorites.
- Content lifecycle dashboards (product/showroom draft aging, stale-content
  reports) — distinct from the count-only hotspot click analytics shipped
  2026-07-11.
- Collaborative editing and version history beyond one live version plus one
  working copy.
