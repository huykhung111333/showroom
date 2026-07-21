import prisma from "./prisma.js";
import { storageProvider } from "./storageProvider.js";

const CONFIG_FIELDS = ["showBackground", "intensity", "backgroundBlurriness"];

export function getProductEnvironmentId(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const value = config.environmentId ?? config.id;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function normalizeProductEnvironmentConfig(config) {
  const environmentId = getProductEnvironmentId(config);
  if (!environmentId) return null;
  const normalized = { environmentId };
  for (const field of CONFIG_FIELDS) {
    if (config[field] !== undefined) normalized[field] = config[field];
  }
  return normalized;
}

export async function resolveProductEnvironmentConfig(req, config, options = {}) {
  const normalized = normalizeProductEnvironmentConfig(config);
  if (!normalized) return null;
  const client = options.client ?? prisma;
  const environment = await client.environment.findUnique({
    where: { id: normalized.environmentId },
    include: { hdrAsset: true },
  });
  const base = {
    ...normalized,
    id: normalized.environmentId,
    name: environment?.name ?? null,
    hdrAssetId: environment?.hdrAssetId ?? null,
    hdrPublicUrl: null,
    hdrReady: false,
    warningCode: null,
  };
  if (!environment) return { ...base, warningCode: "ENVIRONMENT_NOT_FOUND" };
  if (environment.status !== "PUBLIC") return { ...base, warningCode: "ENVIRONMENT_NOT_PUBLIC" };
  const asset = environment.hdrAsset;
  if (!asset) return { ...base, warningCode: "HDR_ASSET_MISSING" };
  if (asset.kind !== "HDR") return { ...base, warningCode: "HDR_ASSET_WRONG_KIND" };
  if (asset.status !== "READY" || (Array.isArray(asset.validationErrors) && asset.validationErrors.length > 0)) {
    return { ...base, warningCode: "HDR_ASSET_NOT_READY" };
  }
  if (asset.publicAvailability === "UNAVAILABLE") {
    return { ...base, warningCode: "PUBLIC_ASSET_UNAVAILABLE" };
  }
  const resolvePublicUrl = options.resolvePublicUrl ?? storageProvider.resolvePublicUrl;
  return {
    ...base,
    hdrPublicUrl: resolvePublicUrl(asset.key, req),
    hdrReady: true,
    warningCode: asset.publicAvailability === "UNKNOWN" ? "PUBLIC_ASSET_UNKNOWN" : null,
  };
}
