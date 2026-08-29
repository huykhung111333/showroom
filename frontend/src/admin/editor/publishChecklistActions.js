const ACTION_BY_FIELD = {
  modelAssetId: { mode: "asset", inspectorTab: "product", focusTarget: "model" },
  name: { mode: null, inspectorTab: "product", focusTarget: "name" },
  slug: { mode: null, inspectorTab: "product", focusTarget: "slug" },
  thumbnailAssetId: { mode: "gallery", inspectorTab: "publish", focusTarget: "media" },
  gallery: { mode: "gallery", inspectorTab: "publish", focusTarget: "media" },
  hotspots: { mode: "hotspot", inspectorTab: "selection", focusTarget: "annotations" },
  colors: { mode: "variants", inspectorTab: "product", focusTarget: "variants" },
  materials: { mode: "variants", inspectorTab: "product", focusTarget: "variants" },
  environmentConfig: { mode: "settings", inspectorTab: "product", focusTarget: "appearance" },
  floorConfig: { mode: "settings", inspectorTab: "product", focusTarget: "appearance" },
  lightingConfig: { mode: "settings", inspectorTab: "product", focusTarget: "appearance" },
  cameraConfig: { mode: "settings", inspectorTab: "product", focusTarget: "appearance" },
  introConfig: { mode: "intro", inspectorTab: "product", focusTarget: "presentation" },
};

export function resolveChecklistAction(issue) {
  if (!issue || typeof issue !== "object") return null;
  return ACTION_BY_FIELD[issue.field] ?? null;
}
