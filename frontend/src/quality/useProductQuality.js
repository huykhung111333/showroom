import { useCallback, useEffect, useMemo, useState } from "react";
import { recordProduct3dEvent } from "../monitoring";
import {
  detectProductCapability,
  getProductQualityProfile,
  nextTierAfterFrameWindow,
  selectProductQualityTier,
} from "./productQuality";

export function useProductQuality(complexity) {
  const capability = useMemo(() => detectProductCapability(), []);
  const selectedTier = useMemo(() => selectProductQualityTier({ complexity, capability }), [capability, complexity]);
  const capabilityBucket = capability.coarsePointer ? "coarse" : capability.maxTextureSize >= 16384 ? "desktop-strong" : "baseline";
  const [runtime, setRuntime] = useState(() => ({ tier: selectedTier, consecutiveSlowWindows: 0 }));
  const tier = qualityRank(selectedTier) < qualityRank(runtime.tier) ? selectedTier : runtime.tier;
  const onFrameWindow = useCallback((p95Ms) => {
    setRuntime((current) => {
      const effectiveTier = qualityRank(selectedTier) < qualityRank(current.tier) ? selectedTier : current.tier;
      return nextTierAfterFrameWindow({ ...current, tier: effectiveTier, p95Ms });
    });
  }, [selectedTier]);
  useEffect(() => {
    recordProduct3dEvent("product3d.quality_tier", { capability_bucket: capabilityBucket, result: "selected", tier });
  }, [capabilityBucket, tier]);
  return { capabilityBucket, onFrameWindow, profile: getProductQualityProfile(tier), tier };
}

function qualityRank(tier) {
  return { constrained: 0, balanced: 1, high: 2 }[tier] ?? 1;
}
