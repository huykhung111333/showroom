import prisma from "./prisma.js";
import { storageProvider } from "./storageProvider.js";

export function getProductExperienceConfig(config) {
  if (!config || typeof config !== "object" || config.viewMode !== "experience") return null;
  const source = config.experienceConfig;
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const roomAssetId = typeof source.roomAssetId === "string" ? source.roomAssetId.trim() : "";
  if (!roomAssetId) return null;
  return {
    roomAssetId,
    ...(source.cameraSafety && typeof source.cameraSafety === "object" ? { cameraSafety: source.cameraSafety } : {}),
    ...(source.productTransform && typeof source.productTransform === "object"
      ? { productTransform: source.productTransform }
      : {}),
  };
}

// Snapshot storage intentionally keeps only the stable Asset id and transform.
// This response projection resolves a current public URL without persisting it.
export async function resolveProductExperienceConfig(req, config, options = {}) {
  const normalized = getProductExperienceConfig(config);
  if (!normalized) return null;
  const client = options.client ?? prisma;
  const asset = await client.asset.findUnique({
    where: { id: normalized.roomAssetId },
    include: { tags: { select: { tag: true } } },
  });
  const base = {
    ...normalized,
    roomAsset: asset ? { id: asset.id, name: asset.metadata?.name ?? null } : null,
    roomUrl: null,
    roomReady: false,
    warningCode: null,
  };
  if (!asset) return { ...base, warningCode: "EXPERIENCE_ROOM_NOT_FOUND" };
  if (asset.kind !== "MODEL") return { ...base, warningCode: "EXPERIENCE_ROOM_WRONG_KIND" };
  if (!asset.tags.some(({ tag }) => tag === "PRODUCT_EXPERIENCE_ROOM")) {
    return { ...base, warningCode: "EXPERIENCE_ROOM_NOT_TAGGED" };
  }
  if (asset.status !== "READY" || (Array.isArray(asset.validationErrors) && asset.validationErrors.length > 0)) {
    return { ...base, warningCode: "EXPERIENCE_ROOM_NOT_READY" };
  }
  if (asset.publicAvailability === "UNAVAILABLE") {
    return { ...base, warningCode: "PUBLIC_ASSET_UNAVAILABLE" };
  }
  const resolvePublicUrl = options.resolvePublicUrl ?? storageProvider.resolvePublicUrl;
  return {
    ...base,
    roomUrl: resolvePublicUrl(asset.key, req),
    roomReady: true,
    warningCode: asset.publicAvailability === "UNKNOWN" ? "PUBLIC_ASSET_UNKNOWN" : null,
  };
}
