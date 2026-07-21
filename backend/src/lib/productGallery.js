import prisma from "./prisma.js";
import { getAssetPublishIssue } from "./assetService.js";
import { storageProvider } from "./storageProvider.js";

export function normalizeGalleryItems(items) {
  const source = Array.isArray(items) ? items : [];
  const seen = new Set();
  const normalized = [];

  for (const item of source) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const assetId = optionalString(item.assetId ?? item.imageAssetId);
    const key = optionalString(item.key);
    const dedupeKey = assetId || key || optionalString(item.id);
    if (dedupeKey && seen.has(dedupeKey)) continue;
    if (dedupeKey) seen.add(dedupeKey);
    normalized.push({
      id: optionalString(item.id) || `gallery-${normalized.length + 1}`,
      assetId,
      key,
      title: optionalString(item.title ?? item.label ?? item.name),
      description: optionalString(item.description),
      altText: optionalString(item.altText ?? item.alt),
      sortOrder: normalized.length,
    });
  }

  return normalized;
}

export async function serializeGalleryItems(req, items, client = prisma) {
  const normalized = normalizeGalleryItems(items);
  if (normalized.length === 0) return [];

  const assetIds = [...new Set(normalized.map((item) => item.assetId).filter(Boolean))];
  const keys = [...new Set(normalized.map((item) => item.key).filter(Boolean))];
  const assets = assetIds.length > 0 || keys.length > 0
    ? await client.asset.findMany({
        where: {
          OR: [
            ...(assetIds.length > 0 ? [{ id: { in: assetIds } }] : []),
            ...(keys.length > 0 ? [{ key: { in: keys } }] : []),
          ],
        },
      })
    : [];

  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const byKey = new Map(assets.map((asset) => [asset.key, asset]));

  return normalized.map((item) => {
    const asset = (item.assetId && byId.get(item.assetId)) || (item.key && byKey.get(item.key)) || null;
    const key = asset?.key ?? item.key;
    return {
      ...item,
      assetId: asset?.id ?? item.assetId,
      key,
      url: key ? storageProvider.resolvePublicUrl(key, req) : null,
    };
  });
}

export async function validateGalleryForPublish(config, product, errors, warnings, client = prisma) {
  const rawGallery = config.gallery;
  if (rawGallery !== undefined && !Array.isArray(rawGallery)) {
    errors.push({ code: "GALLERY_INVALID", field: "gallery", message: "Gallery must be an array" });
    return;
  }

  const gallery = normalizeGalleryItems(rawGallery);
  const assetIds = [...new Set(gallery.map((item) => item.assetId).filter(Boolean))];
  const keys = [...new Set(gallery.map((item) => item.key).filter(Boolean))];
  const thumbnailAssetId = config.thumbnailAssetId ?? product.thumbnailAssetId;
  if (thumbnailAssetId) assetIds.push(thumbnailAssetId);

  const assets = assetIds.length > 0 || keys.length > 0
    ? await client.asset.findMany({
        where: {
          OR: [
            ...(assetIds.length > 0 ? [{ id: { in: [...new Set(assetIds)] } }] : []),
            ...(keys.length > 0 ? [{ key: { in: keys } }] : []),
          ],
        },
      })
    : [];
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const byKey = new Map(assets.map((asset) => [asset.key, asset]));

  for (const [index, item] of gallery.entries()) {
    const label = item.title || item.key || item.assetId || item.id;
    const asset = (item.assetId && byId.get(item.assetId)) || (item.key && byKey.get(item.key));
    if (!asset) {
      errors.push({ code: "GALLERY_IMAGE_NOT_FOUND", field: "gallery", message: `Gallery image "${label}" must reference an asset` });
      continue;
    }
    if (asset.kind !== "IMAGE") {
      errors.push({ code: "GALLERY_IMAGE_INVALID_KIND", field: "gallery", message: `Gallery image "${label}" must reference an IMAGE asset` });
    }
    if (asset.status !== "READY") {
      errors.push({ code: "GALLERY_IMAGE_NOT_READY", field: "gallery", message: `Gallery image "${label}" asset must be READY` });
    }
    const publicIssue = getAssetPublishIssue(asset, "IMAGE", `Gallery image "${label}"`, { field: `gallery.${index}.assetId` });
    if (publicIssue?.code.startsWith("PUBLIC_ASSET_")) errors.push(publicIssue);
    if (!item.altText.trim()) {
      warnings.push({ code: "GALLERY_IMAGE_MISSING_ALT", field: "gallery", message: `Gallery image "${label}" is missing alt text` });
    }
  }

  if (thumbnailAssetId) {
    const thumbnail = byId.get(thumbnailAssetId);
    if (!thumbnail) {
      warnings.push({ code: "THUMBNAIL_IMAGE_NOT_FOUND", field: "thumbnailAssetId", message: "Thumbnail image asset was not found" });
    } else if (thumbnail.kind !== "IMAGE" || thumbnail.status !== "READY") {
      warnings.push({ code: "THUMBNAIL_IMAGE_NOT_READY", field: "thumbnailAssetId", message: "Thumbnail should reference a READY IMAGE asset" });
    } else {
      const publicIssue = getAssetPublishIssue(thumbnail, "IMAGE", "Thumbnail image", { field: "thumbnailAssetId" });
      if (publicIssue?.code.startsWith("PUBLIC_ASSET_")) errors.push(publicIssue);
    }
  }
}

function optionalString(value) {
  if (value == null) return "";
  return String(value);
}
