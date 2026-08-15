const DEFAULT_TARGET = Object.freeze([0, 0, 0]);
const MIN_DIRECTION_DISTANCE = 0.001;
export const SUN_DIRECTION_LIMITS = Object.freeze({
  minElevationDegrees: 5,
  maxElevationDegrees: 85,
});

function finite(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function vector(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3) return [...fallback];
  return value.map((item, index) => finite(item, fallback[index]));
}

function normalizeAzimuth(value) {
  const degrees = finite(value, 0);
  return ((degrees % 360) + 360) % 360;
}

function finiteManualInput(value) {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function normalizeSunDirectionInput(
  { azimuthDegrees, elevationDegrees },
  fallback = { azimuthDegrees: 0, elevationDegrees: 45 },
) {
  const azimuth = finiteManualInput(azimuthDegrees);
  const elevation = finiteManualInput(elevationDegrees);
  return {
    azimuthDegrees: normalizeAzimuth(azimuth ?? fallback.azimuthDegrees),
    elevationDegrees: clamp(
      elevation ?? finite(fallback.elevationDegrees, 45),
      SUN_DIRECTION_LIMITS.minElevationDegrees,
      SUN_DIRECTION_LIMITS.maxElevationDegrees,
    ),
  };
}

/**
 * Converts editor-facing sun angles to a directional light source position.
 * 0° points along +Z and angles advance clockwise toward +X when viewed from
 * above, matching the showroom world axes.
 */
export function sunPositionFromAngles({ azimuthDegrees, elevationDegrees, target, distance }) {
  const safeTarget = vector(target, DEFAULT_TARGET);
  const azimuth = (normalizeAzimuth(azimuthDegrees) * Math.PI) / 180;
  const elevation = (finite(elevationDegrees, 45) * Math.PI) / 180;
  const radius = Math.max(MIN_DIRECTION_DISTANCE, finite(distance, 1));
  const horizontal = Math.cos(elevation) * radius;

  return [
    safeTarget[0] + Math.sin(azimuth) * horizontal,
    safeTarget[1] + Math.sin(elevation) * radius,
    safeTarget[2] + Math.cos(azimuth) * horizontal,
  ];
}

export function sunAnglesFromDirectionalLight(dirPosition, dirTarget = DEFAULT_TARGET) {
  const target = vector(dirTarget, DEFAULT_TARGET);
  const position = vector(dirPosition, [5, 10, 5]);
  const offset = [
    position[0] - target[0],
    position[1] - target[1],
    position[2] - target[2],
  ];
  const distance = Math.hypot(...offset);
  if (distance < MIN_DIRECTION_DISTANCE) {
    return { azimuthDegrees: 0, elevationDegrees: 90, distance: 0 };
  }

  return {
    azimuthDegrees: normalizeAzimuth((Math.atan2(offset[0], offset[2]) * 180) / Math.PI),
    elevationDegrees: (Math.asin(offset[1] / distance) * 180) / Math.PI,
    distance,
  };
}

export function createSunDirectionPatch(lightingConfig, { azimuthDegrees, elevationDegrees }) {
  const source = lightingConfig && typeof lightingConfig === "object" ? lightingConfig : {};
  const target = vector(source.dirTarget, DEFAULT_TARGET);
  const current = sunAnglesFromDirectionalLight(source.dirPosition, target);
  const distance = current.distance >= MIN_DIRECTION_DISTANCE ? current.distance : Math.sqrt(150);
  const angles = normalizeSunDirectionInput({ azimuthDegrees, elevationDegrees }, current);

  return {
    dirPosition: sunPositionFromAngles({ ...angles, target, distance }),
    sun: { syncExterior: true },
  };
}

/**
 * Three's Sky shader consumes sunPosition as a world-space uniform; it does
 * not inherit the exterior group's model rotation. Keep the directional-light
 * vector in world space so the visual sun and its shadows remain aligned.
 */
export function resolveExteriorSunPosition(lightingConfig, fallbackSunPosition) {
  const fallback = vector(fallbackSunPosition, [40, 55, -30]);
  const lighting = lightingConfig && typeof lightingConfig === "object" ? lightingConfig : {};
  if (lighting.sun?.syncExterior !== true) return fallback;

  const target = vector(lighting.dirTarget, DEFAULT_TARGET);
  const position = vector(lighting.dirPosition, [5, 10, 5]);
  const world = [
    position[0] - target[0],
    position[1] - target[1],
    position[2] - target[2],
  ];
  if (Math.hypot(...world) < MIN_DIRECTION_DISTANCE) return fallback;

  return world;
}

export const SUN_DIRECTION_PRESETS = Object.freeze({
  MORNING: Object.freeze({ azimuthDegrees: 135, elevationDegrees: 22 }),
  NOON: Object.freeze({ azimuthDegrees: 45, elevationDegrees: 68 }),
  AFTERNOON: Object.freeze({ azimuthDegrees: 315, elevationDegrees: 22 }),
});
