// Pure, framework-free normalization of any legacy or partial hotspot into the
// canonical schema v2 (see docs/DECISIONS.md). Every read site should route through
// this so defaults live in one place and legacy shapes keep working. No `three`
// import on purpose — this must stay trivially unit-testable.

const SHAPES = ["dot", "numbered", "icon", "label"];
const ICONS = ["info", "plus", "arrow", "price"];
const SIZES = ["s", "m", "l"];
const IDLE_ANIMATIONS = ["pulse", "none", "ring"];
const TRANSITION_PRESETS = ["smooth_orbit", "dolly_in", "fly_in", "cut"];
const EASING_IDS = ["linear", "smooth", "ease_out", "back"];
const ACTION_TYPES = ["show_panel", "show_callout", "open_url", "play_tour_step", "toggle_variant", "none"];
const MEDIA_TYPES = ["none", "image", "video"];
const VISIBILITY_MODES = ["always", "variant", "tour_step", "distance"];
const ANCHOR_MODES = ["surface", "floor"];

const DURATION_MIN = 300;
const DURATION_MAX = 4000;
const DEFAULT_DURATION = 1200;

const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const HOTSPOT_SCHEMA_ENUMS = Object.freeze({
  SHAPES,
  ICONS,
  SIZES,
  IDLE_ANIMATIONS,
  TRANSITION_PRESETS,
  EASING_IDS,
  ACTION_TYPES,
  MEDIA_TYPES,
  VISIBILITY_MODES,
});

export function normalizeHotspot(raw) {
  const hotspot = isObject(raw) ? raw : {};
  const marker = isObject(hotspot.marker) ? hotspot.marker : {};
  const focus = isObject(hotspot.focus) ? hotspot.focus : {};
  const action = isObject(hotspot.action) ? hotspot.action : {};

  return {
    localId: hotspot.localId ?? null,
    id: hotspot.id ?? null,
    title: typeof hotspot.title === "string" ? hotspot.title : "",
    description: typeof hotspot.description === "string" ? hotspot.description : "",
    marker: normalizeMarker(marker, hotspot),
    focus: normalizeFocus(focus, hotspot),
    action: normalizeAction(action, hotspot),
    layerId: typeof hotspot.layerId === "string" ? hotspot.layerId : null,
    visibilityRule: normalizeVisibilityRule(hotspot.visibilityRule),
  };
}

function normalizeMarker(marker, hotspot) {
  const anchor = marker.anchor ?? hotspot.anchor ?? null;
  const position = vec3(marker.position ?? hotspot.markerPosition ?? hotspot.position, [0, 0, 0]);
  const normal = vec3(marker.normal ?? hotspot.normal, [0, 1, 0]);
  return {
    anchor,
    position,
    normal,
    anchorMode: resolveAnchorMode(marker.anchorMode, anchor),
    objectName: typeof marker.objectName === "string" ? marker.objectName : null,
    materialName: typeof marker.materialName === "string" ? marker.materialName : null,
    style: normalizeStyle(isObject(marker.style) ? marker.style : {}, hotspot.iconType),
  };
}

function normalizeStyle(style, legacyIconType) {
  const shape = resolveShape(style.shape, legacyIconType);
  return {
    shape,
    icon: resolveIcon(style.icon, legacyIconType, shape),
    color: HEX_PATTERN.test(style.color) ? style.color : null,
    size: pick(style.size, SIZES, "m"),
    idleAnimation: pick(style.idleAnimation, IDLE_ANIMATIONS, "pulse"),
    labelText: typeof style.labelText === "string" ? style.labelText : null,
    alwaysShowLabel: style.alwaysShowLabel === true,
  };
}

export function normalizeFocus(focus, hotspot = {}) {
  const position = vec3(focus.cameraPosition ?? hotspot.cameraPosition, [0, 1, 3]);
  const target = vec3(
    focus.target ?? hotspot.target ?? hotspot.marker?.position ?? hotspot.markerPosition,
    [0, 0, 0],
  );
  return {
    enabled: focus.enabled !== false,
    cameraPosition: position,
    target,
    transitionPreset: pick(focus.transitionPreset, TRANSITION_PRESETS, "smooth_orbit"),
    easingId: pick(focus.easingId, EASING_IDS, "smooth"),
    durationMs: resolveDuration(focus.durationMs),
    customized: focus.customized === true,
  };
}

function normalizeAction(action, hotspot) {
  const legacyType = hotspot.actionType === "show_text" ? "show_panel" : hotspot.actionType;
  const rawType = action.type === "show_text" ? "show_panel" : (action.type ?? legacyType);
  const media = isObject(action.media) ? action.media : {};
  return {
    type: pick(rawType, ACTION_TYPES, "show_panel"),
    url: typeof (action.url ?? hotspot.url) === "string" ? (action.url ?? hotspot.url) : "",
    variantColorId: typeof action.variantColorId === "string" ? action.variantColorId : null,
    variantMaterialId: typeof action.variantMaterialId === "string" ? action.variantMaterialId : null,
    tourStepId: typeof action.tourStepId === "string" ? action.tourStepId : null,
    media: {
      type: pick(media.type, MEDIA_TYPES, "none"),
      assetKey: typeof media.assetKey === "string" ? media.assetKey : "",
      alt: typeof media.alt === "string" ? media.alt : "",
    },
    richBody: typeof action.richBody === "string" ? action.richBody : null,
  };
}

function normalizeVisibilityRule(rule) {
  if (typeof rule === "string") {
    return { mode: pick(rule, VISIBILITY_MODES, "always"), variantColorId: null, variantMaterialId: null, tourStepId: null, maxDistance: 0 };
  }
  const source = isObject(rule) ? rule : {};
  const maxDistance = Number(source.maxDistance);
  return {
    mode: pick(source.mode, VISIBILITY_MODES, "always"),
    variantColorId: typeof source.variantColorId === "string" ? source.variantColorId : null,
    variantMaterialId: typeof source.variantMaterialId === "string" ? source.variantMaterialId : null,
    tourStepId: typeof source.tourStepId === "string" ? source.tourStepId : null,
    maxDistance: Number.isFinite(maxDistance) && maxDistance >= 0 ? maxDistance : 0,
  };
}

function resolveShape(shape, legacyIconType) {
  if (SHAPES.includes(shape)) return shape;
  if (ICONS.includes(legacyIconType)) return "icon";
  return "dot";
}

function resolveIcon(icon, legacyIconType, shape) {
  if (ICONS.includes(icon)) return icon;
  if (icon === null) return null;
  if (ICONS.includes(legacyIconType)) return legacyIconType;
  return shape === "icon" ? "info" : null;
}

function resolveAnchorMode(anchorMode, anchor) {
  if (ANCHOR_MODES.includes(anchorMode)) return anchorMode;
  if (anchor?.type === "floor") return "floor";
  return "surface";
}

function resolveDuration(value) {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric >= DURATION_MIN && numeric <= DURATION_MAX) return numeric;
  return DEFAULT_DURATION;
}

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function vec3(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3) return [...fallback];
  const next = value.map(Number);
  return next.every(Number.isFinite) ? next : [...fallback];
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
