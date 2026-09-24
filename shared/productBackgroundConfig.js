export const PRODUCT_BACKGROUND_MODES = Object.freeze({
  LEGACY: "legacy",
  SOLID: "solid",
});

export const DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR = "#080a0f";

const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeProductBackgroundConfig(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.mode !== PRODUCT_BACKGROUND_MODES.SOLID) {
    return { mode: PRODUCT_BACKGROUND_MODES.LEGACY };
  }

  return {
    mode: PRODUCT_BACKGROUND_MODES.SOLID,
    color: isHexColor(value.color) ? value.color.toLowerCase() : DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR,
  };
}

export function validateProductBackgroundConfig(value) {
  if (value === undefined || value === null) return [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [invalid("backgroundConfig must be an object")];
  }
  if (![PRODUCT_BACKGROUND_MODES.LEGACY, PRODUCT_BACKGROUND_MODES.SOLID].includes(value.mode)) {
    return [invalid("backgroundConfig.mode must be legacy or solid")];
  }
  if (value.mode === PRODUCT_BACKGROUND_MODES.SOLID && !isHexColor(value.color)) {
    return [invalid("backgroundConfig.color must be a hex color")];
  }
  return [];
}

export function isSolidProductBackground(config, viewMode) {
  return viewMode !== "experience" && config?.mode === PRODUCT_BACKGROUND_MODES.SOLID;
}

function isHexColor(value) {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value);
}

function invalid(message) {
  return { code: "INVALID_PRODUCT_BACKGROUND", field: "backgroundConfig", message };
}
