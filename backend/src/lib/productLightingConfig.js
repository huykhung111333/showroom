const DAYLIGHT = "daylight";
const STUDIO = "studio";
const SUN_LIMITS = Object.freeze({
  minAzimuthDegrees: 155,
  maxAzimuthDegrees: 205,
  minElevationDegrees: 5,
  maxElevationDegrees: 30,
});

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function issue(code, field, message) {
  return { code, field, message };
}

function within(value, min, max) {
  return finite(value) && value >= min && value <= max;
}

function clamp(value, min, max, fallback) {
  return within(value, min, max) ? value : fallback;
}

export function validateProductLightingConfig(value, { viewMode } = {}) {
  if (value == null) return [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [issue("INVALID_PRODUCT_LIGHTING_CONFIG", "lightingConfig", "Lighting settings must be an object")];
  }

  const errors = [];
  if (value.presentation !== undefined && ![STUDIO, DAYLIGHT].includes(value.presentation)) {
    errors.push(issue("INVALID_PRODUCT_LIGHTING_PRESENTATION", "lightingConfig.presentation", "Presentation must be studio or daylight"));
  }
  if (value.presentation === DAYLIGHT && viewMode === "showcase") {
    errors.push(issue("INVALID_PRODUCT_DAYLIGHT_VIEW_MODE", "viewMode", "Daylight presentation is only available in Orbit view"));
  }
  for (const [key, max] of [["ambientIntensity", 2], ["dirIntensity", 3], ["fillIntensity", 2]]) {
    if (value[key] !== undefined && !within(value[key], 0, max)) {
      errors.push(issue("INVALID_PRODUCT_LIGHTING_VALUE", `lightingConfig.${key}`, `${key} must be between 0 and ${max}`));
    }
  }
  if (value.shadowEnabled !== undefined && typeof value.shadowEnabled !== "boolean") {
    errors.push(issue("INVALID_PRODUCT_SHADOW_ENABLED", "lightingConfig.shadowEnabled", "shadowEnabled must be a boolean"));
  }
  if (value.sun !== undefined) {
    if (!value.sun || typeof value.sun !== "object" || Array.isArray(value.sun)) {
      errors.push(issue("INVALID_PRODUCT_SUN", "lightingConfig.sun", "Sun settings must be an object"));
    } else {
      if (value.sun.azimuthDegrees !== undefined && !within(value.sun.azimuthDegrees, SUN_LIMITS.minAzimuthDegrees, SUN_LIMITS.maxAzimuthDegrees)) {
        errors.push(issue("INVALID_PRODUCT_SUN_AZIMUTH", "lightingConfig.sun.azimuthDegrees", "Daylight sun azimuth must be between 155 and 205 degrees"));
      }
      if (value.sun.elevationDegrees !== undefined && !within(value.sun.elevationDegrees, SUN_LIMITS.minElevationDegrees, SUN_LIMITS.maxElevationDegrees)) {
        errors.push(issue("INVALID_PRODUCT_SUN_ELEVATION", "lightingConfig.sun.elevationDegrees", "Daylight sun elevation must be between 5 and 30 degrees"));
      }
    }
  }
  return errors;
}

export function normalizeProductLightingConfig(value) {
  const source = object(value);
  const presentation = source.presentation === DAYLIGHT ? DAYLIGHT : STUDIO;
  const defaults = presentation === DAYLIGHT
    ? { ambientIntensity: 0.35, dirIntensity: 2.2, fillIntensity: 0.18, azimuthDegrees: 175, elevationDegrees: 24 }
    : { ambientIntensity: 0.6, dirIntensity: 1, fillIntensity: null, azimuthDegrees: 175, elevationDegrees: 24 };
  const dirIntensity = clamp(source.dirIntensity, 0, 3, defaults.dirIntensity);
  const sun = object(source.sun);
  const hasSafeSun = within(sun.azimuthDegrees, SUN_LIMITS.minAzimuthDegrees, SUN_LIMITS.maxAzimuthDegrees)
    && within(sun.elevationDegrees, SUN_LIMITS.minElevationDegrees, SUN_LIMITS.maxElevationDegrees);

  return {
    presentation,
    ambientIntensity: clamp(source.ambientIntensity, 0, 2, defaults.ambientIntensity),
    dirIntensity,
    fillIntensity: clamp(source.fillIntensity, 0, 2, defaults.fillIntensity ?? dirIntensity * 0.3),
    shadowEnabled: source.shadowEnabled !== false,
    sun: {
      azimuthDegrees: hasSafeSun
        ? clamp(sun.azimuthDegrees, SUN_LIMITS.minAzimuthDegrees, SUN_LIMITS.maxAzimuthDegrees, defaults.azimuthDegrees)
        : defaults.azimuthDegrees,
      elevationDegrees: hasSafeSun
        ? clamp(sun.elevationDegrees, SUN_LIMITS.minElevationDegrees, SUN_LIMITS.maxElevationDegrees, defaults.elevationDegrees)
        : defaults.elevationDegrees,
    },
  };
}
