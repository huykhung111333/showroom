import prisma from "./prisma.js";
import { assertReferencedResourceAccess } from "../middleware/authz.js";

/**
 * Authorize every tenant-owned resource referenced by a Showroom snapshot.
 * This only decides whether a caller may use a resolved Asset/Product. Kind,
 * readiness, placement shape, and publication state remain Showroom's
 * validation responsibilities.
 */
export async function assertShowroomDraftReferencesAccessible(actor, config, client = prisma) {
  const snapshot = config && typeof config === "object" ? config : {};
  const placements = Array.isArray(snapshot.placements) ? snapshot.placements : [];
  const assetIds = new Set([
    snapshot.thumbnailAssetId,
    ...placements.map((placement) => placement?.assetId),
    ...(Array.isArray(snapshot.gallery) ? snapshot.gallery.map((item) => item?.assetId) : []),
  ].filter(Boolean));
  const productIds = new Set(placements.map((placement) => placement?.linkedProductId).filter(Boolean));

  const [assets, products, environment] = await Promise.all([
    assetIds.size ? client.asset.findMany({ where: { id: { in: [...assetIds] } } }) : [],
    productIds.size ? client.product.findMany({ where: { id: { in: [...productIds] } } }) : [],
    snapshot.environmentConfig?.id
      ? client.environment.findUnique({ where: { id: snapshot.environmentConfig.id }, include: { hdrAsset: true } })
      : null,
  ]);
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const productsById = new Map(products.map((product) => [product.id, product]));

  for (const assetId of assetIds) {
    const asset = assetsById.get(assetId);
    if (asset) assertReferencedResourceAccess(actor, asset, "Asset");
  }
  for (const productId of productIds) {
    const product = productsById.get(productId);
    if (product) assertReferencedResourceAccess(actor, product, "Product");
  }
  if (environment?.hdrAsset) assertReferencedResourceAccess(actor, environment.hdrAsset, "Asset");
}
