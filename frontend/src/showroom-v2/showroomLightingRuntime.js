import {
  DEFAULT_AMBIENT_GROUND_COLOR,
  DEFAULT_AMBIENT_INTENSITY,
  DEFAULT_AMBIENT_SKY_COLOR,
  DEFAULT_DIR_INTENSITY,
  DEFAULT_FILL_LIGHT_COLOR,
  DEFAULT_FILL_LIGHT_INTENSITY,
  DEFAULT_FILL_LIGHT_POSITION,
  DEFAULT_KEY_LIGHT_COLOR,
  DEFAULT_KEY_LIGHT_POSITION,
  DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
  RENDERER_EXPOSURE,
} from "../canvas/sceneRenderDefaults.js";

export const LEGACY_LIGHTING_PROFILE = "legacy-v1";
export const MODERN_LIGHTING_PROFILE = "studio-v2";
export const TRANSPARENT_SHADOW_MODES = Object.freeze({
  LEGACY: "legacy",
  PASS_THROUGH: "pass-through",
});

const LEGACY_AMBIENT_INTENSITY = 0.8;
const LEGACY_KEY_INTENSITY = 1.2;
const LEGACY_EXPOSURE = 1;
const DEFAULT_DIR_TARGET = Object.freeze([0, 0, 0]);
const DEFAULT_DIR_SHADOW_INTENSITY = 1;
const DEFAULT_DIR_SHADOW_BLUR_SAMPLES = 8;
const DEFAULT_POST_PROCESSING = Object.freeze({
  enabled: false,
  ambientOcclusion: Object.freeze({
    enabled: false,
    intensity: 1,
  }),
  bloom: Object.freeze({
    enabled: false,
    strength: 0.3,
    radius: 0.2,
    threshold: 1,
  }),
});

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function normalizeVec3(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3 || value.some((item) => !Number.isFinite(Number(item)))) {
    return [...fallback];
  }
  return value.map(Number);
}

function normalizePostProcessing(value) {
  const postProcessing = value && typeof value === "object" ? value : {};
  const ambientOcclusion = postProcessing.ambientOcclusion && typeof postProcessing.ambientOcclusion === "object"
    ? postProcessing.ambientOcclusion
    : {};
  const bloom = postProcessing.bloom && typeof postProcessing.bloom === "object"
    ? postProcessing.bloom
    : {};
  return {
    ...postProcessing,
    enabled: postProcessing.enabled === true,
    ambientOcclusion: {
      ...ambientOcclusion,
      enabled: ambientOcclusion.enabled === true,
      intensity: clampNumber(
        ambientOcclusion.intensity,
        0,
        2,
        DEFAULT_POST_PROCESSING.ambientOcclusion.intensity,
      ),
    },
    bloom: {
      ...bloom,
      enabled: bloom.enabled === true,
      strength: clampNumber(bloom.strength, 0, 2, DEFAULT_POST_PROCESSING.bloom.strength),
      radius: clampNumber(bloom.radius, 0, 1, DEFAULT_POST_PROCESSING.bloom.radius),
      threshold: clampNumber(bloom.threshold, 0, 2, DEFAULT_POST_PROCESSING.bloom.threshold),
    },
  };
}

export function normalizeShowroomLightingConfig(lightingConfig) {
  const lighting = lightingConfig && typeof lightingConfig === "object" ? lightingConfig : {};
  const dirPosition = normalizeVec3(lighting.dirPosition, DEFAULT_KEY_LIGHT_POSITION);
  let dirTarget = normalizeVec3(lighting.dirTarget, DEFAULT_DIR_TARGET);
  if (Math.hypot(
    dirTarget[0] - dirPosition[0],
    dirTarget[1] - dirPosition[1],
    dirTarget[2] - dirPosition[2],
  ) < 0.001) {
    dirTarget = [dirPosition[0], dirPosition[1] - 1, dirPosition[2]];
  }
  return {
    ...lighting,
    transparentShadowMode: lighting.transparentShadowMode === TRANSPARENT_SHADOW_MODES.PASS_THROUGH
      ? TRANSPARENT_SHADOW_MODES.PASS_THROUGH
      : TRANSPARENT_SHADOW_MODES.LEGACY,
    dirPosition,
    dirTarget,
    dirShadowIntensity: clampNumber(
      lighting.dirShadowIntensity,
      0,
      1,
      DEFAULT_DIR_SHADOW_INTENSITY,
    ),
    dirShadowBlurSamples: Math.round(clampNumber(
      lighting.dirShadowBlurSamples,
      1,
      16,
      DEFAULT_DIR_SHADOW_BLUR_SAMPLES,
    )),
    postProcessing: normalizePostProcessing(lighting.postProcessing),
  };
}

