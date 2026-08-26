import { encodeCursorForSort } from "./publicCatalogQuery.js";
import { resolveContentVisual, resolveGeneratedVisual } from "./contentVisualService.js";
import { SHOWROOM_PREVIEW_PURPOSE } from "./showroomPreviewService.js";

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
  return {
    data: rows.map((item) => serializePublicShowroomCard(req, item)),
    total,
    limit,
    offset,
    ...(cursorCapable ? { nextCursor: hasMore ? encodeCursorForSort(sort, rows[rows.length - 1]) : null } : {}),
  };
}
