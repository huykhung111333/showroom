const PRESETS = [
  {
    id: "studio",
    roomConfig: {
      wallColor: "#f3f4f6",
      floorColor: "#ffffff",
      floorRoughness: 0.9,
      floorPattern: "solid",
      floorVisible: true,
      wallsVisible: true,
    },
    environmentConfig: {
      showBackground: false,
      intensity: 1,
      backgroundBlurriness: 0.35,
    },
    lightingConfig: {
      ambientEnabled: true,
      ambientIntensity: 0.45,
      dirEnabled: true,
      dirIntensity: 2.4,
      fillEnabled: true,
      fillIntensity: 0.8,
      exposure: 1,
      shadowEnabled: true,
    },
  },
  {
    id: "gallery",
    roomConfig: {
      wallColor: "#fafaf9",
      floorColor: "#e7e5e4",
      floorRoughness: 0.58,
      floorPattern: "solid",
      floorVisible: true,
      wallsVisible: true,
    },
    environmentConfig: {
      showBackground: false,
      intensity: 0.7,
      backgroundBlurriness: 0.5,
    },
    lightingConfig: {
      ambientEnabled: true,
      ambientIntensity: 0.56,
      dirEnabled: true,
      dirIntensity: 2.75,
      fillEnabled: true,
      fillIntensity: 0.65,
      exposure: 0.95,
      shadowEnabled: true,
    },
  },
  {
    id: "immersive",
    roomConfig: {
      wallColor: "#111827",
      floorColor: "#111827",
      floorRoughness: 0.42,
      floorPattern: "solid",
      floorVisible: true,
      wallsVisible: true,
    },
    environmentConfig: {
      showBackground: true,
      intensity: 0.45,
      backgroundBlurriness: 0.7,
    },
    lightingConfig: {
      ambientEnabled: true,
      ambientIntensity: 0.18,
      dirEnabled: true,
      dirIntensity: 1.75,
      fillEnabled: true,
      fillIntensity: 0.38,
      exposure: 1.1,
      shadowEnabled: true,
    },
  },
];

export const SHOWROOM_LOOK_PRESETS = Object.freeze(PRESETS.map((preset) => Object.freeze({
  ...preset,
  roomConfig: Object.freeze({ ...preset.roomConfig }),
  environmentConfig: Object.freeze({ ...preset.environmentConfig }),
  lightingConfig: Object.freeze({ ...preset.lightingConfig }),
})));

export function getShowroomLookPreset(id) {
  return SHOWROOM_LOOK_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function resolveActiveShowroomLookPreset(config) {
  return SHOWROOM_LOOK_PRESETS.find((preset) => matchesLookPreset(config, preset))?.id ?? null;
}

function matchesLookPreset(config, preset) {
  return matchesPatch(config?.roomConfig, preset.roomConfig)
    && matchesPatch(config?.environmentConfig, preset.environmentConfig)
    && matchesPatch(config?.lightingConfig, preset.lightingConfig);
}

function matchesPatch(value, patch) {
  return Object.entries(patch).every(([key, expected]) => value?.[key] === expected);
}
