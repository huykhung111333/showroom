import assert from "node:assert/strict";
import test from "node:test";
import {
  getShowroomQualityProfile,
  resolveShowroomQualityTier,
} from "../src/quality/useShowroomQuality.js";
import { resolveShowroomPostProcessing } from "../src/showroom-v2/showroomPostProcessingPolicy.js";

const cinematicEffects = {
  enabled: true,
  ambientOcclusion: { enabled: true, intensity: 0.8 },
  bloom: { enabled: true, strength: 0.2, radius: 0.3, threshold: 1.1 },
};

test("showroom quality policy deterministically caps effects by tier", () => {
  const high = getShowroomQualityProfile("high");
  const balanced = getShowroomQualityProfile("balanced");
  const constrained = getShowroomQualityProfile("constrained");

  assert.deepEqual(
    resolveShowroomPostProcessing(cinematicEffects, high),
    {
      enabled: true,
      composerSamples: 4,
      ambientOcclusion: { enabled: true, intensity: 0.8, samples: 16 },
      bloom: { enabled: true, strength: 0.2, radius: 0.3, threshold: 1.1 },
    },
  );
  assert.equal(resolveShowroomPostProcessing(cinematicEffects, balanced).ambientOcclusion.enabled, false);
  assert.equal(resolveShowroomPostProcessing(cinematicEffects, balanced).bloom.enabled, true);
  assert.equal(resolveShowroomPostProcessing(cinematicEffects, constrained).enabled, false);
  assert.equal(high.composerSamples, 4);
  assert.equal(balanced.composerSamples, 2);
  assert.equal(constrained.composerSamples, 0);
  assert.equal(constrained.shadowEnabled, false);
  assert.equal(high.antialias, true);
  assert.equal(balanced.antialias, true);
  assert.equal(constrained.antialias, false);
});

test("showroom quality profile exposes its resolved tier and uses balanced as the safe fallback", () => {
  assert.equal(getShowroomQualityProfile("high").tier, "high");
  assert.equal(getShowroomQualityProfile("balanced").tier, "balanced");
  assert.equal(getShowroomQualityProfile("constrained").tier, "constrained");
  assert.equal(getShowroomQualityProfile("unknown").tier, "balanced");
});

test("editor or E2E quality override can force a tier without changing the detected default", () => {
  assert.equal(resolveShowroomQualityTier({ detectedTier: "high", previewTier: "auto" }), "high");
  assert.equal(resolveShowroomQualityTier({ detectedTier: "high", previewTier: "constrained" }), "constrained");
  assert.equal(resolveShowroomQualityTier({ detectedTier: "high", e2eTier: "constrained", previewTier: "high" }), "constrained");
  assert.equal(resolveShowroomQualityTier({ detectedTier: "balanced", previewTier: "invalid" }), "balanced");
});
