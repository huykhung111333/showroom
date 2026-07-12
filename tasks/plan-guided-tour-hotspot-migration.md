# Implementation Plan: Simplify Guided Tour into Hotspot Navigation

## Overview

Replace the standalone product Guided Tour authoring/runtime path with a
Sketchfab-style ordered hotspot navigator: select a numbered hotspot, focus its
camera, show its content, and move Previous/Next through `displayOrder`.
Migration uses a strangler approach: ship the replacement first, dual-read old
published products, migrate only unambiguous data automatically, and remove the
legacy `tour`/`TourStep` path only after production usage is zero and rollback
is no longer needed.

This plan does not cover Showroom V2 guided waypoints; those are a separate
navigation system and must remain unchanged.

## Goals

- One authoring source for product annotations: `hotspots[]`.
- Previous/Next navigation without requiring separately-authored tour steps.
- Preserve all already-published products throughout rollout.
- Never silently discard a tour step that cannot be mapped to a hotspot.
- Keep rollback possible until legacy usage is measured at zero.

## Non-goals

- Automatic kiosk playback, dwell timers, loop, or ping-pong behavior.
- Migrating Showroom V2 waypoints.
- Removing relational tables in the first release.
- Automatically inventing hotspot positions for camera-only legacy steps.

## Architecture Decisions

1. **Hotspots are canonical; navigation is derived.** The navigator orders
   eligible hotspots by `displayOrder`, with stable array order as fallback.
2. **No destructive Prisma migration initially.** Existing `TourStep` rows and
   published snapshots stay readable during the compatibility window.
3. **Dual-read, single-write.** New editor writes hotspot navigation only;
   viewer reads new hotspot navigation first and adapts legacy tours when safe.
4. **Ambiguous legacy steps are not auto-converted.** A step without a valid
   `hotspotId`, or multiple steps targeting one hotspot with materially
   different cameras/content, is reported for manual resolution.
5. **Published snapshots are immutable migration inputs.** Migration creates a
   new draft/version; it never mutates an already-published snapshot in place.
6. **Advisory deprecation first.** Removal becomes compulsory only after the
   replacement is production-proven and telemetry reports zero legacy use.

## Target Contract

No mandatory new per-hotspot fields are required. Navigation uses existing
schema-v2 fields:

```jsonc
{
  "hotspots": [
    {
      "localId": "hs-...",
      "displayOrder": 0,
      "title": "Material",
      "marker": { "style": { "shape": "numbered" } },
      "focus": {
        "enabled": true,
        "cameraPosition": [0, 1, 3],
        "target": [0, 0, 0],
        "transitionPreset": "smooth_orbit",
        "easingId": "smooth",
        "durationMs": 1200
      },
      "action": { "type": "show_panel" }
    }
  ],
  "hotspotNavigation": {
    "enabled": true,
    "showNumbers": true
  }
}
```

`hotspotNavigation` is optional. During rollout, absence preserves the current
published behavior unless a compatibility rule explicitly enables navigation.

## Legacy Classification

Every product with `tour.steps.length > 0` must be classified before migration:

| Class | Condition | Automatic action |
| --- | --- | --- |
| A | Every step references one unique existing hotspot | Convert order and copy compatible camera/content fields |
| B | Multiple steps reference the same hotspot | Block automatic migration; require operator choice |
| C | One or more steps have no hotspot | Preserve legacy tour; require manual hotspot creation or explicit discard |
| D | Broken hotspot reference or invalid camera | Preserve legacy tour; report validation error |
| E | No tour steps | No data migration; enable navigator only when desired |

## Dependency Graph

```text
Inventory + classification
  -> canonical navigator helpers + adapter
    -> viewer dual-read slice
      -> editor single-write slice
        -> migration preview/apply tooling
          -> canary + observability
            -> default switch
              -> legacy removal
```

## Phase 0: Baseline and Inventory

### Task 0.1: Freeze behavioral baselines

**Description:** Record current legacy tour and hotspot behavior before changing
contracts, including the known `duration`/`durationMs` and `pan_across` gaps.

**Acceptance criteria:**
- Existing representative configs cover classes A-E.
- Current viewer/editor behavior is captured in tests or explicit fixtures.
- No production data or source behavior changes.

**Verification:** Run targeted frontend/backend tour and hotspot tests.

**Dependencies:** None.

**Likely files:** frontend/backend test fixtures and migration task artifacts.

**Estimated scope:** M.

### Task 0.2: Build a read-only migration audit

**Description:** Add a dry-run report that counts products in classes A-E and
lists product IDs plus reasons, without printing authored private content.

