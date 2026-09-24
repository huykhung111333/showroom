import { normalizeFocus } from "../canvas/hotspotSchema.js";
import {
  normalizeProductViewMode,
  PRODUCT_VIEW_MODE_IDS,
} from "../../../shared/productViewModes.js";

export const VIEW_MODES = PRODUCT_VIEW_MODE_IDS.map((value) => ({
  value,
  label: value === "orbit" ? "Orbit" : "Showcase",
}));

export function normalizePositiveNumber(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

export function resolveZoomLimits(cameraConfig, frame) {
  const minDistance = normalizePositiveNumber(cameraConfig?.minDistance, 0.5);
  const configuredMaxDistance = resolveZoomOutMode(cameraConfig) === "manual"
    ? normalizePositiveNumber(cameraConfig?.maxDistance, 50)
    : resolveAutomaticZoomOutDistance(frame);
  const maxDistance = Math.max(minDistance + 0.1, configuredMaxDistance);
  return { minDistance, maxDistance };
}

export function resolveZoomOutMode(cameraConfig) {
  if (cameraConfig?.zoomOutMode === "auto") return "auto";
  if (cameraConfig?.zoomOutMode === "manual") return "manual";
  return Number.isFinite(Number(cameraConfig?.maxDistance)) && Number(cameraConfig.maxDistance) > 0
    ? "manual"
    : "auto";
}

export function resolveAutomaticZoomOutDistance(frame) {
  const size = Array.isArray(frame?.size) && frame.size.length === 3
    ? frame.size.map(Number)
    : null;
  if (!size || size.some((value) => !Number.isFinite(value) || value <= 0)) return 8;

  const radius = Math.hypot(...size) / 2;
  return Number(Math.max(5, Math.min(12, radius * 5)).toFixed(2));
}

export function cloneViewerDefaults(config) {
  return {
    viewMode: normalizeViewMode(config?.viewMode),
    floorConfig: cloneObject(config?.floorConfig),
    lightingConfig: cloneObject(config?.lightingConfig),
    environmentConfig: cloneObject(config?.environmentConfig),
    backgroundConfig: cloneObject(config?.backgroundConfig),
    activeColorId: config?.defaultColorId ?? config?.colors?.[0]?.id ?? null,
    activeMaterialId: config?.defaultMaterialId ?? config?.materials?.[0]?.id ?? null,
    hotspotsVisible: true,
  };
}

export function normalizeViewMode(value) {
  return normalizeProductViewMode(value);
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
