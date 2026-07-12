import { normalizeFocus } from "../canvas/hotspotSchema.js";

export const ENVIRONMENT_PRESETS = [
  { value: "", label: "None" },
  { value: "studio", label: "Studio" },
  { value: "sunset", label: "Sunset" },
  { value: "dawn", label: "Dawn" },
  { value: "night", label: "Night" },
  { value: "forest", label: "Forest" },
  { value: "apartment", label: "Apartment" },
  { value: "lobby", label: "Lobby" },
  { value: "warehouse", label: "Warehouse" },
  { value: "city", label: "City" },
];

export const VIEW_MODES = [
  { value: "orbit", label: "Orbit" },
  { value: "showcase", label: "Showcase" },
];

export function normalizePositiveNumber(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

export function resolveZoomLimits(cameraConfig) {
  const minDistance = normalizePositiveNumber(cameraConfig?.minDistance, 0.5);
  const maxDistance = Math.max(
    minDistance + 0.1,
    normalizePositiveNumber(cameraConfig?.maxDistance, 50),
  );
  return { minDistance, maxDistance };
}

export function cloneViewerDefaults(config) {
  return {
    viewMode: normalizeViewMode(config?.viewMode),
    floorConfig: cloneObject(config?.floorConfig),
    lightingConfig: cloneObject(config?.lightingConfig),
    environmentConfig: cloneObject(config?.environmentConfig),
    activeColorId: config?.defaultColorId ?? config?.colors?.[0]?.id ?? null,
    activeMaterialId: config?.defaultMaterialId ?? config?.materials?.[0]?.id ?? null,
    hotspotsVisible: true,
  };
}

export function normalizeViewMode(value) {
  return VIEW_MODES.some((mode) => mode.value === value) ? value : "orbit";
}

export function getTourSteps(config) {
  const steps = Array.isArray(config?.tour?.steps)
    ? config.tour.steps
    : Array.isArray(config?.tourSteps)
      ? config.tourSteps
      : [];

  return [...steps].sort((left, right) => {
    const leftOrder = Number.isFinite(left?.order) ? left.order : 0;
    const rightOrder = Number.isFinite(right?.order) ? right.order : 0;
    return leftOrder - rightOrder;
  });
}

export function getHotspotPosition(hotspot) {
  return hotspot?.marker?.position ?? hotspot?.markerPosition ?? hotspot?.position ?? null;
}

export function normalizeFocusTarget(entry, hotspots = []) {
  if (entry?.focus?.enabled === false) return null;
  const hotspot = entry?.hotspotId
    ? hotspots.find((candidate) => candidate.id === entry.hotspotId || candidate.localId === entry.hotspotId)
    : null;
  const source = entry?.cameraPosition || entry?.focus ? entry : hotspot ?? entry;
  if (!source) return null;

  // When resolving from a hotspot - either the entry itself (direct click)
  // or one looked up via hotspotId - route the final fallback through the
  // same canonical normalizeFocus the admin editor's preview uses
  // (hotspotSchema.js), instead of a second hand-rolled default chain that
  // could drift from it. Pure tour-step entries have no hotspot, so this
  // stays null and the existing tour-step fields below are used as-is.
  const resolvedHotspot = hotspot ?? (source?.marker || source?.markerPosition || source?.action ? source : null);
  const canonicalFocus = resolvedHotspot ? normalizeFocus(resolvedHotspot.focus ?? {}, resolvedHotspot) : null;

  const cameraPosition = source.focus?.cameraPosition ?? source.cameraPosition ?? canonicalFocus?.cameraPosition;
  const cameraTarget =
    source.focus?.cameraTarget ??
    source.focus?.target ??
    source.cameraTarget ??
    source.target ??
    canonicalFocus?.target ??
    getHotspotPosition(hotspot);

  if (!isVector3(cameraPosition) || !isVector3(cameraTarget)) return null;

  return {
    cameraPosition,
    cameraTarget,
    transitionPreset: source.focus?.transitionPreset ?? source.transitionPreset ?? canonicalFocus?.transitionPreset ?? "smooth_orbit",
    easingId: source.focus?.easingId ?? source.easingId ?? canonicalFocus?.easingId ?? "smooth",
    durationMs: source.focus?.durationMs ?? source.durationMs ?? canonicalFocus?.durationMs ?? 1200,
  };
}

export function resolveHotspotAction(hotspot) {
  const action = hotspot?.action;
  if (!action || typeof action !== "object") {
    return { type: "info" };
  }
  return { type: action.type ?? "info", ...action };
}

function isVector3(value) {
  return Array.isArray(value) && value.length === 3 && value.every((entry) => Number.isFinite(Number(entry)));
}

function cloneObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return { ...value };
}
