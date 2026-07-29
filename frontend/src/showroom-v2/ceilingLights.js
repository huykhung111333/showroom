export const CEILING_LIGHT_TYPES = Object.freeze({
  PANEL: "panel",
  SPOT: "spot",
});

export const MAX_CEILING_LIGHTS = 12;
export const MAX_SHADOW_SPOTLIGHTS = 2;
export const DEFAULT_CEILING_HEIGHT = 3.85;

const PANEL_DEFAULTS = Object.freeze({
  type: CEILING_LIGHT_TYPES.PANEL,
  label: "Ceiling panel",
  enabled: true,
  position: [0, DEFAULT_CEILING_HEIGHT, 0],
  color: "#ffffff",
  intensity: 3,
  visibleInViewer: false,
  width: 2,
  height: 1,
  rotation: [-Math.PI / 2, 0, 0],
});

const SPOT_DEFAULTS = Object.freeze({
  type: CEILING_LIGHT_TYPES.SPOT,
  label: "Ceiling spotlight",
  enabled: true,
  position: [0, DEFAULT_CEILING_HEIGHT, 0],
  color: "#ffffff",
  intensity: 6,
  visibleInViewer: false,
  target: [0, 0, 0],
  angle: 0.55,
  penumbra: 0.45,
  distance: 12,
  castShadow: false,
});

export function ceilingHeightFromRoom(roomConfig) {
  const height = Number(roomConfig?.height);
  return Number.isFinite(height) && height > 0.2 ? Math.max(0.1, height - 0.05) : DEFAULT_CEILING_HEIGHT;
}

export function createCeilingLight(type = CEILING_LIGHT_TYPES.PANEL, options = {}) {
  const normalizedType = type === CEILING_LIGHT_TYPES.SPOT ? CEILING_LIGHT_TYPES.SPOT : CEILING_LIGHT_TYPES.PANEL;
  const defaults = normalizedType === CEILING_LIGHT_TYPES.SPOT ? SPOT_DEFAULTS : PANEL_DEFAULTS;
  const ceilingY = ceilingHeightFromRoom(options.roomConfig);
  return normalizeCeilingLight({
    ...defaults,
    id: options.id ?? makeLightId(),
    position: [0, ceilingY, 0],
    ...(options.patch ?? {}),
  });
}

export function normalizeCeilingLights(lights) {
  return (Array.isArray(lights) ? lights : [])
    .map((light, index) => normalizeCeilingLight(light, index));
}

export function selectRenderableCeilingLights(
  lights,
  { maxLights = MAX_CEILING_LIGHTS, maxShadowSpotlights = MAX_SHADOW_SPOTLIGHTS } = {},
) {
  let shadowCount = 0;
  return normalizeCeilingLights(lights)
    .slice(0, Math.max(0, maxLights))
    .map((light) => {
      if (light.type !== CEILING_LIGHT_TYPES.SPOT || !light.castShadow) return light;
      shadowCount += 1;
      return shadowCount <= maxShadowSpotlights ? light : { ...light, castShadow: false };
    });
}

export function applyCeilingLightShadowBudget(
  lights,
  maxShadowSpotlights = MAX_SHADOW_SPOTLIGHTS,
) {
  return selectRenderableCeilingLights(lights, {
    maxLights: Number.MAX_SAFE_INTEGER,
    maxShadowSpotlights,
  });
}

export function normalizeCeilingLight(light, index = 0) {
  const source = light && typeof light === "object" ? light : {};
  const type = source.type === CEILING_LIGHT_TYPES.SPOT ? CEILING_LIGHT_TYPES.SPOT : CEILING_LIGHT_TYPES.PANEL;
  const defaults = type === CEILING_LIGHT_TYPES.SPOT ? SPOT_DEFAULTS : PANEL_DEFAULTS;
  const labelFallback = type === CEILING_LIGHT_TYPES.SPOT ? "Ceiling spotlight" : "Ceiling panel";
  const normalized = {
    ...defaults,
    ...source,
    id: typeof source.id === "string" && source.id.trim() ? source.id : `light-${index + 1}`,
    type,
    label: typeof source.label === "string" && source.label.trim() ? source.label : labelFallback,
    enabled: source.enabled !== false,
    visibleInViewer: false,
    position: sanitizeVec3(source.position, defaults.position),
    color: sanitizeColor(source.color, defaults.color),
    intensity: clampNumber(source.intensity, 0, 20, defaults.intensity),
  };

  if (type === CEILING_LIGHT_TYPES.SPOT) {
    normalized.target = sanitizeVec3(source.target, defaults.target);
    normalized.angle = clampNumber(source.angle, 0.1, 1.2, defaults.angle);
    normalized.penumbra = clampNumber(source.penumbra, 0, 1, defaults.penumbra);
    normalized.distance = clampNumber(source.distance, 0, 50, defaults.distance);
    normalized.castShadow = source.castShadow === true;
    delete normalized.width;
    delete normalized.height;
    delete normalized.rotation;
  } else {
    normalized.width = clampNumber(source.width, 0.1, 8, defaults.width);
    normalized.height = clampNumber(source.height, 0.1, 8, defaults.height);
    normalized.rotation = sanitizeVec3(source.rotation, defaults.rotation);
    delete normalized.target;
    delete normalized.angle;
    delete normalized.penumbra;
    delete normalized.distance;
    delete normalized.castShadow;
  }

  return normalized;
}

