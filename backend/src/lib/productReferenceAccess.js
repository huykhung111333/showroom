import prisma from "./prisma.js";
import { collectProductAssetReferences } from "./referencedAssets.js";
import { isSystemActor } from "./authz.js";
import { assertReferencedResourceAccess } from "../middleware/authz.js";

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
  }
}
