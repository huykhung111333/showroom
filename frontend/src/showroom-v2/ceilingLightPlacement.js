import { ceilingHeightFromRoom } from "./ceilingLights.js";
import { getMovementBounds } from "./roomGeometry.js";

const FLOOR_Y = 0;
const RAY_EPSILON = 0.000001;
const DEFAULT_SNAP_STEP = 0.5;
const DEFAULT_CLICK_THRESHOLD_PX = 5;

export function projectRayToCeilingPlacement({
  origin,
  direction,
  roomConfig,
  spaceType,
  snapEnabled = true,
  snapStep = DEFAULT_SNAP_STEP,
  existingLights = [],
}) {
  const rayOrigin = sanitizeVec3(origin);
  const rayDirection = sanitizeVec3(direction);
  if (!rayOrigin || !rayDirection) return invalidResult("invalid_ray");
  if (Math.abs(rayDirection[1]) < RAY_EPSILON) return invalidResult("parallel_to_floor");

  const distance = (FLOOR_Y - rayOrigin[1]) / rayDirection[1];
  if (!Number.isFinite(distance) || distance < 0) return invalidResult("floor_behind_camera");

  const rawPoint = [
    rayOrigin[0] + rayDirection[0] * distance,
    FLOOR_Y,
    rayOrigin[2] + rayDirection[2] * distance,
  ];
  const { point: snappedPoint, guides } = snapEnabled
    ? snapPlacementPoint(rawPoint, snapStep, existingLights)
    : { point: [...rawPoint], guides: [] };
  const ceilingPoint = [snappedPoint[0], ceilingHeightFromRoom(roomConfig), snappedPoint[2]];
  const bounds = getMovementBounds(spaceType, roomConfig, true);
  const insideBounds = !bounds || (
    snappedPoint[0] >= bounds.minX
    && snappedPoint[0] <= bounds.maxX
    && snappedPoint[2] >= bounds.minZ
    && snappedPoint[2] <= bounds.maxZ
  );

  return {
    valid: insideBounds,
    reason: insideBounds ? null : "outside_bounds",
    rawPoint,
    snappedPoint,
    ceilingPoint,
    guides,
  };
}

export function classifyCeilingPlacementClick({
  button,
  start,
  end,
  altKey = false,
  spaceKey = false,
  cameraGesture = false,
  thresholdPx = DEFAULT_CLICK_THRESHOLD_PX,
}) {
  if (button !== 0 || altKey || spaceKey || cameraGesture) return false;
  if (!Array.isArray(start) || !Array.isArray(end)) return false;
  return Math.hypot(Number(end[0]) - Number(start[0]), Number(end[1]) - Number(start[1])) <= thresholdPx;
}

function snapPlacementPoint(rawPoint, snapStep, existingLights) {
  const step = Number(snapStep);
  const safeStep = Number.isFinite(step) && step > 0 ? step : DEFAULT_SNAP_STEP;
  const tolerance = Math.min(0.25, safeStep / 2);
  const point = [
    Math.round(rawPoint[0] / safeStep) * safeStep,
    FLOOR_Y,
    Math.round(rawPoint[2] / safeStep) * safeStep,
  ];
  const guides = [];

  for (const [axis, index] of [["x", 0], ["z", 2]]) {
    const candidates = [
      { value: 0, source: "center" },
      ...(Array.isArray(existingLights) ? existingLights : [])
        .map((light) => ({ value: Number(light?.position?.[index]), source: "light" }))
        .filter((candidate) => Number.isFinite(candidate.value)),
    ];
    const closest = candidates
      .map((candidate) => ({ ...candidate, distance: Math.abs(rawPoint[index] - candidate.value) }))
      .filter((candidate) => candidate.distance <= tolerance)
      .sort((a, b) => a.distance - b.distance)[0];
    if (closest) {
      point[index] = closest.value;
      guides.push({ axis, value: closest.value, source: closest.source });
    }
  }

  return { point, guides };
}

function sanitizeVec3(value) {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const result = value.map(Number);
  return result.every(Number.isFinite) ? result : null;
}

function invalidResult(reason) {
  return {
    valid: false,
    reason,
    rawPoint: null,
    snappedPoint: null,
    ceilingPoint: null,
    guides: [],
  };
}
