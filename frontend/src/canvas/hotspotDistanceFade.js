// Pure opacity math for the "distance" visibilityRule mode (T4.2). Markers
// stay fully opaque out to 70% of maxDistance, then fade linearly to 0 by
// maxDistance itself — avoids a hard pop in/out at the edge. maxDistance <= 0
// means unlimited (always opaque), matching the visibilityRule schema default.

const FADE_INNER_BAND = 0.7;

export function computeHotspotFadeOpacity(distance, maxDistance) {
  if (!(maxDistance > 0)) return 1;
  const clampedDistance = Math.max(0, distance);
  const fadeStart = maxDistance * FADE_INNER_BAND;
  if (clampedDistance <= fadeStart) return 1;
  if (clampedDistance >= maxDistance) return 0;
  return 1 - (clampedDistance - fadeStart) / (maxDistance - fadeStart);
}
