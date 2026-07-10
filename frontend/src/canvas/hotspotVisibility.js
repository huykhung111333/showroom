// Pure evaluation of hotspot.visibilityRule for the viewer.
//
// "distance" mode is data-model-complete here (mode + maxDistance both
// round-trip) but always renders visible — the live camera-distance opacity
// fade is T4.2's job (HotspotPin needs per-frame camera access for that
// without causing React re-renders every frame; building it here would
// duplicate that work ahead of time).

const VISIBILITY_MODES = ["always", "variant", "tour_step", "distance"];

export function isHotspotVisible(hotspot, context = {}) {
  const rule = normalizeRule(hotspot?.visibilityRule);
  switch (rule.mode) {
    case "variant":
      return isVariantVisible(rule, context);
    case "tour_step":
      return isTourStepVisible(rule, context);
    case "distance":
      return true;
    default:
      return true;
  }
}

function isVariantVisible(rule, context) {
  if (!rule.variantColorId && !rule.variantMaterialId) return true;
  const colorMatches = Boolean(rule.variantColorId) && rule.variantColorId === context.activeColorId;
  const materialMatches = Boolean(rule.variantMaterialId) && rule.variantMaterialId === context.activeMaterialId;
  return colorMatches || materialMatches;
}

function isTourStepVisible(rule, context) {
  if (!rule.tourStepId) return true;
  return Boolean(context.activeTourStepId) && context.activeTourStepId === rule.tourStepId;
}

function normalizeRule(rule) {
  if (typeof rule === "string") {
    return { mode: pick(rule, "always"), variantColorId: null, variantMaterialId: null, tourStepId: null, maxDistance: 0 };
  }
  const source = isObject(rule) ? rule : {};
  return {
    mode: pick(source.mode, "always"),
    variantColorId: typeof source.variantColorId === "string" ? source.variantColorId : null,
    variantMaterialId: typeof source.variantMaterialId === "string" ? source.variantMaterialId : null,
    tourStepId: typeof source.tourStepId === "string" ? source.tourStepId : null,
    maxDistance: Number.isFinite(Number(source.maxDistance)) && Number(source.maxDistance) >= 0 ? Number(source.maxDistance) : 0,
  };
}

function pick(value, fallback) {
  return VISIBILITY_MODES.includes(value) ? value : fallback;
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
