// Tags existing assets with their inferred AssetPurposeTag based on live
// FK/JSON references, mirroring the scans in assetService.js's
// buildExtraAssetReferenceMap (which answers "what currently points at this
// asset" for delete-safety) — but persists the result as AssetTag rows
// instead of a per-request display map, so picker queries can filter by
// intended purpose without re-scanning every draft/published config on every
// request. CAPTURE has no persisted marker in existing data and is
// intentionally left unbackfilled; only newly-created uploads can carry it.
export async function computeAssetPurposeTagBackfill(client) {
  const [
    products,
    showrooms,
    presets,
    templates,
    productDrafts,
    productPublished,
    showroomDrafts,
    showroomPublished,
  ] = await Promise.all([
    client.product.findMany({ where: { thumbnailAssetId: { not: null } }, select: { thumbnailAssetId: true } }),
    client.showroom.findMany({ where: { thumbnailAssetId: { not: null } }, select: { thumbnailAssetId: true } }),
    client.productPreset.findMany({ where: { thumbnailAssetId: { not: null } }, select: { thumbnailAssetId: true } }),
    client.showroomTemplate.findMany({ where: { thumbnailAssetId: { not: null } }, select: { thumbnailAssetId: true } }),
    client.productDraft.findMany({ select: { configSnapshot: true } }),
    client.productPublishedConfig.findMany({ select: { configSnapshot: true } }),
    client.showroomDraft.findMany({ select: { configSnapshot: true } }),
    client.showroomPublishedConfig.findMany({ select: { configSnapshot: true } }),
  ]);

  const pairs = new Map();
  function add(assetId, tag) {
    if (!assetId || typeof assetId !== "string") return;
    pairs.set(`${assetId}:${tag}`, { assetId, tag });
  }

  for (const product of products) add(product.thumbnailAssetId, "PRODUCT_THUMBNAIL");
  for (const showroom of showrooms) add(showroom.thumbnailAssetId, "SHOWROOM_THUMBNAIL");
  for (const preset of presets) add(preset.thumbnailAssetId, "PRESET_THUMBNAIL");
  for (const template of templates) add(template.thumbnailAssetId, "TEMPLATE_THUMBNAIL");

  const productConfigRows = [...productDrafts, ...productPublished];
  const hotspotAssetKeys = new Set();
  for (const row of productConfigRows) {
    const snapshot = row.configSnapshot;
    if (!snapshot || typeof snapshot !== "object") continue;
    add(snapshot.thumbnailAssetId, "PRODUCT_THUMBNAIL");
    for (const item of Array.isArray(snapshot.gallery) ? snapshot.gallery : []) {
      add(item?.assetId, "PRODUCT_GALLERY");
    }
    for (const hotspot of Array.isArray(snapshot.hotspots) ? snapshot.hotspots : []) {
      const assetKey = hotspot?.action?.media?.assetKey;
      if (typeof assetKey === "string" && assetKey) hotspotAssetKeys.add(assetKey);
    }
  }

  for (const row of [...showroomDrafts, ...showroomPublished]) {
    const snapshot = row.configSnapshot;
    if (!snapshot || typeof snapshot !== "object") continue;
    add(snapshot.thumbnailAssetId, "SHOWROOM_THUMBNAIL");
    for (const item of Array.isArray(snapshot.gallery) ? snapshot.gallery : []) {
      add(item?.assetId, "SHOWROOM_GALLERY");
    }
  }

  if (hotspotAssetKeys.size > 0) {
    const resolved = await client.asset.findMany({
      where: { key: { in: [...hotspotAssetKeys] } },
      select: { id: true },
    });
    for (const asset of resolved) add(asset.id, "HOTSPOT_MEDIA");
  }

  const candidates = [...pairs.values()];

  // Draft/published configSnapshot JSON can reference an assetId that was
  // later hard-deleted from Asset without the JSON being cleaned up (stale
  // data predating this backfill). AssetTag.assetId has a real FK, so those
  // candidates must be dropped here rather than left to fail the insert.
  const candidateAssetIds = [...new Set(candidates.map((pair) => pair.assetId))];
  const existing = await client.asset.findMany({
    where: { id: { in: candidateAssetIds } },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((asset) => asset.id));
  const validPairs = candidates.filter((pair) => existingIds.has(pair.assetId));
  const skippedMissingAssetIds = [...new Set(
    candidates.filter((pair) => !existingIds.has(pair.assetId)).map((pair) => pair.assetId),
  )];

  return { pairs: validPairs, skippedMissingAssetIds };
}

export async function applyAssetPurposeTagBackfill(client, pairs) {
  if (pairs.length === 0) return { created: 0 };
  const result = await client.assetTag.createMany({ data: pairs, skipDuplicates: true });
  return { created: result.count };
}

export function summarizeAssetPurposeTagBackfill(pairs) {
  const byTag = {};
  for (const { tag } of pairs) byTag[tag] = (byTag[tag] ?? 0) + 1;
  return byTag;
}