**Acceptance criteria:**
- Command performs no writes and is safe to rerun.
- Report includes counts, product IDs, classification, and blockers.
- Production execution requires explicit environment selection.
- Report separately flags any hotspot whose `action.tourStepId` (action type
  `play_tour_step`) or `visibilityRule.tourStepId` (mode `tour_step`)
  references a tour step, since these can silently degrade to inert/always-
  visible behavior if that step is converted or discarded and nothing
  currently validates the reference (`responseValidation.js`'s
  `normalizeHotspotVisibilityRule` never throws on a dangling id).

**Verification:** Unit tests with A-E fixtures; dry-run against local seed data.

**Dependencies:** Task 0.1.

**Likely files:** backend migration script, backend tests, operations docs.

**Estimated scope:** M.

### Checkpoint 0: Migration scope known

- Audit output reviewed before implementation continues.
- Counts of B/C/D products are known.
- A backup/restore procedure for affected database and snapshots is documented.

## Phase 1: Canonical Navigation Foundation

### Task 1.1: Define pure hotspot-navigation helpers

**Description:** Implement pure functions for eligibility, stable ordering,
active-index resolution, and Previous/Next bounds.

**Acceptance criteria:**
- Ordering uses `displayOrder` then stable source order.
- Hidden/ineligible hotspots follow one documented rule.
- Empty, one-item, deleted-active-item, and duplicate-order cases are tested.

**Verification:** Targeted frontend unit tests.

**Dependencies:** Checkpoint 0.

**Likely files:** new canvas/viewer helper and test.

**Estimated scope:** S.

### Task 1.2: Add a read-only legacy tour adapter

**Description:** Translate class-A legacy tour steps into the navigator's
runtime entries without modifying stored snapshots.

**Acceptance criteria:**
- Adapter is deterministic and side-effect free.
- Legacy `duration` maps explicitly to focus `durationMs`.
- Unsupported presets use a documented fallback and emit a diagnostic signal.

**Verification:** Unit tests for class A and rejection tests for B-D.

**Dependencies:** Task 1.1.

**Likely files:** viewer adapter/helper and tests.

**Estimated scope:** S.

### Checkpoint 1: Replacement contract stable

- New helpers and legacy adapter pass unit tests.
- No viewer or editor behavior has switched yet.
- Contract reviewed before UI integration.

## Phase 2: Viewer Dual-read Slice

### Task 2.1: Add hotspot annotation navigator behind a product-level switch

**Description:** Render numbered state, title, Previous/Next, keyboard arrows,
and overview/close behavior using canonical hotspot entries.

**Acceptance criteria:**
- Direct marker click and Previous/Next keep marker, camera, and panel in sync.
- Bounds, Escape, keyboard focus, reduced motion, and mobile layout work.
- Existing hotspot click analytics remain correct and are not double-counted.

**Verification:** Unit/component tests plus Product Viewer Playwright flow.

**Dependencies:** Checkpoint 1.

**Likely files:** ProductViewerExperience, ViewerHotspots/HotspotPin, CSS, i18n,
tests.

**Estimated scope:** M, split UI and behavior if it exceeds five files.

### Task 2.2: Introduce deterministic dual-read selection

**Description:** Select new hotspot navigation when explicitly enabled; else
use the legacy adapter for compatible published tours; otherwise retain the old
viewer path.

**Acceptance criteria:**
- Resolution precedence is documented and tested.
- Class B-D products continue using legacy behavior.
- A runtime kill switch can restore legacy selection without data changes.
- `hotspotNavigation` is added to all three known top-level config whitelist
  sites (frontend `responseValidation.js`'s `validateProductConfigResponse`,
  backend `serializePublishedProductConfig`, and
  `serializeDraftProductConfig`) with a round-trip regression test, before
  dual-read relies on reading it. This is the same silent-drop pattern that
  previously shipped `layerId`/`visibilityRule` inert for real visitors (see
  `docs/05_DECISIONS.md` § 2026-07-11 and `docs/03_CURRENT_STATE.md` §
  Current Risks).

**Verification:** Viewer config tests and E2E fixtures for new, A, and B-D paths.

**Dependencies:** Task 2.1.

**Likely files:** viewer runtime config, experience component, tests.

**Estimated scope:** M.

### Checkpoint 2: Non-destructive viewer release

- New navigator works on opt-in products.
- All legacy fixtures still render.
- Kill switch rollback is verified.
- No editor writes the new contract yet.

## Phase 3: Editor Single-write Slice

### Task 3.1: Add hotspot navigation authoring and preview

**Description:** Let operators enable navigation, order hotspots, select
numbered markers, and preview Previous/Next from the hotspot workflow.

