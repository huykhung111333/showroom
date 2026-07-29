import { useMemo } from "react";
import { detectProductCapability, getProductQualityProfile, selectProductQualityTier } from "./productQuality";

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
export function useShowroomQuality() {
  const capability = useMemo(() => detectProductCapability(), []);
  const tier = useMemo(() => selectProductQualityTier({ capability }), [capability]);
  return useMemo(() => getProductQualityProfile(tier), [tier]);
}
