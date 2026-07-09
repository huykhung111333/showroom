import express from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import { assertReadyAsset } from "../lib/assetService.js";
import { serializeTemplate } from "../lib/showroomService.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { requireSystemManageForMutations } from "../middleware/authz.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
router.use(requireSystemManageForMutations);

const templateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  isBuiltIn: z.boolean().optional(),
  modelAssetId: z.string().optional().nullable(),
  thumbnailAssetId: z.string().optional().nullable(),
  metadata: z.record(z.unknown()).optional().nullable(),
}).strict();

const patchTemplateSchema = templateSchema.partial();

const include = { modelAsset: true, thumbnailAsset: true };

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const templates = await prisma.showroomTemplate.findMany({
      include,
      orderBy: [{ isBuiltIn: "desc" }, { name: "asc" }],
    });
    res.json(templates.map((template) => serializeTemplate(req, template)));
  }),
);

router.post(
  "/",
  validateBody(templateSchema),
  asyncHandler(async (req, res) => {
    await validateAssetRefs(req.validatedBody);
    const template = await prisma.showroomTemplate.create({
      data: req.validatedBody,
      include,
    });
    res.status(201).json(serializeTemplate(req, template));
  }),
);

router.patch(
  "/:id",
  validateBody(patchTemplateSchema),
  asyncHandler(async (req, res) => {
    const existing = await prisma.showroomTemplate.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new ApiError(404, "Showroom template not found");
    await validateAssetRefs(req.validatedBody);
    const template = await prisma.showroomTemplate.update({
      where: { id: existing.id },
      data: req.validatedBody,
      include,
    });
    res.json(serializeTemplate(req, template));
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = await prisma.showroomTemplate.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { showrooms: true } } },
    });
    if (!existing) throw new ApiError(404, "Showroom template not found");
    if (existing.isBuiltIn) throw new ApiError(409, "Built-in templates cannot be deleted");
    if (existing._count.showrooms > 0) throw new ApiError(409, "Template is used by showrooms");
    await prisma.showroomTemplate.delete({ where: { id: existing.id } });
    res.status(204).end();
  }),
);

async function validateAssetRefs(input) {
  if (input.modelAssetId) {
    const asset = await prisma.asset.findUnique({ where: { id: input.modelAssetId } });
    const error = assertReadyAsset(asset, "MODEL", "template model");
    if (error) throw new ApiError(400, error);
  }
  if (input.thumbnailAssetId) {
    const asset = await prisma.asset.findUnique({ where: { id: input.thumbnailAssetId } });
    const error = assertReadyAsset(asset, "IMAGE", "template thumbnail");
    if (error) throw new ApiError(400, error);
  }
}

export default router;
