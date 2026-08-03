# Showroom Viewer Interaction Todo

Last updated: 2026-08-03. Local code complete; production and the 33 ms
performance budget remain pending.

## Baseline

- [x] Add deterministic linked-product, legacy-decoration, decoration and waypoint fixtures.
- [x] Preserve the drag-release regression as headed product and waypoint browser tests.
- [ ] Capture a trustworthy pre-change render-path, MSAA, screenshot and active-frame baseline.

## Interaction contract

- [x] Add and test one viewer-product eligibility predicate.
- [x] Make unlinked/hidden/room-shell/decoration placements inert in every viewer path.
- [x] Add the per-pointer maximum-displacement gesture classifier.
- [x] Route product, viewer-shell and waypoint activation through the classifier.
- [x] Verify mouse, pen/touch, cancel, lost capture, target mismatch and duplicate-event cases.

## Hover and focus feedback

- [x] Add reversible material hover/pressed state on actual product meshes.
- [x] Prevent state bleed across cloned and instanced placements.
- [x] Remove the model-anchored duplicate title.
- [x] Keep one compact accessible hint plus cursor/crosshair feedback.
- [x] Verify decoration never highlights or displays a product affordance.

## Anti-aliasing

- [x] Skip the composer when no allowed AO/bloom effect is active.
- [x] Explicitly request renderer antialiasing in editor and viewer.
- [x] Add separate capability-capped composer MSAA quality values.
- [x] Verify resize/DPR/disposal lifecycle and capture browser screenshots.
- [x] Keep SMAA out until controlled evidence shows MSAA fails the visual gate.

## Production and completion

- [ ] Repair the eight unlinked Demo placements to Decoration in the draft.
- [ ] Meet the 33 ms p95 performance budget (focused unit/E2E, lint, build and bundle already pass).
- [x] Pass `npm run release:verify` locally.
- [ ] Deploy exact frontend revision and verify preview at all viewports/waypoints.
- [ ] Publish through authenticated Admin and smoke the no-token public URL.
- [ ] Confirm no console errors, failed assets, material leaks or >10% performance regression.
- [ ] Retain and verify content/code rollback references.
