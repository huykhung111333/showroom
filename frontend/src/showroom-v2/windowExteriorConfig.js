export const EXTERIOR_PRESETS = Object.freeze([
  Object.freeze({ id: "city", labelKey: "city" }),
  Object.freeze({ id: "garden", labelKey: "garden" }),
  Object.freeze({ id: "coast", labelKey: "coast" }),
]);

export const EXTERIOR_TIMES_OF_DAY = Object.freeze([
  Object.freeze({ id: "dawn", labelKey: "dawn" }),
  Object.freeze({ id: "day", labelKey: "day" }),
  Object.freeze({ id: "dusk", labelKey: "dusk" }),
  Object.freeze({ id: "night", labelKey: "night" }),
]);

export const EXTERIOR_MOTION_MODES = Object.freeze([
  Object.freeze({ id: "still", labelKey: "still" }),
  Object.freeze({ id: "subtle", labelKey: "subtle" }),
  Object.freeze({ id: "lively", labelKey: "lively" }),
]);

export const DEFAULT_EXTERIOR_CONFIG = Object.freeze({
  enabled: false,
  preset: "city",
  timeOfDay: "day",
  rotation: 0,
  horizon: 0,
  motion: "still",
  motionSpeed: 0.35,
});

const PRESET_IDS = new Set(EXTERIOR_PRESETS.map((preset) => preset.id));
const TIME_IDS = new Set(EXTERIOR_TIMES_OF_DAY.map((time) => time.id));
const MOTION_IDS = new Set(EXTERIOR_MOTION_MODES.map((motion) => motion.id));

function clamp(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

export function normalizeExteriorConfig(config) {
  const source = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  return {
    enabled: source.enabled === true,
    preset: PRESET_IDS.has(source.preset) ? source.preset : DEFAULT_EXTERIOR_CONFIG.preset,
    timeOfDay: TIME_IDS.has(source.timeOfDay) ? source.timeOfDay : DEFAULT_EXTERIOR_CONFIG.timeOfDay,
    rotation: clamp(source.rotation, -180, 180, DEFAULT_EXTERIOR_CONFIG.rotation),
    horizon: clamp(source.horizon, -2, 2, DEFAULT_EXTERIOR_CONFIG.horizon),
    motion: MOTION_IDS.has(source.motion) ? source.motion : DEFAULT_EXTERIOR_CONFIG.motion,
    motionSpeed: clamp(source.motionSpeed, 0, 1, DEFAULT_EXTERIOR_CONFIG.motionSpeed),
  };
}

const TIME_VISUALS = Object.freeze({
  dawn: Object.freeze({ sky: "#7ea4d4", horizon: "#d59b80", sun: [35, 12, -45], cloudOpacity: 0.32 }),
  day: Object.freeze({ sky: "#78b4e7", horizon: "#d8edf8", sun: [40, 55, -30], cloudOpacity: 0.24 }),
  dusk: Object.freeze({ sky: "#526896", horizon: "#df8d73", sun: [-42, 10, -35], cloudOpacity: 0.36 }),
  night: Object.freeze({ sky: "#111b36", horizon: "#354b70", sun: [-12, -18, -40], cloudOpacity: 0.12 }),
});

const PRESET_VISUALS = Object.freeze({
  city: Object.freeze({ foreground: "#31475b", background: "#5e7f9b", accent: "#f3c471" }),
  garden: Object.freeze({ foreground: "#264b3d", background: "#527a5e", accent: "#8ecf85" }),
  coast: Object.freeze({ foreground: "#2e5d78", background: "#75a8be", accent: "#b9dbe0" }),
});

export function resolveExteriorVisuals(config) {
  const normalized = normalizeExteriorConfig(config);
  return {
    ...normalized,
    ...TIME_VISUALS[normalized.timeOfDay],
    ...PRESET_VISUALS[normalized.preset],
  };
}
