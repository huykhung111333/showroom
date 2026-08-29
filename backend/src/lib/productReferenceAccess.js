import prisma from "./prisma.js";
import { collectProductAssetReferences } from "./referencedAssets.js";
import { isSystemActor } from "./authz.js";
import { assertReferencedResourceAccess } from "../middleware/authz.js";
import { ApiError } from "../middleware/errors.js";

/**
 * Authorize the Asset references contained in a Product draft snapshot.
 * ID references must resolve and be readable by the actor. Key-only media is
 * legacy-compatible: it is permitted when no Asset row exists, but if a row
 * does exist it must be in the actor's read scope.
 * `allowMissingForSystem` is a recovery-only escape hatch for editor reads;
 * writes and publish validation intentionally keep the strict default.
 *
 * Kind and readiness are intentionally checked by Product's draft/publish
 * validation, not by this ownership guard.
 */
export async function assertProductDraftReferencesAccessible(
  actor,
  config,
  client = prisma,
  { allowMissingForSystem = false } = {},
) {
  const references = collectProductAssetReferences(config);
  if (references.length === 0) return;

  const ids = [...new Set(references.map((reference) => reference.assetId).filter(Boolean))];
  const keys = [...new Set(references.map((reference) => reference.key).filter(Boolean))];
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

  for (const reference of references) {
    const asset = (reference.assetId && byId.get(reference.assetId)) ||
      (reference.key && byKey.get(reference.key)) || null;
    if (!asset && reference.assetId && allowMissingForSystem && isSystemActor(actor)) continue;
    if (asset || reference.assetId) assertReferencedResourceAccess(actor, asset, "Asset");
    // A hotspot media key that happens to resolve to a real Asset must
    // actually be image content — catches a mismatched/misleading
    // `media.type` (there is no video AssetKind yet, so the only asset kind
    // that can ever legitimately back non-"none" hotspot media is IMAGE).
    // Key-only references with no matching Asset row are unaffected — that
    // case is intentionally left unvalidated (see the file-level docstring).
    if (asset && reference.purpose === "hotspotMedia" && reference.mediaType && reference.mediaType !== "none" && asset.kind !== "IMAGE") {
      throw new ApiError(400, "Hotspot media does not reference an image asset");
    }
    if (asset && reference.purpose === "experienceRoom" && asset.kind !== "MODEL") {
      throw new ApiError(400, "Experience room does not reference a model asset");
    }
  }
}
