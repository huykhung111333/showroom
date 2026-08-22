export const SHOWROOM_QUALITY_PREFERENCES = Object.freeze(["AUTO", "HIGH", "BALANCED", "CONSTRAINED"]);
export const SHOWROOM_QUALITY_STORAGE_KEY = "showroom.display-quality.v1";

const ASSET_TIERS = Object.freeze(["HIGH", "BALANCED", "CONSTRAINED"]);
const SAFE_KEY_SEGMENT = /^[A-Za-z0-9._-]+$/;

function isSafeRelativeAssetKey(value) {
  if (typeof value !== "string" || !value || value.startsWith("/") || value.includes("\\")) return false;
  const segments = value.split("/");
  return segments.every((segment) => segment && segment !== "." && segment !== ".." && SAFE_KEY_SEGMENT.test(segment));
}

function isPublicAssetUrl(value) {
  if (typeof value !== "string" || !value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeVariant(value) {
  if (!value || typeof value !== "object") return null;
  if (!value.assetId || !isSafeRelativeAssetKey(value.key) || !isPublicAssetUrl(value.publicUrl)) return null;
  if (!Number.isSafeInteger(value.sizeBytes) || value.sizeBytes < 0) return null;
  if (!Number.isSafeInteger(value.recipeVersion) || value.recipeVersion < 1) return null;
  return {
    assetId: String(value.assetId),
    key: value.key,
    publicUrl: value.publicUrl,
    sizeBytes: value.sizeBytes,
    recipeVersion: value.recipeVersion,
    ...(value.metrics && typeof value.metrics === "object" ? { metrics: { ...value.metrics } } : {}),
  };
}

function normalizeAsset(asset) {
  if (!asset || typeof asset !== "object" || !asset.qualityVariants) return asset;
  const qualityVariants = {};
  const candidates = Array.isArray(asset.qualityVariants)
    ? Object.fromEntries(asset.qualityVariants.map((variant) => [variant?.tier, variant]))
    : asset.qualityVariants;
  for (const tier of ASSET_TIERS.slice(1)) {
    const variant = normalizeVariant(candidates[tier]);
    if (variant) qualityVariants[tier] = variant;
  }
  return { ...asset, qualityVariants };
}

function normalizeManifest(manifest) {
  const activeRecipeVersion = manifest?.activeRecipeVersion ?? manifest?.recipeVersion;
  if (!manifest || typeof manifest !== "object" || !Number.isSafeInteger(activeRecipeVersion)) return undefined;
  const tiers = {};
  for (const tier of ASSET_TIERS) {
    const source = manifest.tiers?.[tier];
    if (!source || typeof source !== "object") continue;
    tiers[tier] = Object.fromEntries(Object.entries(source).filter(([, value]) => Number.isFinite(value) && value >= 0));
  }
  return {
    schemaVersion: Number.isSafeInteger(manifest.schemaVersion) ? manifest.schemaVersion : 1,
    activeRecipeVersion,
    distinctModelAssetCount: Number(manifest.distinctModelAssetCount ?? 0),
    placementCount: Number(manifest.placementCount ?? 0),
    tiers,
    ...(typeof manifest.contentRecommendation === "string" ? { contentRecommendation: manifest.contentRecommendation } : {}),
  };
}

export function normalizeShowroomAdaptiveQuality(showroom) {
  if (!showroom || typeof showroom !== "object") throw new TypeError("Invalid showroom response");
  const placements = Array.isArray(showroom.placements)
    ? showroom.placements.map((placement) => ({ ...placement, asset: normalizeAsset(placement?.asset) }))
    : showroom.placements;
  const qualityManifest = normalizeManifest(showroom.qualityManifest);
  const normalized = { ...showroom, ...(placements ? { placements } : {}) };
  if (qualityManifest) normalized.qualityManifest = qualityManifest;
  else if (Object.hasOwn(normalized, "qualityManifest")) delete normalized.qualityManifest;
  return normalized;
}

export function readShowroomQualityPreference(storage = globalThis.localStorage) {
  try {
    const value = storage?.getItem?.(SHOWROOM_QUALITY_STORAGE_KEY);
    return SHOWROOM_QUALITY_PREFERENCES.includes(value) ? value : "AUTO";
  } catch {
    return "AUTO";
  }
}

export function writeShowroomQualityPreference(storage = globalThis.localStorage, value) {
  const normalized = SHOWROOM_QUALITY_PREFERENCES.includes(value) ? value : "AUTO";
  try {
    storage?.setItem?.(SHOWROOM_QUALITY_STORAGE_KEY, normalized);
  } catch {
    // Storage can be unavailable in private/locked-down browser contexts.
  }
  return normalized;
}

export function isShowroomAdaptiveQualityEligible(showroom, recipeVersion = 1) {
  const manifest = showroom?.qualityManifest;
  if ((manifest?.activeRecipeVersion ?? manifest?.recipeVersion) !== recipeVersion) return false;
  const assetCount = Number(manifest.distinctModelAssetCount ?? manifest.assetCount ?? manifest.uniqueAssetCount ?? 0);
  if (assetCount <= 0) return false;
  return ["BALANCED", "CONSTRAINED"].every((tier) => {
    const summary = manifest.tiers?.[tier];
    return Number(summary?.completeAssetCount) === assetCount
      && Number(summary?.missingVariantCount ?? summary?.missingAssetCount ?? 0) === 0;
  });
}

function requestedAssetTier(preference, detectedTier, network) {
  if (preference !== "AUTO") return ASSET_TIERS.includes(preference) ? preference : "HIGH";
  if (network?.saveData === true || ["slow-2g", "2g"].includes(network?.effectiveType)) return "CONSTRAINED";
  if (detectedTier === "constrained") return "CONSTRAINED";
  if (detectedTier === "balanced") return "BALANCED";
  return "HIGH";
}

function capRequestedTierToContent(requestedTier, contentRecommendation) {
  const requestedIndex = ASSET_TIERS.indexOf(requestedTier);
  const recommendationIndex = ASSET_TIERS.indexOf(contentRecommendation);
  if (requestedIndex < 0 || recommendationIndex < 0) return requestedTier;
  return ASSET_TIERS[Math.max(requestedIndex, recommendationIndex)];
}

function selectPlacementVariant(placement, requestedTier, originalBudgetBytes) {
  const originalUrl = placement?.modelUrl || placement?.asset?.publicUrl || null;
  if (requestedTier === "HIGH") return originalUrl ? { tier: "HIGH", url: originalUrl, status: "ready" } : null;
  const candidates = requestedTier === "BALANCED" ? ["BALANCED", "CONSTRAINED"] : ["CONSTRAINED"];
  for (const tier of candidates) {
    const variant = placement?.asset?.qualityVariants?.[tier];
    if (variant?.publicUrl) return { tier, url: variant.publicUrl, variant, status: "ready" };
  }
  const originalSize = Number(placement?.asset?.sizeBytes);
  if (originalUrl && Number.isFinite(originalSize) && originalSize <= originalBudgetBytes) {
    return { tier: "HIGH", url: originalUrl, status: "budget_fallback" };
  }
  return { tier: requestedTier, url: null, status: "unavailable" };
}

export function resolveShowroomAssetQuality(showroom, {
  enabled = false,
  preference = "AUTO",
  detectedTier = "high",
  network = null,
  originalBudgets = { BALANCED: 5 * 1024 * 1024, CONSTRAINED: 2 * 1024 * 1024 },
} = {}) {
  const normalized = normalizeShowroomAdaptiveQuality(showroom);
  const requestedTier = enabled
    ? capRequestedTierToContent(
      requestedAssetTier(preference, detectedTier, network),
      normalized.qualityManifest?.contentRecommendation,
    )
    : "HIGH";
  const usedTiers = new Set();
  let unavailableCount = 0;
  const placements = (normalized.placements ?? []).map((placement) => {
    const resolution = selectPlacementVariant(placement, requestedTier, Number(originalBudgets[requestedTier] ?? 0));
    if (!resolution) return placement;
    usedTiers.add(resolution.tier);
    if (resolution.status === "unavailable") unavailableCount += 1;
    return {
      ...placement,
      modelUrl: resolution.url,
      asset: placement.asset ? { ...placement.asset, publicUrl: resolution.url } : placement.asset,
      qualityResolution: { requestedTier, actualTier: resolution.tier, status: resolution.status },
    };
  });
  const actualTier = usedTiers.size === 1 ? [...usedTiers][0] : usedTiers.size > 1 ? "MIXED" : requestedTier;
  return {
    showroom: { ...normalized, placements },
    requestedTier,
    actualTier,
    unavailableCount,
  };
}
