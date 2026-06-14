import express from "express";
import {
  assertAssetCanBeDeleted,
  assetReferenceInclude,
  serializeAsset,
  validateAllAssets,
  validateAsset,
} from "../lib/assetService.js";
import { parsePagination } from "../lib/pagination.js";
import prisma from "../lib/prisma.js";
import { storageProvider } from "../lib/storageProvider.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { assetCreateSchema, assetUpdateSchema } from "../validation/assetSchemas.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    if (req.query.kind && !["MODEL", "HDR", "IMAGE", "OTHER"].includes(req.query.kind)) {
      throw new ApiError(400, "Invalid asset kind filter");
    }
    if (req.query.status && !["PENDING", "READY", "INVALID", "MISSING"].includes(req.query.status)) {
      throw new ApiError(400, "Invalid asset status filter");
    }
    const where = {
      ...(req.query.kind ? { kind: req.query.kind } : {}),
      ...(req.query.status ? { status: req.query.status } : {}),
    };
    const assets = await prisma.asset.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
      include: assetReferenceInclude,
    });
    res.json(assets.map((asset) => serializeAsset(req, asset)));
  }),
);

router.post(
  "/validate-all",
  asyncHandler(async (req, res) => {
    const result = await validateAllAssets();
    res.json({
      limit: result.limit,
      validated: result.validated.map((asset) => serializeAsset(req, asset)),
    });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(serializeAsset(req, await requireAsset(req.params.id)));
  }),
);

router.post(
  "/",
  validateBody(assetCreateSchema),
  asyncHandler(async (req, res) => {
    const key = storageProvider.validateKey(req.validatedBody.key);
    const asset = await prisma.asset.create({
      data: { ...req.validatedBody, key },
      include: assetReferenceInclude,
    });
    res.status(201).json(serializeAsset(req, asset));
  }),
);

router.patch(
  "/:id",
  validateBody(assetUpdateSchema),
  asyncHandler(async (req, res) => {
    const existing = await requireAsset(req.params.id);
    const nextKey =
      req.validatedBody.key === undefined
        ? existing.key
        : storageProvider.validateKey(req.validatedBody.key);
    const nextKind = req.validatedBody.kind ?? existing.kind;
    const anyReferenced =
      existing.modelProducts.length > 0 ||
      existing.hdrEnvironments.length > 0 ||
      existing.roomTemplateModels.length > 0 ||
      existing.roomTemplateThumbnails.length > 0 ||
      existing.showroomThumbnails.length > 0;
    if (nextKey !== existing.key && anyReferenced) {
      throw new ApiError(409, "Asset key cannot change while referenced");
    }
    if (
      (existing.modelProducts.length > 0 && nextKind !== "MODEL") ||
      (existing.hdrEnvironments.length > 0 && nextKind !== "HDR") ||
      (existing.roomTemplateModels.length > 0 && nextKind !== "MODEL")
    ) {
      throw new ApiError(409, "Asset kind cannot change while referenced");
    }
    const asset = await prisma.asset.update({
      where: { id: existing.id },
      data: {
        key: nextKey,
        kind: nextKind,
        status: nextKey !== existing.key || nextKind !== existing.kind ? "PENDING" : undefined,
        validationErrors:
          nextKey !== existing.key || nextKind !== existing.kind ? null : undefined,
        mimeType: nextKey !== existing.key || nextKind !== existing.kind ? null : undefined,
        sizeBytes: nextKey !== existing.key || nextKind !== existing.kind ? null : undefined,
        metadata: nextKey !== existing.key || nextKind !== existing.kind ? null : undefined,
        lastValidatedAt:
          nextKey !== existing.key || nextKind !== existing.kind ? null : undefined,
      },
      include: assetReferenceInclude,
    });
    res.json(serializeAsset(req, asset));
  }),
);

router.post(
  "/:id/validate",
  asyncHandler(async (req, res) => {
    res.json(serializeAsset(req, await validateAsset(req.params.id)));
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const asset = await assertAssetCanBeDeleted(req.params.id);
    if (storageProvider.deleteObject) {
      const uploadKey = asset.metadata?.upload?.uploadKey;
      if (uploadKey) {
        await storageProvider.deleteObject(uploadKey);
      }
      await storageProvider.deleteObject(asset.key);
    }
    await prisma.asset.delete({ where: { id: asset.id } });
    res.status(204).end();
  }),
);

async function requireAsset(id) {
  const asset = await prisma.asset.findUnique({
    where: { id },
    include: assetReferenceInclude,
  });
  if (!asset) throw new ApiError(404, "Asset not found");
  return asset;
}

export default router;
