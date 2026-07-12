import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const { isHotspotVisible } = await import("../src/canvas/hotspotVisibility.js");

describe("isHotspotVisible: mode = always (default)", () => {
  it("is visible with no visibilityRule at all", () => {
    assert.equal(isHotspotVisible({}, {}), true);
  });

  it("is visible with the legacy string form 'always'", () => {
    assert.equal(isHotspotVisible({ visibilityRule: "always" }, {}), true);
  });

  it("is visible for an unrecognized mode (non-fatal fallback)", () => {
    assert.equal(isHotspotVisible({ visibilityRule: { mode: "bogus" } }, {}), true);
  });
});

describe("isHotspotVisible: mode = variant", () => {
  const hotspot = (rule) => ({ visibilityRule: { mode: "variant", ...rule } });

  it("is visible when the active color matches variantColorId", () => {
    const context = { activeColorId: "red", activeMaterialId: null };
    assert.equal(isHotspotVisible(hotspot({ variantColorId: "red" }), context), true);
  });

  it("is hidden when the active color does not match", () => {
    const context = { activeColorId: "blue", activeMaterialId: null };
    assert.equal(isHotspotVisible(hotspot({ variantColorId: "red" }), context), false);
  });

  it("is visible when the active material matches variantMaterialId, regardless of color", () => {
    const context = { activeColorId: "blue", activeMaterialId: "matte" };
    assert.equal(isHotspotVisible(hotspot({ variantColorId: "red", variantMaterialId: "matte" }), context), true);
  });

  it("falls back to visible when neither variantColorId nor variantMaterialId is configured", () => {
    assert.equal(isHotspotVisible(hotspot({}), { activeColorId: "red" }), true);
  });
});

describe("isHotspotVisible: mode = tour_step", () => {
  const hotspot = (tourStepId) => ({ visibilityRule: { mode: "tour_step", tourStepId } });

  it("is visible when the active tour step id matches", () => {
    assert.equal(isHotspotVisible(hotspot("step-1"), { activeTourStepId: "step-1" }), true);
  });

  it("is hidden when the active tour step id does not match", () => {
    assert.equal(isHotspotVisible(hotspot("step-1"), { activeTourStepId: "step-2" }), false);
  });

  it("is hidden when no tour is active", () => {
    assert.equal(isHotspotVisible(hotspot("step-1"), { activeTourStepId: null }), false);
  });

  it("falls back to visible when tourStepId is not configured", () => {
    assert.equal(isHotspotVisible({ visibilityRule: { mode: "tour_step" } }, {}), true);
  });
});

describe("isHotspotVisible: mode = distance", () => {
  it("is always visible for now — live camera-distance fade is T4.2's job, not a binary hide", () => {
    assert.equal(isHotspotVisible({ visibilityRule: { mode: "distance", maxDistance: 2 } }, {}), true);
  });
});
