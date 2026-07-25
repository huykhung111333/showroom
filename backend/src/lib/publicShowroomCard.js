import { storageProvider } from "./storageProvider.js";

export const publicShowroomCardSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  spaceType: true,
  thumbnailAssetId: true,
  thumbnailAsset: {
    select: { key: true },
  },
  publishedAt: true,
  _count: {
    select: { placements: true },
  },
};

export function serializePublicShowroomCard(req, showroom) {
  return {
    id: showroom.id,
    name: showroom.name,
    slug: showroom.slug,
    description: showroom.description,
    spaceType: showroom.spaceType,
    thumbnailAssetId: showroom.thumbnailAssetId,
    thumbnailUrl: showroom.thumbnailAsset?.key
      ? storageProvider.resolvePublicUrl(showroom.thumbnailAsset.key, req)
      : null,
    placementCount: showroom._count?.placements ?? 0,
    publishedAt: showroom.publishedAt,
  };
}

export async function listPublicShowroomCards(req, catalogQuery, client) {
  const { limit, offset, orderBy, where } = catalogQuery;
  const [items, total] = await Promise.all([
    client.showroom.findMany({
      where,
      select: publicShowroomCardSelect,
      orderBy,
      take: limit,
      skip: offset,
    }),
    client.showroom.count({ where }),
  ]);
  return {
    data: items.map((item) => serializePublicShowroomCard(req, item)),
    total,
    limit,
    offset,
  };
}
