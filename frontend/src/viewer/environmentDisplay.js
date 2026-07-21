export const DEFAULT_HDR_BACKGROUND_BLUR = 0.35;

export function shouldShowHdrBackground(environmentConfig, viewMode) {
  void viewMode;
  return Boolean(environmentConfig?.environmentId ?? environmentConfig?.id) &&
    environmentConfig.showBackground !== false;
}

export function shouldUseShowcaseFallbackBackground(environmentConfig, viewMode) {
  return viewMode === "showcase" && !shouldShowHdrBackground(environmentConfig, viewMode);
}

export function resolveHdrBackgroundBlurriness(environmentConfig) {
  const numeric = Number(environmentConfig?.backgroundBlurriness);
  if (!Number.isFinite(numeric)) return DEFAULT_HDR_BACKGROUND_BLUR;
  return Math.min(1, Math.max(0, numeric));
}
