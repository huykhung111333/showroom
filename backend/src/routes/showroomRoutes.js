import express from "express";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import { preloadEnvironmentsForShowrooms, serializeShowroom, showroomInclude } from "../lib/showroomService.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const [items, total] = await Promise.all([
      prisma.showroom.findMany({
        where: { status: "PUBLISHED" },
        include: showroomInclude,
        orderBy: { publishedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.showroom.count({ where: { status: "PUBLISHED" } }),
    ]);
    const environmentCache = await preloadEnvironmentsForShowrooms(items);
    const data = await Promise.all(
      items.map((item) => serializeShowroom(req, item, { includeDraft: false, environmentCache })),
    );
    res.json({
      data,
      total,
      limit,
      offset,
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
      if (draft) {
        if (draft.previewTokenExpiresAt && draft.previewTokenExpiresAt < new Date()) {
          throw new ApiError(410, "Preview link has expired");
        }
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