**Acceptance criteria:**
- Operator can complete the flow without opening the legacy Tour tab.
- Reordering updates one canonical order only.
- Preview uses the same runtime helpers as the public viewer.
- Authored `hotspotNavigation` survives draft autosave and publish without
  being dropped by the config whitelist sites named in Task 2.2; add a
  regression test asserting the field round-trips end to end.

**Verification:** Store tests and Product Editor Playwright test.

**Dependencies:** Checkpoint 2.

**Likely files:** HotspotPanel/Form, editor store, preview components, i18n,
tests.

**Estimated scope:** M, split store and UI into separate commits/tasks.

### Task 3.2: Make legacy Tour authoring read-only for affected products

**Description:** Stop creating new legacy tours while preserving inspection and
export for products that still contain them.

**Acceptance criteria:**
- New products cannot create legacy tour steps.
- Existing products show a deprecation notice and migration status.
- No legacy data is deleted or rewritten merely by opening/saving the editor.

**Verification:** Editor tests for new, class A, and blocked B-D products.

**Dependencies:** Task 3.1.

**Likely files:** editor mode/tour panel, store initialization, i18n, tests.

**Estimated scope:** M.

### Checkpoint 3: Single-write established

- New authoring writes only hotspot navigation.
- Old published products remain editable without silent loss.
- Draft autosave round-trip preserves untouched legacy fields.

## Phase 4: Migration Tooling

### Task 4.1: Implement previewable class-A conversion

**Description:** Produce a before/after migration preview that maps step order,
camera, transition, title/description, and hotspot relationships.

**Acceptance criteria:**
- Conversion is idempotent.
- No published snapshot is mutated in place.
- Conflicts are explicit; no last-write-wins behavior.

**Verification:** Golden fixture tests and repeated-run idempotency test.

**Dependencies:** Checkpoint 3.

**Likely files:** backend migration library/script and tests.

**Estimated scope:** M.

### Task 4.2: Apply migration through draft/version workflow

**Description:** Apply an approved preview into a new draft, validate it, and
require normal publish review instead of directly modifying production state.

**Acceptance criteria:**
- Apply requires explicit product IDs and confirmation flag.
- Original published config and legacy relational rows remain recoverable.
- Validation failure leaves the product unchanged.

**Verification:** Backend integration tests including forced failure/rollback.

**Dependencies:** Task 4.1.

**Likely files:** migration script/service, draft service, tests, ops docs.

**Estimated scope:** M.

### Task 4.3: Provide manual resolution for classes B-D

**Description:** Give operators explicit choices: create a hotspot from a step,
merge into an existing hotspot, keep legacy temporarily, or explicitly discard.

**Acceptance criteria:**
- Discard requires per-product confirmation describing lost data.
- Broken references cannot publish unnoticed.
- Every resolved product is reclassified as A/E before apply.
- Any hotspot flagged by Task 0.2 as referencing a tour step via
  `action.tourStepId` or `visibilityRule.tourStepId` is surfaced in the same
  resolution flow so operators fix the hotspot's action/visibility, not only
  the tour step itself.

**Verification:** Validation tests and manual editor verification.

**Dependencies:** Task 4.2.

**Likely files:** editor migration UI/service, validation, tests.

**Estimated scope:** M.

### Checkpoint 4: Data migration proven

- Dry-run and apply reports reconcile exactly.
- Sample A products migrated and rollback-tested.
- B-D products remain untouched until manually resolved.

## Phase 5: Canary and Default Switch

### Task 5.1: Add migration observability

**Description:** Record runtime path (`new`, `legacy-adapter`, `legacy`) and
migration outcome counts without storing authored content.

**Acceptance criteria:**
- Metrics distinguish fallback reasons and migration failures.
- No sensitive content or asset URLs are logged.
- Alerts/dashboard query for unexpected legacy growth exists.

**Verification:** Logging/metrics tests and staging inspection.

**Dependencies:** Checkpoint 4.

**Likely files:** monitoring/logger integration, viewer/API signal, docs, tests.

**Estimated scope:** M.

### Task 5.2: Canary migrated products

**Description:** Enable the new viewer for a small reviewed product set, then
expand in stages only when error and engagement signals remain healthy.

**Acceptance criteria:**
- Canary product IDs and rollback owner are recorded.
- Visual/browser QA covers desktop, mobile, keyboard, and slow model loading.
- Rollback does not require data reversal.

**Verification:** Staging and production smoke checklist.

**Dependencies:** Task 5.1.

**Likely files:** deployment/operations documentation only unless a flag needs
configuration.

**Estimated scope:** S.

### Task 5.3: Make hotspot navigation the default for new products

**Description:** After canary success, default new products to the replacement
while retaining dual-read for existing published products.

**Acceptance criteria:**
- New products never produce legacy tour writes.
- Existing products retain their selected runtime path.
- Kill switch remains available for at least one release window.

