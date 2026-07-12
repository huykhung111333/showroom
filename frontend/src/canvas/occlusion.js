// Shared camera->point occlusion math (product hotspots + showroom waypoints).
// A small epsilon avoids treating a hit essentially at the target's own
// distance as occlusion — without it, self-occlusion false-positives are
// near-guaranteed on curved/multi-surface geometry (the ray re-hits the same
// or an adjacent face the marker is offset from by a fraction of a unit).
const DEFAULT_OCCLUSION_EPSILON = 0.05;

// closestBlockingDistance is the distance to the nearest scene-geometry hit
// along the camera->target ray (excluding the target itself), or null/undefined
// if nothing was hit before reaching the target. Callers that deliberately
// float their marker off an anchor surface (see MARKER_OFFSET in
// hotspotAnchors.js) must pass an epsilon at least that large, or the ray
// re-hitting the anchor surface itself - a fraction of a unit behind the
// marker by design - gets misread as a real occluder every time.
export function isBlockingHit(distanceToTarget, closestBlockingDistance, epsilon = DEFAULT_OCCLUSION_EPSILON) {
  if (closestBlockingDistance == null) return false;
  return closestBlockingDistance < distanceToTarget - epsilon;
}
