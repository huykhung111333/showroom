export const LOCAL_LIGHT_TYPES = Object.freeze({
  POINT: "point",
});

export const MAX_LOCAL_LIGHTS = 8;

const POINT_DEFAULTS = Object.freeze({
  type: LOCAL_LIGHT_TYPES.POINT,
  label: "Point light",
  enabled: true,
  position: Object.freeze([0, 1.4, 0]),
  color: "#ffd7a3",
  intensity: 8,
  distance: 6,
  decay: 2,
  castShadow: false,
});

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function sanitizeVec3(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3) return [...fallback];
  return value.map((item, index) => {
    const number = Number(item);
    return Number.isFinite(number) ? number : fallback[index];
  });
}

function sanitizeColor(value, fallback) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

export function makeLocalLightId() {
  if (globalThis.crypto?.randomUUID) return `local-light-${globalThis.crypto.randomUUID()}`;
  return `local-light-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeLocalLight(light, index = 0) {
  const source = light && typeof light === "object" ? light : {};
  return {
    ...POINT_DEFAULTS,
    ...source,
    id: typeof source.id === "string" && source.id.trim() ? source.id : `local-light-${index + 1}`,
    type: LOCAL_LIGHT_TYPES.POINT,
    label: typeof source.label === "string" && source.label.trim() ? source.label : POINT_DEFAULTS.label,
    enabled: source.enabled !== false,
    position: sanitizeVec3(source.position, POINT_DEFAULTS.position),
    color: sanitizeColor(source.color, POINT_DEFAULTS.color),
    intensity: clampNumber(source.intensity, 0, 50, POINT_DEFAULTS.intensity),
    distance: clampNumber(source.distance, 0, 50, POINT_DEFAULTS.distance),
    decay: POINT_DEFAULTS.decay,
    castShadow: false,
  };
}

export function normalizeLocalLights(lights) {
  return (Array.isArray(lights) ? lights : []).map(normalizeLocalLight);
}

export function selectRenderableLocalLights(lights, maxLights = MAX_LOCAL_LIGHTS) {
  return normalizeLocalLights(lights).slice(0, Math.max(0, maxLights));
}

export function createLocalLight(type = LOCAL_LIGHT_TYPES.POINT, options = {}) {
  return normalizeLocalLight({
    ...POINT_DEFAULTS,
    type,
    id: options.id ?? makeLocalLightId(),
    position: options.position ?? POINT_DEFAULTS.position,
    ...(options.patch ?? {}),
  });
}

export function updateLocalLight(lights, lightId, patch) {
  return normalizeLocalLights(lights).map((light) => (
    light.id === lightId ? normalizeLocalLight({ ...light, ...(patch ?? {}) }) : light
  ));
}

export function removeLocalLight(lights, lightId) {
  return normalizeLocalLights(lights).filter((light) => light.id !== lightId);
}

export function duplicateLocalLight(lights, lightId, options = {}) {
  const normalized = normalizeLocalLights(lights);
  if (normalized.length >= MAX_LOCAL_LIGHTS) return normalized;
  const source = normalized.find((light) => light.id === lightId);
  if (!source) return normalized;
  return [
    ...normalized,
    normalizeLocalLight({
      ...source,
      id: options.id ?? makeLocalLightId(),
      label: `${source.label} copy`,
      position: [
        source.position[0] + 0.4,
        source.position[1],
        source.position[2] + 0.4,
      ],
    }),
  ];
}