**Verification:** Creation, publish, and viewer E2E tests.

**Dependencies:** Task 5.2.

**Estimated scope:** S.

### Checkpoint 5: Production replacement proven

- Replacement is default for new products.
- Legacy path usage is measured, not estimated.
- No unresolved severity-1/2 migration regressions.

## Phase 6: Legacy Removal

### Entry criteria

- Zero active `legacy` runtime usage for an agreed observation window.
- All B-D products resolved or explicitly exempted.
- Export/backup and restore drill completed.
- Product owner approves loss of kiosk-style automatic tour semantics.

### Task 6.1: Remove legacy viewer and editor paths

**Description:** Delete old Tour mode, state, panels, timers/config branches,
legacy-only tests, and translations after entry criteria are met.

**Acceptance criteria:**
- Repository search shows no active legacy UI/runtime references.
- Hotspot actions/visibility no longer reference removed tour-step IDs.
- Replacement regression suite is green.

**Verification:** Targeted tests, full frontend gates, repository reference scan.

**Dependencies:** Checkpoint 5 and all entry criteria.

**Estimated scope:** Split into editor and viewer M-sized tasks.

### Task 6.2: Remove backend API/projection dependencies

**Description:** Stop syncing `TourStep`, remove obsolete validators/routes, and
only then schedule a separate reversible database migration for the table.

**Acceptance criteria:**
- Zero application reads/writes verified before schema removal.
- Database migration has backup, rollback SQL, and staging rehearsal.
- Published legacy snapshots remain interpretable or are fully migrated.

**Verification:** Backend integration tests, staging migration rehearsal, full
release verification.

**Dependencies:** Task 6.1.

**Estimated scope:** Split service/API cleanup and Prisma migration.

### Task 6.3: Update canonical documentation

**Description:** Record the final architecture, migration outcome, removed
contracts, and operational recovery notes.

**Acceptance criteria:**
- Architecture/current-state/decisions/known-issues agree with code.
- Deprecation notice is removed only after old code is gone.
- Migration report includes counts and unresolved exemptions.

**Verification:** Documentation review and link/reference scan.

**Dependencies:** Task 6.2.

**Estimated scope:** S.

### Final Checkpoint

- `npm run release:verify` passes.
- Viewer browser verification passes for direct marker click, Previous/Next,
  keyboard, close/overview, occlusion, responsive layout, and published reload.
- No legacy application consumer remains.
- Database rollback procedure remains retained for the agreed retention period.

## Rollback Strategy

| Stage | Rollback |
| --- | --- |
| Viewer opt-in | Disable product/runtime switch; legacy data is untouched |
| Editor single-write | Re-enable legacy read-only UI; do not synthesize old steps |
| Draft migration | Discard migrated draft and restore prior draft/version |
| Published migration | Republish preserved prior snapshot/version |
| Post-code removal | Revert release while table/snapshots are still retained |
| Post-table removal | Restore database backup or run tested rollback migration |

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Camera-only steps lose meaning | High | Class C blocker; require manual hotspot creation or explicit discard |
| Multiple steps map to one hotspot | High | Class B blocker; never auto-merge |
| Published config and relational projection diverge | High | Snapshot remains source of truth; reconciliation report before apply |
| New viewer breaks legacy products | High | Dual-read plus kill switch and fixture matrix |
| Operator assumes auto-play still exists | Medium | Explicit deprecation copy; remove misleading controls before default switch |
| Analytics double-count navigation | Medium | Define direct click vs Previous/Next events and test once-only recording |
| ID mapping changes after publish | High | Test localId/database ID round-trip and avoid in-place snapshot mutation |
| Existing unrelated dirty worktree | Medium | Isolate changes; do not overwrite current user modifications |
| New top-level config field silently dropped | High | `hotspotNavigation` must be added to all three known whitelist sites (frontend `responseValidation.js`, backend published/draft serializers in `productRoutes.js`) with a round-trip test; this exact pattern previously shipped `layerId`/`visibilityRule` inert |
| Hotspot action/visibility still points at a migrated-away tour step | Medium | Audit and manual-resolution tooling flag `action.tourStepId`/`visibilityRule.tourStepId` explicitly; no reference is silently left dangling |

## Required Product Decisions Before Phase 3

1. Should Previous/Next navigation count as hotspot engagement, or only direct
   marker clicks?
2. When a legacy step has no hotspot, should the recommended manual action be
   “create hidden/non-surface annotation” or “place a real hotspot”?
3. What observation window qualifies as zero legacy usage before removal?
4. Is kiosk auto-play definitively out of scope, or should legacy kiosk products
   be permanently exempted?
