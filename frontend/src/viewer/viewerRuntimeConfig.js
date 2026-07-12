import { normalizeViewMode } from "./viewerConfig.js";

export function buildViewerRuntimeConfig(sourceConfig, options = {}) {
  const source = sourceConfig && typeof sourceConfig === "object" ? sourceConfig : {};
  const modelUrl = source.modelUrl ?? options.modelUrl ?? null;

  return {
    ...cloneJson(source),
    id: source.id ?? options.id ?? "preview",
    name: source.name ?? options.name ?? "Product Preview",
    description: source.description ?? "",
    modelUrl,
    thumbnailUrl: source.thumbnailUrl ?? null,
    modelAsset: cloneJson(source.modelAsset ?? null),
    modelAssetId: source.modelAssetId ?? null,
    thumbnailAssetId: source.thumbnailAssetId ?? null,
    viewMode: normalizeViewMode(source.viewMode),
    environmentConfig: cloneConfigObject(source.environmentConfig),
    floorConfig: cloneConfigObject(source.floorConfig),
    lightingConfig: cloneConfigObject(source.lightingConfig),
    cameraConfig: cloneConfigObject(source.cameraConfig),
    introConfig: cloneConfigObject(source.introConfig),
    productInfo: cloneConfigObject(source.productInfo) ?? {},
    gallery: cloneArray(source.gallery),
    hotspots: cloneArray(source.hotspots),
    hotspotNavigation: cloneConfigObject(source.hotspotNavigation),
    tour: cloneConfigObject(source.tour) ?? { enabled: false, autoPlay: false, loopMode: "none", steps: [] },
    colors: cloneArray(source.colors),
    materials: cloneArray(source.materials),
    defaultColorId: source.defaultColorId ?? null,
    defaultMaterialId: source.defaultMaterialId ?? null,
  };
}

export function createViewerInitialState(config) {
  return {
    viewMode: normalizeViewMode(config?.viewMode),
    floorConfig: cloneConfigObject(config?.floorConfig),
    lightingConfig: cloneConfigObject(config?.lightingConfig),
    environmentConfig: cloneConfigObject(config?.environmentConfig),
    cameraConfig: cloneConfigObject(config?.cameraConfig),
    introConfig: cloneConfigObject(config?.introConfig),
    activeColorId: config?.defaultColorId ?? config?.colors?.[0]?.id ?? null,
    activeMaterialId: config?.defaultMaterialId ?? config?.materials?.[0]?.id ?? null,
    hotspotsVisible: true,
    hiddenLayers: [],
  };
}

function cloneArray(value) {
  return Array.isArray(value) ? cloneJson(value) : [];
}

function cloneConfigObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return cloneJson(value);
}

function cloneJson(value) {
  if (value == null) return value;
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}
