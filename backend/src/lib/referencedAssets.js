import prisma from "./prisma.js";
import { ApiError } from "../middleware/errors.js";

/**
 * Every asset a product config snapshot points at, as a flat list of
 * references. Assets are referenced either by id (model, thumbnail, gallery)
 * or by safe relative key (hotspot `action.media`, and gallery items that only
 * carry a key). `purpose` drives how strictly each reference is validated.
 *
 * @param {Record<string, unknown>} config
 * @returns {{ assetId: string|null, key: string|null, purpose: string, mediaType?: string|null }[]}
 */
export function collectProductAssetReferences(config) {
  const refs = [];
  const source = config && typeof config === "object" ? config : {};

  if (source.modelAssetId) refs.push({ assetId: String(source.modelAssetId), key: null, purpose: "model" });
  if (source.thumbnailAssetId) refs.push({ assetId: String(source.thumbnailAssetId), key: null, purpose: "thumbnail" });
  if (source.experienceConfig?.roomAssetId) {
    refs.push({ assetId: String(source.experienceConfig.roomAssetId), key: null, purpose: "experienceRoom" });
  }

  for (const item of Array.isArray(source.gallery) ? source.gallery : []) {
    if (!item || typeof item !== "object") continue;
    const assetId = item.assetId ?? item.imageAssetId;
    const key = item.key;
    if (assetId || key) {
      refs.push({ assetId: assetId ? String(assetId) : null, key: key ? String(key) : null, purpose: "gallery" });
    }
  }

  for (const hotspot of Array.isArray(source.hotspots) ? source.hotspots : []) {
    const key = hotspot?.action?.media?.assetKey;
    if (key && typeof key === "string") {
      refs.push({ assetId: null, key, purpose: "hotspotMedia", mediaType: hotspot?.action?.media?.type ?? null });
    }
  }

  return refs;
}

/**
 * Assert that copied Product references are usable by `destinationOrgId`.
 * Duplicate copies draft state, so it deliberately does not enforce READY:
 * publish owns readiness. Validation instead follows purpose: model requires
 * MODEL, gallery requires IMAGE when it resolves an Asset row, and thumbnail
 * plus hotspot media only enforce tenant scope. Key-only gallery/hotspot media
 * may exist in object storage without a corresponding Asset row.
 *
 * A cross-org, missing, deleted, or otherwise-unusable reference fails the
 * whole operation with a generic 409 that never leaks the referenced
 * resource's id, key, or owner — callers must not strip the reference and
 * continue (docs/DECISIONS.md).
 *
 * Runs every read on the supplied `client`, so it can participate in the same
 * transaction as the mutation it guards.
 */
export async function assertProductReferencesUsable(config, destinationOrgId, client = prisma) {
  const references = collectProductAssetReferences(config);
  if (references.length === 0) return;

  const ids = [...new Set(references.map((ref) => ref.assetId).filter(Boolean))];
  const keys = [...new Set(references.map((ref) => ref.key).filter(Boolean))];
  const assets = await client.asset.findMany({
    where: {
      OR: [
        ...(ids.length ? [{ id: { in: ids } }] : []),
        ...(keys.length ? [{ key: { in: keys } }] : []),
      ],
    },
  });
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const byKey = new Map(assets.map((asset) => [asset.key, asset]));

  for (const ref of references) {
    const asset = (ref.assetId && byId.get(ref.assetId)) || (ref.key && byKey.get(ref.key)) || null;
    assertReferenceUsableForPurpose(ref, asset, destinationOrgId);
  }
}

function assertReferenceUsableForPurpose(ref, asset, destinationOrgId) {
  if (!asset) {
    if (ref.purpose === "hotspotMedia" || (ref.purpose === "gallery" && !ref.assetId && ref.key)) return;
    throw referenceNotAvailable();
  }

  const usable =
    !asset.deletedAt &&
    (asset.organizationId == null || asset.organizationId === destinationOrgId);
  if (!usable) throw referenceNotAvailable();

  if (ref.purpose === "model" && asset.kind !== "MODEL") throw referenceNotAvailable();
  if (ref.purpose === "experienceRoom" && asset.kind !== "MODEL") throw referenceNotAvailable();
  if (ref.purpose === "gallery" && asset.kind !== "IMAGE") throw referenceNotAvailable();
}

// Generic — deliberately identical for cross-org / missing / wrong-kind so the
// caller cannot distinguish why a reference was rejected.
function referenceNotAvailable() {
  return new ApiError(409, "This product references a resource that is not available here");
}
