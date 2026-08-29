import { encodeCursorForSort } from "./publicCatalogQuery.js";
import { Prisma } from "@prisma/client";
import { resolveContentVisual, resolveGeneratedVisual } from "./contentVisualService.js";
import { SHOWROOM_PREVIEW_PURPOSE } from "./showroomPreviewService.js";

const PUBLIC_GALLERY_LIMIT = 2;

export const publicShowroomCardSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  spaceType: true,
  thumbnailAssetId: true,
  thumbnailAsset: {
    select: { key: true, kind: true, status: true },
  },
  previewJobs: {
    where: { purpose: SHOWROOM_PREVIEW_PURPOSE },
    take: 1,
    orderBy: { updatedAt: "desc" },
    select: {
      status: true,
      completedAt: true,
      outputImageAsset: { select: { key: true, kind: true, status: true } },
    },
  },
  publishedAt: true,
  _count: {
    select: { placements: true },
  },
};

export function serializePublicShowroomCard(req, showroom) {
  const manual = resolveContentVisual(req, { manualAsset: showroom.thumbnailAsset });
  const capture = resolveGeneratedVisual(req, showroom.previewJobs?.[0] ?? null, "SHOWROOM_CAPTURE");
  const visual = manual.origin === "MANUAL"
    ? manual
    : capture?.url && capture.status === "READY"
      ? capture
      : manual;
  return {
    id: showroom.id,
    name: showroom.name,
    slug: showroom.slug,
    description: showroom.description,
    spaceType: showroom.spaceType,
    thumbnailAssetId: showroom.thumbnailAssetId,
    thumbnailUrl: visual.url,
    visual,
    gallery: serializePublicGallery(req, showroom.publishedGallery, showroom.galleryAssets),
    placementCount: showroom._count?.placements ?? 0,
    publishedAt: showroom.publishedAt,
  };
}

// `catalogQuery.cursor` distinguishes two calling conventions: omitted
// entirely (legacy offset-only callers, e.g. unit tests) vs. present as
// `null` or a token string (parseShowroomCatalogQuery's cursor-capable
// sorts — see publicCatalogQuery.js). Only the latter fetches one extra row
// to detect `hasMore` and echoes `nextCursor` back, so offset-only callers
// keep their exact original response shape.
export async function listPublicShowroomCards(req, catalogQuery, client) {
  const { limit, offset, cursor, sort, where, countWhere = where, orderBy } = catalogQuery;
  const cursorCapable = cursor !== undefined;
  const [items, total] = await Promise.all([
    client.showroom.findMany({
      where,
      select: publicShowroomCardSelect,
      orderBy,
      take: cursorCapable ? limit + 1 : limit,
      skip: cursorCapable && cursor ? undefined : offset,
    }),
    client.showroom.count({ where: countWhere }),
  ]);
  const hasMore = cursorCapable && items.length > limit;
  const rows = hasMore ? items.slice(0, limit) : items;
  const publishedGalleryByShowroomId = await loadPublishedGallery(rows, client);
  const rowsWithGallery = rows.map((showroom) => ({
    ...showroom,
    publishedGallery: publishedGalleryByShowroomId.get(showroom.id) ?? [],
  }));
  const galleryAssetIds = [...new Set(rowsWithGallery.flatMap((showroom) => getPublicGalleryItems(
    showroom.publishedGallery,
  ).map((item) => item.assetId ?? item.imageAssetId).filter(Boolean)))];
  const galleryAssets = galleryAssetIds.length > 0
    ? await client.asset.findMany({
      where: { id: { in: galleryAssetIds }, kind: "IMAGE", status: "READY" },
      select: { id: true, key: true, kind: true, status: true },
    })
    : [];
  const galleryAssetById = new Map(galleryAssets.map((asset) => [asset.id, asset]));
  return {
    data: rowsWithGallery.map((item) => serializePublicShowroomCard(req, {
      ...item,
      galleryAssets: galleryAssetIds.length > 0
        ? galleryAssetIds.map((id) => galleryAssetById.get(id)).filter(Boolean)
        : [],
    })),
    total,
    limit,
    offset,
    ...(cursorCapable ? { nextCursor: hasMore ? encodeCursorForSort(sort, rows[rows.length - 1]) : null } : {}),
  };
}

async function loadPublishedGallery(rows, client) {
  if (rows.length === 0) return new Map();
  // Prisma cannot select one JSON property from a relation. Keep the catalog
  // card query free of the dense scene snapshot, and ask Postgres to return
  // only its first two gallery items from the immutable published config.
  const publishedGalleries = await client.$queryRaw`
    SELECT
      "showroomId",
      COALESCE((
        SELECT jsonb_agg(item.value ORDER BY item.ordinality)
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof("configSnapshot" -> 'gallery') = 'array'
              THEN "configSnapshot" -> 'gallery'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS item(value, ordinality)
        WHERE item.ordinality <= ${PUBLIC_GALLERY_LIMIT}
      ), '[]'::jsonb) AS gallery
    FROM "ShowroomPublishedConfig"
    WHERE "showroomId" IN (${Prisma.join(rows.map((showroom) => Prisma.sql`${showroom.id}`))})
  `;
  return new Map(publishedGalleries.map((row) => [row.showroomId, row.gallery]));
}

function serializePublicGallery(req, gallery, assets = []) {
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const seen = new Set();
  const publicGallery = [];

  for (const item of getPublicGalleryItems(gallery)) {
    const assetId = item?.assetId ?? item?.imageAssetId;
    const asset = assetById.get(assetId);
    const publicId = typeof item?.id === "string" ? item.id.trim() : "";
    if (!publicId || !asset || asset.kind !== "IMAGE" || asset.status !== "READY" || !asset.key || seen.has(asset.id)) continue;
    seen.add(asset.id);
    publicGallery.push({
      id: publicId,
      url: resolveContentVisual(req, { manualAsset: asset }).url,
      altText: typeof item?.altText === "string" && item.altText.trim() ? item.altText.trim() : null,
    });
    if (publicGallery.length === PUBLIC_GALLERY_LIMIT) break;
  }

  return publicGallery;
}

function getPublicGalleryItems(gallery) {
  return Array.isArray(gallery) ? gallery.slice(0, PUBLIC_GALLERY_LIMIT) : [];
}
