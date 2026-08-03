# Showroom Viewer Interaction Todo

Last updated: 2026-08-03.

## Baseline

- [ ] Add deterministic linked-product, legacy-decoration, decoration and waypoint fixtures.
- [ ] Reproduce drag-release activation in a headed browser test.
- [ ] Capture render-path, MSAA, screenshot and active-frame baseline.

## Interaction contract

- [ ] Add and test one viewer-product eligibility predicate.
- [ ] Make unlinked/hidden/room-shell/decoration placements inert in every viewer path.
- [ ] Add the per-pointer maximum-displacement gesture classifier.
- [ ] Route product, viewer-shell and waypoint activation through the classifier.
- [ ] Verify mouse, pen/touch, cancel, target mismatch and duplicate-event cases.

## Hover and focus feedback

- [ ] Add reversible material hover/pressed state on actual product meshes.
- [ ] Prevent state bleed across cloned and instanced placements.
- [ ] Remove the model-anchored duplicate title.
- [ ] Keep one compact accessible hint plus cursor/crosshair feedback.
- [ ] Verify decoration never highlights or displays a product affordance.

## Anti-aliasing

- [ ] Skip the composer when no allowed AO/bloom effect is active.
- [ ] Explicitly request renderer antialiasing in editor and viewer.
- [ ] Add separate capability-capped composer MSAA quality values.
- [ ] Verify resize/DPR/disposal lifecycle and compare same-camera screenshots.
- [ ] Add SMAA only if measured MSAA output still fails the edge-quality gate.

## Production and completion

- [ ] Repair the eight unlinked Demo placements to Decoration in the draft.
- [ ] Pass focused unit/E2E, lint, build, bundle and performance checks.
- [ ] Pass `npm run release:verify`.
- [ ] Deploy exact frontend revision and verify preview at all viewports/waypoints.
- [ ] Publish through authenticated Admin and smoke the no-token public URL.
- [ ] Confirm no console errors, failed assets, material leaks or >10% performance regression.
- [ ] Retain and verify content/code rollback references.
