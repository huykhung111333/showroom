import express from "express";
import prisma from "../lib/prisma.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { roomTemplateCreateSchema, roomTemplateUpdateSchema } from "../validation/showroomSchemas.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

const templateInclude = {
  modelAsset: { select: { id: true, key: true, status: true, kind: true } },
  thumbnailAsset: { select: { id: true, key: true, status: true } },
  _count: { select: { showrooms: true } },
};

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const templates = await prisma.roomTemplate.findMany({
      include: templateInclude,
      orderBy: [{ isBuiltIn: "desc" }, { createdAt: "asc" }],
    });
    res.json(templates);
  }),
);

router.post(
  "/",
  validateBody(roomTemplateCreateSchema),
  asyncHandler(async (req, res) => {
    const { name, isBuiltIn, modelAssetId, thumbnailAssetId } = req.validatedBody;

    if (modelAssetId) {
      const asset = await prisma.asset.findUnique({ where: { id: modelAssetId } });
      if (!asset) throw new ApiError(400, "modelAssetId does not reference an existing asset");
      if (asset.kind !== "MODEL") throw new ApiError(400, "Room template model must be a MODEL asset");
      if (asset.status !== "READY") throw new ApiError(400, `Room template model asset must be READY (currently ${asset.status})`);
    }

    if (thumbnailAssetId) {
      const asset = await prisma.asset.findUnique({ where: { id: thumbnailAssetId } });
      if (!asset) throw new ApiError(400, "thumbnailAssetId does not reference an existing asset");
    }

    const template = await prisma.roomTemplate.create({
      data: { name, isBuiltIn, modelAssetId, thumbnailAssetId },
      include: templateInclude,
    });
    res.status(201).json(template);
  }),
);

router.patch(
  "/:id",
  validateBody(roomTemplateUpdateSchema),
  asyncHandler(async (req, res) => {
    const template = await requireTemplate(req.params.id);
    if (template.isBuiltIn) throw new ApiError(409, "Built-in templates cannot be modified");

    const { name, modelAssetId, thumbnailAssetId } = req.validatedBody;

    if (modelAssetId !== undefined && modelAssetId !== null) {
      const asset = await prisma.asset.findUnique({ where: { id: modelAssetId } });
      if (!asset) throw new ApiError(400, "modelAssetId does not reference an existing asset");
      if (asset.kind !== "MODEL") throw new ApiError(400, "Room template model must be a MODEL asset");
      if (asset.status !== "READY") throw new ApiError(400, `Room template model asset must be READY (currently ${asset.status})`);
    }

    const updated = await prisma.roomTemplate.update({
      where: { id: template.id },
      data: {
        ...(name !== undefined && { name }),
        ...(modelAssetId !== undefined && { modelAssetId }),
        ...(thumbnailAssetId !== undefined && { thumbnailAssetId }),
      },
      include: templateInclude,
    });
    res.json(updated);
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const template = await requireTemplate(req.params.id);
    if (template.isBuiltIn) throw new ApiError(409, "Built-in templates cannot be deleted");

    const blockedCount = await prisma.showroom.count({
      where: {
        roomTemplateId: template.id,
        status: { in: ["DRAFT", "PUBLISHED", "UNLISTED"] },
      },
    });
    if (blockedCount > 0) {
      throw new ApiError(409, "Template is in use by active showrooms and cannot be deleted");
    }

    await prisma.roomTemplate.delete({ where: { id: template.id } });
    res.status(204).end();
  }),
);

async function requireTemplate(id) {
  const template = await prisma.roomTemplate.findUnique({
    where: { id },
    include: templateInclude,
  });
  if (!template) throw new ApiError(404, "Room template not found");
  return template;
}

export default router;
