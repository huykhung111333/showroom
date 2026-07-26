import express from "express";
import prisma from "../lib/prisma.js";
import { encodeCursorForSort, parseShowroomCatalogQuery } from "../lib/publicCatalogQuery.js";
import {
  serializeShowroom,
  serializeShowroomCard,
  showroomCardSelect,
  showroomInclude,
} from "../lib/showroomService.js";
import { isPreviewTokenExpired } from "../lib/previewTokenService.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset, cursor, sort, where, countWhere, orderBy } = parseShowroomCatalogQuery(req.query);
    // Fetch one extra row (never returned) purely to detect whether a next
    // page exists, so `nextCursor` doesn't require a second query.
    const [rows, total] = await Promise.all([
      prisma.showroom.findMany({
        where,
        select: showroomCardSelect,
        orderBy,
        take: limit + 1,
        skip: cursor ? undefined : offset,
      }),
      prisma.showroom.count({ where: countWhere }),
    ]);
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    res.json({
      data: items.map((item) => serializeShowroomCard(req, item)),
      total,
      limit,
      offset,
      nextCursor: hasMore ? encodeCursorForSort(sort, items[items.length - 1]) : null,
    });
  }),
);

router.get(
  "/:slugOrId",
  asyncHandler(async (req, res) => {
    const showroom = await findShowroom(req.params.slugOrId);
    if (!showroom) throw new ApiError(404, "Showroom not found");

    if (req.query.preview) {
      const draft = await prisma.showroomDraft.findFirst({
        where: { showroomId: showroom.id, previewToken: String(req.query.preview) },
      });
      // A valid, unexpired token serves the draft. A wrong OR expired token
      // falls through to the published-or-404 path below (never a distinct 410),
      // so it is indistinguishable from a missing resource — matching Product.
      if (draft && !isPreviewTokenExpired(draft.previewTokenExpiresAt)) {
        // Bearer credential for an unpublished draft — keep it out of Referer.
        res.set("Referrer-Policy", "no-referrer");
        const previewShowroom = await hydrateSnapshotShowroom(showroom, draft.configSnapshot);
        return res.json(await serializeShowroom(req, previewShowroom, { includeDraft: false }));
      }
    }

    if (showroom.status !== "PUBLISHED") {
      throw new ApiError(404, "Showroom not found");
    }
    res.json(await serializeShowroom(req, showroom, { includeDraft: false }));
  }),
);

async function findShowroom(slugOrId) {
  return prisma.showroom.findFirst({
    where: { OR: [{ id: slugOrId }, { slug: slugOrId }] },
    include: showroomInclude,
  });
}

async function hydrateSnapshotShowroom(showroom, snapshot) {
  const config = snapshot && typeof snapshot === "object" ? snapshot : {};
  const placements = Array.isArray(config.placements) ? config.placements : [];
  const assetIds = [...new Set(placements.map((p) => p.assetId).filter(Boolean))];
  const productIds = [...new Set(placements.map((p) => p.linkedProductId).filter(Boolean))];
  const [assets, products, template, thumbnailAsset] = await Promise.all([
    assetIds.length ? prisma.asset.findMany({ where: { id: { in: assetIds } } }) : [],
    productIds.length
      ? prisma.product.findMany({ where: { id: { in: productIds } }, include: { modelAsset: true } })
      : [],
    config.templateId
      ? prisma.showroomTemplate.findUnique({
          where: { id: config.templateId },
          include: { modelAsset: true, thumbnailAsset: true },
        })
      : Promise.resolve(showroom.template),
    config.thumbnailAssetId
      ? prisma.asset.findUnique({ where: { id: config.thumbnailAssetId } })
      : Promise.resolve(showroom.thumbnailAsset),
  ]);
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const productById = new Map(products.map((product) => [product.id, product]));
  return {
    ...showroom,
    name: config.name ?? showroom.name,
    slug: config.slug ?? showroom.slug,
    description: config.description ?? showroom.description,
    spaceType: config.spaceType ?? showroom.spaceType,
    templateId: config.templateId ?? showroom.templateId,
    template,
    thumbnailAssetId: config.thumbnailAssetId ?? showroom.thumbnailAssetId,
    thumbnailAsset,
    gallery: config.gallery ?? showroom.publishedConfig?.configSnapshot?.gallery ?? [],
    roomConfig: config.roomConfig ?? showroom.roomConfig,
    environmentConfig: config.environmentConfig ?? showroom.environmentConfig,
    lightingConfig: config.lightingConfig ?? showroom.lightingConfig,
    backgroundConfig: config.backgroundConfig ?? showroom.backgroundConfig,
    floorConfig: config.floorConfig ?? showroom.floorConfig,
    wallConfig: config.wallConfig ?? showroom.wallConfig,
    startCamera: config.startCamera ?? showroom.startCamera,
    introConfig: config.introConfig ?? showroom.introConfig,
    uiConfig: config.uiConfig ?? showroom.uiConfig,
    placements: placements.map((placement, index) => ({
      id: placement.id ?? placement.localId ?? `preview-${index}`,
      assetId: placement.assetId,
      asset: assetById.get(placement.assetId) ?? null,
      linkedProductId: placement.linkedProductId ?? null,
      linkedProduct: productById.get(placement.linkedProductId) ?? null,
      instanceLabel: placement.instanceLabel ?? null,
      position: placement.position ?? [0, 0, 0],
      rotation: placement.rotation ?? [0, 0, 0],
      scale: placement.scale ?? [1, 1, 1],
      visible: placement.visible !== false,
      isInteractive: placement.isInteractive !== false,
      displayOrder: placement.displayOrder ?? index,
      focusCamera: placement.focusCamera ?? null,
      labelConfig: placement.labelConfig ?? null,
      overrides: placement.overrides ?? null,
    })),
    draft: null,
  };
}

export default router;
