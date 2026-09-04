const DEFAULT_FOOTPRINT = [1.2, 1.2];
const CLEARANCE = 0.35;
const OFFSETS = [
  [0, 0], [1, 0], [0, 1], [-1, 0], [0, -1],
  [1, 1], [-1, 1], [-1, -1], [1, -1],
  [2, 0], [0, 2], [-2, 0], [0, -2],
].map(([x, z]) => [x * 1.6, z * 1.6]);

function finiteVec3(value, fallback) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clampToBounds([x, z], bounds) {
  if (!bounds) return [x, z];
  return [clamp(x, bounds.minX, bounds.maxX), clamp(z, bounds.minZ, bounds.maxZ)];
}

function placementFootprint(placement, boundsByPlacementId) {
  const bounds = boundsByPlacementId?.[placement?.id];
  const position = finiteVec3(placement?.position, [0, 0, 0]);
  const scale = finiteVec3(placement?.scale, [1, 1, 1]);
  const center = finiteVec3(bounds?.center, [0, 0, 0]);
  const size = finiteVec3(bounds?.size, [DEFAULT_FOOTPRINT[0], 1, DEFAULT_FOOTPRINT[1]]);
  return {
    x: position[0] + center[0] * scale[0],
    z: position[2] + center[2] * scale[2],
    halfX: Math.max(0.15, Math.abs(size[0] * scale[0]) / 2),
    halfZ: Math.max(0.15, Math.abs(size[2] * scale[2]) / 2),
  };
}

function overlaps(position, placements, boundsByPlacementId) {
  const candidateHalfX = DEFAULT_FOOTPRINT[0] / 2;
  const candidateHalfZ = DEFAULT_FOOTPRINT[1] / 2;
  return placements.some((placement) => {
    if (placement?.visible === false) return false;
    const footprint = placementFootprint(placement, boundsByPlacementId);
    return (
      Math.abs(position[0] - footprint.x) < candidateHalfX + footprint.halfX + CLEARANCE
      && Math.abs(position[1] - footprint.z) < candidateHalfZ + footprint.halfZ + CLEARANCE
    );
  });
}

// Returns a world-space floor position in the camera's current view. The
// ordering of offset candidates is fixed so repeated additions are predictable
// even before a just-added model has reported its precise bounds.
export function resolvePlacementAtView({ cameraPosition, cameraDirection, cameraTarget, movementBounds, placements = [], boundsByPlacementId = {} }) {
  const position = finiteVec3(cameraPosition, [0, 3, 7]);
  const direction = finiteVec3(cameraDirection, [0, -0.35, -1]);
  const target = finiteVec3(cameraTarget, [0, 0, 0]);
  let base;

  if (direction[1] < -0.001) {
    const distance = -position[1] / direction[1];
    if (Number.isFinite(distance) && distance >= 0 && distance <= 1_000) {
      base = [position[0] + direction[0] * distance, position[2] + direction[2] * distance];
    }
  }
  if (!base) {
    const horizontalLength = Math.hypot(direction[0], direction[2]);
    base = horizontalLength > 0.001
      ? [position[0] + (direction[0] / horizontalLength) * 4, position[2] + (direction[2] / horizontalLength) * 4]
      : [target[0], target[2]];
  }

  for (const offset of OFFSETS) {
    const candidate = clampToBounds([base[0] + offset[0], base[1] + offset[1]], movementBounds);
    if (!overlaps(candidate, placements, boundsByPlacementId)) return [candidate[0], 0, candidate[1]];
  }
  const fallback = clampToBounds(base, movementBounds);
  return [fallback[0], 0, fallback[1]];
}
