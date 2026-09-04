const VECTOR_LENGTH = 3;

export const DEFAULT_PRODUCT_EXPERIENCE_TRANSFORM = Object.freeze({
  position: Object.freeze([0, 0, 0]),
  rotation: Object.freeze([0, 0, 0]),
  scale: Object.freeze([1, 1, 1]),
});

export function validateProductExperienceConfig(experienceConfig, { viewMode } = {}) {
  const hasConfig = experienceConfig !== undefined && experienceConfig !== null;
  if (viewMode !== "experience") {
    return hasConfig ? [issue(
      "PRODUCT_EXPERIENCE_UNAVAILABLE",
      "experienceConfig",
      "Experience settings are available only in Experience mode",
    )] : [];
  }

  if (!experienceConfig || typeof experienceConfig !== "object" || Array.isArray(experienceConfig)) {
    return [issue(
      "MISSING_PRODUCT_EXPERIENCE_ROOM",
      "experienceConfig.roomAssetId",
      "Experience mode requires a room asset",
    )];
  }
  if (typeof experienceConfig.roomAssetId !== "string" || experienceConfig.roomAssetId.trim().length === 0) {
    return [issue(
      "MISSING_PRODUCT_EXPERIENCE_ROOM",
      "experienceConfig.roomAssetId",
      "Experience mode requires a room asset",
    )];
  }

  const transform = experienceConfig.productTransform;
  if (transform !== undefined && transform !== null && (!transform || typeof transform !== "object" || Array.isArray(transform))) {
    return [issue(
      "INVALID_PRODUCT_EXPERIENCE_TRANSFORM",
      "experienceConfig.productTransform",
      "Product transform must be an object",
    )];
  }

  if (transform && typeof transform === "object" && !Array.isArray(transform)) {
    if (transform.groundingMode !== undefined && !["auto", "manual"].includes(transform.groundingMode)) {
      return [issue(
        "INVALID_PRODUCT_EXPERIENCE_TRANSFORM",
        "experienceConfig.productTransform.groundingMode",
        "Product transform groundingMode must use auto or manual",
      )];
    }
    for (const key of ["position", "rotation", "scale"]) {
      if (transform[key] === undefined) continue;
      if (!isFiniteVector3(transform[key])) {
        return [issue(
          "INVALID_PRODUCT_EXPERIENCE_TRANSFORM",
          `experienceConfig.productTransform.${key}`,
          `Product transform ${key} must contain three finite numbers`,
        )];
      }
    }

    if (Array.isArray(transform.scale) && transform.scale.some((value) => value <= 0)) {
      return [issue(
        "INVALID_PRODUCT_EXPERIENCE_TRANSFORM",
        "experienceConfig.productTransform.scale",
        "Product transform scale values must be greater than zero",
      )];
    }
  }
  const safety = experienceConfig.cameraSafety;
  if (safety === undefined || safety === null) return [];
  if (!safety || typeof safety !== "object" || Array.isArray(safety) || !["auto", "free", "custom"].includes(safety.rotationMode)) {
    return [cameraSafetyIssue("cameraSafety must use auto, free, or custom rotation")];
  }
  if (safety.rotationMode !== "custom") return [];
  const custom = safety.custom;
  if (!custom || typeof custom !== "object" || Array.isArray(custom)) return [cameraSafetyIssue("custom camera safety settings are required")];
  const keys = ["leftDegrees", "rightDegrees", "minPolarDegrees", "maxPolarDegrees"];
  if (keys.some((key) => !Number.isFinite(custom[key]))) return [cameraSafetyIssue("custom camera safety values must be finite numbers")];
  if (custom.leftDegrees < 0 || custom.leftDegrees > 180 || custom.rightDegrees < 0 || custom.rightDegrees > 180
    || custom.minPolarDegrees < 0 || custom.maxPolarDegrees > 88 || custom.minPolarDegrees >= custom.maxPolarDegrees) {
    return [cameraSafetyIssue("custom camera safety degrees are outside the supported range")];
  }
  return [];
}

function isFiniteVector3(value) {
  return Array.isArray(value) && value.length === VECTOR_LENGTH && value.every(Number.isFinite);
}

function issue(code, field, message) {
  return { code, field, message };
}

function cameraSafetyIssue(message) {
  return issue("INVALID_PRODUCT_EXPERIENCE_CAMERA_SAFETY", "experienceConfig.cameraSafety", message);
}
