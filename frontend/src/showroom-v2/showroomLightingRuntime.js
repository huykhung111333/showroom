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

const LEGACY_AMBIENT_INTENSITY = 0.8;
const LEGACY_KEY_INTENSITY = 1.2;
const LEGACY_EXPOSURE = 1;

export function createStudioLightingConfig(lightingConfig) {
  const lighting = lightingConfig && typeof lightingConfig === "object" ? lightingConfig : {};
  return {
    ...lighting,
    renderProfile: MODERN_LIGHTING_PROFILE,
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
  };
}

export function normalizeLightingProfile(value) {
  return value === MODERN_LIGHTING_PROFILE ? MODERN_LIGHTING_PROFILE : LEGACY_LIGHTING_PROFILE;
}

export function resolveShowroomLightingRuntime(lightingConfig) {
  const lighting = lightingConfig && typeof lightingConfig === "object" ? lightingConfig : {};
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
      },
      fill: {
        enabled: true,
        intensity: DEFAULT_FILL_LIGHT_INTENSITY,
        color: DEFAULT_FILL_LIGHT_COLOR,
        position: DEFAULT_FILL_LIGHT_POSITION,
      },
      studioEnvironmentIntensity: DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
      ceilingIntensityScale: lighting.ceilingIntensityScale ?? 1,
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
    },
    fill: {
      enabled: lighting.fillEnabled !== false,
      intensity: lighting.fillIntensity ?? DEFAULT_FILL_LIGHT_INTENSITY,
      color: lighting.fillColor ?? DEFAULT_FILL_LIGHT_COLOR,
      position: lighting.fillPosition ?? DEFAULT_FILL_LIGHT_POSITION,
    },
    studioEnvironmentIntensity: lighting.studioEnvironmentIntensity ?? DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
    ceilingIntensityScale: lighting.ceilingIntensityScale ?? 1,
  };
}
