import { normalizeViewMode } from "./viewerConfig.js";
import { normalizeProductLightingConfig } from "../canvas/productLighting.js";

export function buildViewerRuntimeConfig(sourceConfig, options = {}) {
  const source = sourceConfig && typeof sourceConfig === "object" ? sourceConfig : {};
  const modelUrl = source.modelUrl ?? options.modelUrl ?? null;
  const viewMode = normalizeViewMode(source.viewMode);
  const lightingConfig = resolveViewerLightingConfig(viewMode, source.lightingConfig);
  const sourceWithoutRoomSkin = cloneJson(source);
  delete sourceWithoutRoomSkin.roomSkinId;

  return {
    ...sourceWithoutRoomSkin,
    id: source.id ?? options.id ?? "preview",
    name: source.name ?? options.name ?? "Product Preview",
    description: source.description ?? "",
    modelUrl,
    thumbnailUrl: source.thumbnailUrl ?? null,
    modelAsset: cloneJson(source.modelAsset ?? null),
    modelAssetId: source.modelAssetId ?? null,
    thumbnailAssetId: source.thumbnailAssetId ?? null,
    viewMode,
    environmentConfig: cloneConfigObject(source.environmentConfig),
    backgroundConfig: cloneConfigObject(source.backgroundConfig),
    floorConfig: cloneConfigObject(source.floorConfig),
    lightingConfig,
    experienceConfig: cloneConfigObject(source.experienceConfig),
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
  const viewMode = normalizeViewMode(config?.viewMode);
  const lightingConfig = resolveViewerLightingConfig(viewMode, config?.lightingConfig);
  return {
    viewMode,
    floorConfig: cloneConfigObject(config?.floorConfig),
    lightingConfig,
    experienceConfig: cloneConfigObject(config?.experienceConfig),
    environmentConfig: cloneConfigObject(config?.environmentConfig),
    backgroundConfig: cloneConfigObject(config?.backgroundConfig),
    cameraConfig: cloneConfigObject(config?.cameraConfig),
    introConfig: cloneConfigObject(config?.introConfig),
    activeColorId: config?.defaultColorId ?? config?.colors?.[0]?.id ?? null,
    activeMaterialId: config?.defaultMaterialId ?? config?.materials?.[0]?.id ?? null,
    hotspotsVisible: true,
    hiddenLayers: [],
  };
}

function resolveViewerLightingConfig(viewMode, lightingConfig) {
  const lighting = normalizeProductLightingConfig(lightingConfig);
  // Legacy snapshots could pair Showcase with Daylight before the editor and
  // server enforced the Orbit-only invariant. Visitors get a coherent Studio
  // presentation rather than a daylight rig without its physical room.
  return viewMode === "showcase" && lighting.presentation === "daylight"
    ? normalizeProductLightingConfig({ presentation: "studio" })
    : lighting;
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
