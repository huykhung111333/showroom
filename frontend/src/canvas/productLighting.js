const STUDIO = "studio";
const DAYLIGHT = "daylight";

export const PRODUCT_LIGHTING_PRESENTATIONS = Object.freeze({ STUDIO, DAYLIGHT });
export const PRODUCT_SUN_LIMITS = Object.freeze({
  minAzimuthDegrees: 155,
  maxAzimuthDegrees: 205,
  minElevationDegrees: 5,
  maxElevationDegrees: 30,
});
export const PRODUCT_SUN_PRESETS = Object.freeze({
  MORNING: Object.freeze({ azimuthDegrees: 155, elevationDegrees: 14 }),
  NOON: Object.freeze({ azimuthDegrees: 175, elevationDegrees: 28 }),
  AFTERNOON: Object.freeze({ azimuthDegrees: 205, elevationDegrees: 14 }),
});

const DAYLIGHT_DEFAULTS = Object.freeze({
  ambientIntensity: 0.35,
  dirIntensity: 2.2,
  fillIntensity: 0.18,
  shadowEnabled: true,
  sun: Object.freeze({ azimuthDegrees: 175, elevationDegrees: 24 }),
});

const STUDIO_DEFAULTS = Object.freeze({
  ambientIntensity: 0.6,
  dirIntensity: 1,
  fillIntensity: 0.3,
  shadowEnabled: true,
  sun: DAYLIGHT_DEFAULTS.sun,
});

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function within(value, min, max) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max;
}

function sourceObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function defaultsFor(presentation) {
  return presentation === DAYLIGHT ? DAYLIGHT_DEFAULTS : STUDIO_DEFAULTS;
}

export function normalizeProductLightingConfig(value) {
  const source = sourceObject(value);
  const presentation = source.presentation === DAYLIGHT ? DAYLIGHT : STUDIO;
  const defaults = defaultsFor(presentation);
  const sun = sourceObject(source.sun);
  const dirIntensity = clamp(source.dirIntensity, 0, 3, defaults.dirIntensity);
  const hasSafeSun = within(
    sun.azimuthDegrees,
    PRODUCT_SUN_LIMITS.minAzimuthDegrees,
    PRODUCT_SUN_LIMITS.maxAzimuthDegrees,
  ) && within(
    sun.elevationDegrees,
    PRODUCT_SUN_LIMITS.minElevationDegrees,
    PRODUCT_SUN_LIMITS.maxElevationDegrees,
  );
  const legacyDerivedFill = source.fillIntensity === undefined && presentation === STUDIO
    ? dirIntensity * 0.3
    : defaults.fillIntensity;

  return {
    presentation,
    ambientIntensity: clamp(source.ambientIntensity, 0, 2, defaults.ambientIntensity),
    dirIntensity,
    fillIntensity: clamp(source.fillIntensity, 0, 2, legacyDerivedFill),
    shadowEnabled: source.shadowEnabled !== false,
    sun: {
      azimuthDegrees: hasSafeSun ? clamp(
        sun.azimuthDegrees,
        PRODUCT_SUN_LIMITS.minAzimuthDegrees,
        PRODUCT_SUN_LIMITS.maxAzimuthDegrees,
        defaults.sun.azimuthDegrees,
      ) : defaults.sun.azimuthDegrees,
      elevationDegrees: hasSafeSun ? clamp(
        sun.elevationDegrees,
        PRODUCT_SUN_LIMITS.minElevationDegrees,
        PRODUCT_SUN_LIMITS.maxElevationDegrees,
        defaults.sun.elevationDegrees,
      ) : defaults.sun.elevationDegrees,
    },
  };
}

export function createProductLightingPreset(presentation) {
  return normalizeProductLightingConfig({ presentation });
}

export function isDaylightRoomVisible(lightingConfig, viewMode) {
  return normalizeProductLightingConfig(lightingConfig).presentation === DAYLIGHT && viewMode === "orbit";
}

export function resolveProductLightingRuntime(lightingConfig, target = [0, 1, 0]) {
  const lighting = normalizeProductLightingConfig(lightingConfig);
  const isDaylight = lighting.presentation === DAYLIGHT;
  const azimuth = (lighting.sun.azimuthDegrees * Math.PI) / 180;
  const elevation = (lighting.sun.elevationDegrees * Math.PI) / 180;
  const distance = 12;
  const horizontal = Math.cos(elevation) * distance;
  const keyPosition = isDaylight
    ? [
      target[0] + Math.sin(azimuth) * horizontal,
      target[1] + Math.sin(elevation) * distance,
      target[2] + Math.cos(azimuth) * horizontal,
    ]
    : [5, 8, 5];

  return {
    ...lighting,
    ambient: {
      color: isDaylight ? "#fff4e6" : "#ffffff",
      intensity: lighting.ambientIntensity,
    },
    key: {
      color: isDaylight ? "#ffd7a3" : "#ffffff",
      intensity: lighting.dirIntensity,
      position: keyPosition,
      shadowBlurSamples: isDaylight ? 12 : 8,
      shadowIntensity: isDaylight ? 0.85 : 1,
      target,
    },
    fill: {
      color: isDaylight ? "#9fc5ff" : "#ffffff",
      intensity: lighting.fillIntensity,
      position: isDaylight ? [4, 3, -4] : [-3, 4, -3],
    },
  };
}
