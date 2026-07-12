# Guided Tour to Hotspot Navigation - Todo

Status: proposed; implementation must not begin until the plan and Phase 0
classification rules are reviewed.

## Phase 0 - Baseline and inventory

- [x] T0.1 Add representative legacy/new fixtures for migration classes A-E.
- [x] T0.2 Record current viewer/editor behavior and known contract gaps.
- [x] T0.3 Build and test a read-only migration audit.
- [x] T0.4 Extend the audit to flag hotspots whose `action.tourStepId` or
      `visibilityRule.tourStepId` reference a tour step, since neither is
      currently validated and both can silently break on migration.
- [ ] T0.5 Run audit locally/staging and review B/C/D counts and flagged
      hotspot tour-step references. Local audit complete (16 snapshots: A=0,
      B=0, C=2, D=0, E=14; no hotspot tour-step references); staging remains.
- [x] Checkpoint 0: local migration scope and backup procedure approved by the
      user on 2026-07-12; staging audit remains a deployment prerequisite.

## Phase 1 - Navigation foundation

- [x] T1.1 Add pure hotspot eligibility/order/index/navigation helpers.
- [x] T1.2 Add read-only class-A legacy tour adapter.
- [x] T1.3 Map legacy `duration` to `durationMs` explicitly.
- [x] T1.4 Define fallback/diagnostic behavior for `pan_across`.
- [x] Checkpoint 1: canonical runtime contract implemented and covered by nine
      focused unit tests; no viewer/editor behavior switched.

## Phase 2 - Viewer dual-read

- [x] T2.1 Add annotation navigator behind an explicit switch.
- [x] T2.2 Add `hotspotNavigation` to the three known config whitelist sites
      (frontend `responseValidation.js` `validateProductConfigResponse`;
      backend `serializePublishedProductConfig` and
      `serializeDraftProductConfig` in `productRoutes.js`) with a round-trip
      regression test, before dual-read depends on reading it — same
      silent-drop pattern that previously shipped `layerId`/`visibilityRule`
      inert.
- [x] T2.3 Synchronize marker, camera, content panel, and navigator state.
- [x] T2.4 Add keyboard, Escape, reduced-motion, and responsive behavior.
- [x] T2.5 Implement deterministic new/adapter/legacy resolution.
- [x] T2.6 Add a verified runtime kill switch.
- [x] T2.7 Add unit and browser tests for new and legacy fixtures. Runtime QA
      used an opt-in local published snapshot, then removed the temporary field
      and verified the database was restored.
- [x] Checkpoint 2: non-destructive opt-in viewer passes unit, backend,
      lint/i18n/build, and real-browser verification; editor still does not
      author the new field.

## Phase 3 - Editor single-write

- [x] T3.1 Add hotspot navigation enable/show-number controls.
- [x] T3.2 Reuse hotspot `displayOrder` for navigator order.
- [x] T3.3 Add full navigator preview in Product Visual Editor.
- [x] T3.4 Make legacy Tour authoring read-only with migration notice.
- [x] T3.5 Verify autosave preserves untouched legacy fields.
- [x] T3.6 Add a regression test proving authored `hotspotNavigation` survives
      draft autosave and publish (see T2.2 whitelist sites).
- [x] Checkpoint 3: new UI authoring writes only `hotspotNavigation` and hotspot
      order; legacy Tour UI is read-only and legacy data remains preserved.

## Phase 4 - Migration tooling

- [x] T4.1 Implement idempotent class-A conversion preview.
- [x] T4.2 Implement explicit apply into a new draft/version.
- [x] T4.3 Add failure rollback and reconciliation tests.
- [x] T4.4 Add manual resolution workflow for classes B-D.
- [x] T4.5 Require per-product confirmation before any discard.
- [x] T4.6 Surface hotspots flagged by T0.4 (`action.tourStepId` /
      `visibilityRule.tourStepId`) in the same resolution flow so operators
      fix the hotspot, not only the tour step.
- [x] Checkpoint 4: previewed the real local Class-C product without writes;
      conversion/resolution fixtures and transaction rollback are covered by
      unit and database integration tests. No real product was discarded or
      applied without product-specific approval.

## Phase 5 - Canary and default switch

- [ ] T5.1 Instrument new/adapter/legacy runtime-path counts.
- [ ] T5.2 Instrument migration success/failure without authored content.
- [ ] T5.3 Canary a reviewed product set.
- [ ] T5.4 Verify desktop, mobile, keyboard, slow-load, and published reload.
- [ ] T5.5 Make hotspot navigation default for newly-created products.
- [ ] Checkpoint 5: approve production default; retain kill switch.

## Phase 6 - Legacy removal

- [ ] Confirm zero legacy usage for the approved observation window.
- [ ] Confirm all B-D products resolved or formally exempted.
- [ ] T6.1 Remove legacy Product Viewer tour path.
- [ ] T6.2 Remove legacy Product Visual Editor Tour mode.
- [ ] T6.3 Remove obsolete hotspot tour-step actions/visibility references.
- [ ] T6.4 Stop backend `TourStep` projection writes and legacy API use.
- [ ] T6.5 Verify zero database reads/writes to `TourStep`.
- [ ] T6.6 Rehearse reversible Prisma migration in staging.
- [ ] T6.7 Remove `TourStep` table only after separate approval.
- [ ] T6.8 Update architecture, decisions, current state, and known issues.
- [ ] Final checkpoint: full release verification and rollback retention confirmed.

## Product decisions

- [x] Previous/Next does not count as hotspot engagement; only direct marker
      clicks increment the aggregate.
- [x] Camera-only legacy steps stay legacy until an operator places a real
      hotspot; they are never converted into hidden annotations automatically.
- [x] Zero-legacy observation window is 30 days.
- [x] Kiosk auto-play is removed from the standard flow; any demonstrated
      production dependency may receive a time-limited exemption, not a
      permanent parallel authoring system.