export function updateCeilingLight(lights, lightId, patch) {
  return normalizeCeilingLights(lights).map((light) => (
    light.id === lightId ? normalizeCeilingLight({ ...light, ...(patch ?? {}) }) : light
  ));
}

export function removeCeilingLight(lights, lightId) {
  return normalizeCeilingLights(lights).filter((light) => light.id !== lightId);
}

export function attachCeilingLightToCeiling(light, roomConfig) {
  const normalized = normalizeCeilingLight(light);
  return normalizeCeilingLight({
    ...normalized,
    position: [normalized.position[0], ceilingHeightFromRoom(roomConfig), normalized.position[2]],
  });
}

export function targetFromBounds(bounds, fallback = [0, 0, 0]) {
  if (bounds?.center) return sanitizeVec3(bounds.center, fallback);
  return sanitizeVec3(fallback, [0, 0, 0]);
}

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

export function makeLightId() {
  if (globalThis.crypto?.randomUUID) return `light-${globalThis.crypto.randomUUID()}`;
  return `light-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function duplicateCeilingLight(lights, lightId) {
  const normalized = normalizeCeilingLights(lights);
  if (normalized.length >= MAX_CEILING_LIGHTS) return normalized;
  const source = normalized.find((l) => l.id === lightId);
  if (!source) return normalized;
  const dupe = normalizeCeilingLight({
    ...source,
    id: makeLightId(),
    label: `${source.label} copy`,
    position: [source.position[0] + 0.5, source.position[1], source.position[2] + 0.5],
  });
  return [...normalized, dupe];
}

export function autoDistributeCeilingLights(count, type, roomConfig) {
  const safeCount = Math.max(1, Math.min(MAX_CEILING_LIGHTS, Math.round(count)));
  const width = Number(roomConfig?.width);
  const depth = Number(roomConfig?.depth);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(depth) || depth <= 0) {
    return [];
  }
  const ceilingY = ceilingHeightFromRoom(roomConfig);
  const cols = Math.ceil(Math.sqrt(safeCount));
  const rows = Math.ceil(safeCount / cols);
  const insetX = width * 0.1;
  const insetZ = depth * 0.1;
  const minX = -width / 2 + insetX;
  const maxX = width / 2 - insetX;
  const minZ = -depth / 2 + insetZ;
  const maxZ = depth / 2 - insetZ;
  const labelBase = type === CEILING_LIGHT_TYPES.SPOT ? "Spotlight" : "Panel";
  const lights = [];
  let placed = 0;
  for (let row = 0; row < rows && placed < safeCount; row++) {
    for (let col = 0; col < cols && placed < safeCount; col++) {
      const x = cols === 1 ? 0 : minX + ((maxX - minX) * col) / (cols - 1);
      const z = rows === 1 ? 0 : minZ + ((maxZ - minZ) * row) / (rows - 1);
      lights.push(createCeilingLight(type, {
        roomConfig,
        patch: {
          position: [x, ceilingY, z],
          label: `${labelBase} ${placed + 1}`,
          ...(type === CEILING_LIGHT_TYPES.SPOT ? { target: [0, 0, 0] } : {}),
        },
      }));
      placed++;
    }
  }
  return lights;
}

export function kelvinToHex(kelvin) {
  const temp = Math.max(1000, Math.min(12000, kelvin)) / 100;
  let r, g, b;
  if (temp <= 66) {
    r = 255;
    g = Math.max(0, Math.min(255, Math.round(99.4708025861 * Math.log(temp) - 161.1195681661)));
    b = temp <= 19 ? 0 : Math.max(0, Math.min(255, Math.round(138.5177312231 * Math.log(temp - 10) - 305.0447927307)));
  } else {
    r = Math.max(0, Math.min(255, Math.round(329.698727446 * Math.pow(temp - 60, -0.1332047592))));
    g = Math.max(0, Math.min(255, Math.round(288.1221695283 * Math.pow(temp - 60, -0.0755148492))));
    b = 255;
  }
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}