export function createStudioLightingConfig(lightingConfig) {
  const lighting = normalizeShowroomLightingConfig(lightingConfig);
  return normalizeShowroomLightingConfig({
    ...lighting,
    renderProfile: MODERN_LIGHTING_PROFILE,
    sun: { syncExterior: true },
    ambientEnabled: true,
    ambientIntensity: DEFAULT_AMBIENT_INTENSITY,
    ambientSkyColor: DEFAULT_AMBIENT_SKY_COLOR,
    ambientGroundColor: DEFAULT_AMBIENT_GROUND_COLOR,
    dirEnabled: true,
    dirIntensity: DEFAULT_DIR_INTENSITY,
    dirColor: DEFAULT_KEY_LIGHT_COLOR,
    dirPosition: [...DEFAULT_KEY_LIGHT_POSITION],
    fillEnabled: true,
    fillIntensity: DEFAULT_FILL_LIGHT_INTENSITY,
    fillColor: DEFAULT_FILL_LIGHT_COLOR,
    fillPosition: [...DEFAULT_FILL_LIGHT_POSITION],
    shadowEnabled: true,
    exposure: RENDERER_EXPOSURE,
    studioEnvironmentIntensity: DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
    ceilingIntensityScale: lighting.ceilingIntensityScale ?? 1,
  });
}

export function createWindowDaylightLightingConfig(lightingConfig) {
  return normalizeShowroomLightingConfig({
    ...createStudioLightingConfig(lightingConfig),
    ambientEnabled: true,
    ambientIntensity: 0.35,
    ambientSkyColor: "#fff4e6",
    ambientGroundColor: "#40372e",
    dirEnabled: true,
    dirIntensity: 2.2,
    dirColor: "#ffd7a3",
    dirPosition: [-6, 8, 6],
    dirTarget: [0, 1, 0],
    dirShadowIntensity: 0.85,
    dirShadowBlurSamples: 12,
    fillEnabled: true,
    fillIntensity: 0.18,
    fillColor: "#9fc5ff",
    fillPosition: [4, 3, -4],
    shadowEnabled: true,
    transparentShadowMode: TRANSPARENT_SHADOW_MODES.PASS_THROUGH,
    exposure: RENDERER_EXPOSURE,
    studioEnvironmentIntensity: 0.25,
    postProcessing: {
      enabled: true,
      ambientOcclusion: {
        enabled: true,
        intensity: 0.75,
      },
      bloom: {
        enabled: true,
        strength: 0.12,
        radius: 0.2,
        threshold: 1.1,
      },
    },
  });
}

export function isWindowDaylightLightingConfig(lightingConfig) {
  const current = normalizeShowroomLightingConfig(lightingConfig);
  const preset = createWindowDaylightLightingConfig(lightingConfig);
  const matchingKeys = [
    "renderProfile", "ambientEnabled", "ambientIntensity", "ambientSkyColor", "ambientGroundColor",
    "dirEnabled", "dirIntensity", "dirColor", "dirShadowIntensity", "dirShadowBlurSamples",
    "fillEnabled", "fillIntensity", "fillColor", "shadowEnabled", "transparentShadowMode",
    "exposure", "studioEnvironmentIntensity",
  ];
  if (!matchingKeys.every((key) => current[key] === preset[key])) return false;
  if (current.sun?.syncExterior !== true) return false;
  return current.postProcessing?.enabled === preset.postProcessing.enabled
    && current.postProcessing?.ambientOcclusion?.enabled === preset.postProcessing.ambientOcclusion.enabled
    && current.postProcessing?.ambientOcclusion?.intensity === preset.postProcessing.ambientOcclusion.intensity
    && current.postProcessing?.bloom?.enabled === preset.postProcessing.bloom.enabled
    && current.postProcessing?.bloom?.strength === preset.postProcessing.bloom.strength
    && current.postProcessing?.bloom?.radius === preset.postProcessing.bloom.radius
    && current.postProcessing?.bloom?.threshold === preset.postProcessing.bloom.threshold;
}

