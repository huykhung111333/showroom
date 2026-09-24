import {
  DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR,
  isSolidProductBackground,
} from "../../../shared/productBackgroundConfig.js";

export const DEFAULT_HDR_BACKGROUND_BLUR = 0.35;

export function shouldShowHdrBackground(environmentConfig, viewMode, backgroundConfig) {
  void viewMode;
  if (isSolidProductBackground(backgroundConfig, viewMode)) return false;
  return Boolean(environmentConfig?.environmentId ?? environmentConfig?.id) &&
    environmentConfig.showBackground !== false;
}

export function shouldUseShowcaseFallbackBackground(environmentConfig, viewMode, backgroundConfig) {
  return viewMode === "showcase"
    && !isSolidProductBackground(backgroundConfig, viewMode)
    && !shouldShowHdrBackground(environmentConfig, viewMode, backgroundConfig);
}

export function resolveHdrBackgroundBlurriness(environmentConfig) {
  const numeric = Number(environmentConfig?.backgroundBlurriness);
  if (!Number.isFinite(numeric)) return DEFAULT_HDR_BACKGROUND_BLUR;
  return Math.min(1, Math.max(0, numeric));
}

export function resolveSolidBackgroundColor(backgroundConfig, viewMode) {
  return isSolidProductBackground(backgroundConfig, viewMode)
    ? backgroundConfig.color
    : DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR;
}

export function shouldShowProductFloor(floorConfig, viewMode, backgroundConfig) {
  return viewMode !== "experience"
    && viewMode !== "showcase"
    && !isSolidProductBackground(backgroundConfig, viewMode)
    && floorConfig?.visible !== false;
}

export function shouldShowProductGrid(floorConfig, viewMode, backgroundConfig) {
  return shouldShowProductFloor(floorConfig, viewMode, backgroundConfig)
    && floorConfig?.showGrid !== false;
}
