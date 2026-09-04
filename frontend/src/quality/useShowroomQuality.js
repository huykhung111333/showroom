import { useMemo } from "react";
import {
  detectProductCapability,
  getProductQualityProfile,
  selectProductQualityTier,
} from "./productQuality.js";

export const SHOWROOM_EFFECT_QUALITY = Object.freeze({
  high: Object.freeze({
    antialias: true,
    postProcessingEnabled: true,
    ambientOcclusionEnabled: true,
    bloomEnabled: true,
    postProcessingSamples: 16,
    composerSamples: 4,
  }),
  balanced: Object.freeze({
    antialias: true,
    postProcessingEnabled: true,
    ambientOcclusionEnabled: false,
    bloomEnabled: true,
    postProcessingSamples: 8,
    composerSamples: 2,
  }),
  constrained: Object.freeze({
    // Multisample antialiasing is disproportionately expensive on software
    // renderers and low-end GPUs. The constrained tier already trades visual
    // polish for responsiveness by disabling shadows and composer passes.
    antialias: false,
    postProcessingEnabled: false,
    ambientOcclusionEnabled: false,
    bloomEnabled: false,
    postProcessingSamples: 4,
    composerSamples: 0,
  }),
});

export function getShowroomQualityProfile(tier) {
  const resolvedTier = Object.hasOwn(SHOWROOM_EFFECT_QUALITY, tier) ? tier : "balanced";
  return {
    ...getProductQualityProfile(resolvedTier),
    ...SHOWROOM_EFFECT_QUALITY[resolvedTier],
    tier: resolvedTier,
  };
}

export function resolveShowroomQualityTier({ detectedTier, e2eTier, previewTier } = {}) {
  // The isolated browser suite deliberately runs on a software WebGL backend.
  // When its renderer identity is masked by the browser, capability detection
  // cannot distinguish that backend from a fast GPU, so keep its quality cap
  // explicit and confined to the E2E environment variable.
  if (Object.hasOwn(SHOWROOM_EFFECT_QUALITY, e2eTier)) return e2eTier;
  if (Object.hasOwn(SHOWROOM_EFFECT_QUALITY, previewTier)) return previewTier;
  return Object.hasOwn(SHOWROOM_EFFECT_QUALITY, detectedTier) ? detectedTier : "balanced";
}

// Showroom-v2 (both the public viewer and the admin editor) had zero
// device-capability-based scaling — every visitor/admin got dpr=uncapped (or
// a fixed dpr=1 in the editor) and a hardcoded 2048x2048 shadow map
// regardless of GPU tier, unlike the single-product viewer/editor which
// already solved this via productQuality.js. Reuses those same pure
// capability/tier functions (they were never actually product-specific) so
// this doesn't duplicate the tiering logic — only the profile's dpr and
// shadowMapSize are used here; showroom has no pre-computed model-complexity
// metric to pass in, so tiering is device-capability-only (no
// triangle/texture-count downgrade), which still covers the gap that was
// actually flagged: nothing scaled with device at all.
export function useShowroomQuality({ previewTier = "auto" } = {}) {
  const capability = useMemo(() => detectProductCapability(), []);
  const detectedTier = useMemo(() => selectProductQualityTier({ capability }), [capability]);
  const tier = resolveShowroomQualityTier({
    detectedTier,
    e2eTier: import.meta.env?.VITE_E2E_SHOWROOM_QUALITY_TIER,
    previewTier,
  });
  return useMemo(() => getShowroomQualityProfile(tier), [tier]);
}