export function normalizeLightingProfile(value) {
  return value === MODERN_LIGHTING_PROFILE ? MODERN_LIGHTING_PROFILE : LEGACY_LIGHTING_PROFILE;
}

export function resolveShowroomLightingRuntime(lightingConfig) {
  const lighting = normalizeShowroomLightingConfig(lightingConfig);
  const profile = normalizeLightingProfile(lighting.renderProfile);

  if (profile === LEGACY_LIGHTING_PROFILE) {
    return {
      profile,
      exposure: LEGACY_EXPOSURE,
      shadowsEnabled: true,
      ambient: {
        enabled: true,
        kind: "ambient",
        intensity: lighting.ambientIntensity ?? LEGACY_AMBIENT_INTENSITY,
        color: "#ffffff",
      },
      key: {
        enabled: true,
        intensity: lighting.dirIntensity ?? LEGACY_KEY_INTENSITY,
        color: "#ffffff",
        position: DEFAULT_KEY_LIGHT_POSITION,
        target: [...DEFAULT_DIR_TARGET],
        shadowIntensity: DEFAULT_DIR_SHADOW_INTENSITY,
        shadowBlurSamples: DEFAULT_DIR_SHADOW_BLUR_SAMPLES,
      },
      fill: {
        enabled: true,
        intensity: DEFAULT_FILL_LIGHT_INTENSITY,
        color: DEFAULT_FILL_LIGHT_COLOR,
        position: DEFAULT_FILL_LIGHT_POSITION,
      },
      studioEnvironmentIntensity: DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
      ceilingIntensityScale: lighting.ceilingIntensityScale ?? 1,
      transparentShadowMode: TRANSPARENT_SHADOW_MODES.LEGACY,
      postProcessing: normalizePostProcessing(DEFAULT_POST_PROCESSING),
    };
  }

  return {
    profile,
    exposure: lighting.exposure ?? RENDERER_EXPOSURE,
    shadowsEnabled: lighting.shadowEnabled !== false,
    ambient: {
      enabled: lighting.ambientEnabled !== false,
      kind: "hemisphere",
      intensity: lighting.ambientIntensity ?? DEFAULT_AMBIENT_INTENSITY,
      color: lighting.ambientSkyColor ?? DEFAULT_AMBIENT_SKY_COLOR,
      groundColor: lighting.ambientGroundColor ?? DEFAULT_AMBIENT_GROUND_COLOR,
    },
    key: {
      enabled: lighting.dirEnabled !== false,
      intensity: lighting.dirIntensity ?? DEFAULT_DIR_INTENSITY,
      color: lighting.dirColor ?? DEFAULT_KEY_LIGHT_COLOR,
      position: lighting.dirPosition ?? DEFAULT_KEY_LIGHT_POSITION,
      target: lighting.dirTarget,
      shadowIntensity: lighting.dirShadowIntensity,
      shadowBlurSamples: lighting.dirShadowBlurSamples,
    },
    fill: {
      enabled: lighting.fillEnabled !== false,
      intensity: lighting.fillIntensity ?? DEFAULT_FILL_LIGHT_INTENSITY,
      color: lighting.fillColor ?? DEFAULT_FILL_LIGHT_COLOR,
      position: lighting.fillPosition ?? DEFAULT_FILL_LIGHT_POSITION,
    },
    studioEnvironmentIntensity: lighting.studioEnvironmentIntensity ?? DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
    ceilingIntensityScale: lighting.ceilingIntensityScale ?? 1,
    transparentShadowMode: lighting.transparentShadowMode,
    postProcessing: lighting.postProcessing,
  };
}
