import assert from "node:assert/strict";
import test from "node:test";
import {
  detectProductCapability,
  getProductQualityProfile,
  nextTierAfterFrameWindow,
  selectProductQualityTier,
} from "../src/quality/productQuality.js";

test("software WebGL fallback is detected as constrained capability", () => {
  const gl = {
    MAX_TEXTURE_SIZE: 16384,
    RENDERER: 7937,
    getParameter(parameter) {
      return parameter === this.MAX_TEXTURE_SIZE ? 16384 : "ANGLE (SwiftShader Device)";
    },
    getExtension() { return null; },
  };
  const capability = detectProductCapability({
    navigator: { deviceMemory: 16 },
    document: { createElement: () => ({ getContext: () => gl }) },
    matchMedia: () => ({ matches: false }),
  });
  assert.equal(capability.softwareRenderer, true);
  assert.equal(selectProductQualityTier({ capability }), "constrained");
});

test("quality tier is deterministic from model complexity and capability", () => {
  const strong = { deviceMemory: 16, maxTextureSize: 16384, coarsePointer: false };
  assert.equal(selectProductQualityTier({ complexity: { triangles: 100_000 }, capability: strong }), "high");
  assert.equal(selectProductQualityTier({ complexity: { triangles: 600_000 }, capability: strong }), "constrained");
  assert.equal(selectProductQualityTier({ capability: { coarsePointer: true } }), "constrained");
  assert.equal(selectProductQualityTier({ capability: { ...strong, softwareRenderer: true } }), "constrained");
  assert.equal(selectProductQualityTier({ capability: { deviceMemory: 8, maxTextureSize: 8192 } }), "balanced");
});

test("runtime only lowers after three consecutive slow windows", () => {
  let state = { tier: "high", consecutiveSlowWindows: 0 };
  state = nextTierAfterFrameWindow({ ...state, p95Ms: 40 });
  state = nextTierAfterFrameWindow({ ...state, p95Ms: 40 });
  assert.equal(state.tier, "high");
  state = nextTierAfterFrameWindow({ ...state, p95Ms: 40 });
  assert.equal(state.tier, "balanced");
  assert.equal(nextTierAfterFrameWindow({ ...state, p95Ms: 10 }).tier, "balanced");
  assert.equal(getProductQualityProfile("constrained").hotspotFrameInterval, 4);
});
