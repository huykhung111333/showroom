import express from "express";
import { serializeEnvironment, setDefaultEnvironment } from "../lib/environmentLifecycle.js";
import { assertReadyAsset, resolveAssetForKey } from "../lib/assetService.js";
import { parsePagination } from "../lib/pagination.js";
import prisma from "../lib/prisma.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import {
  environmentCreateSchema,
  environmentUpdateSchema,
} from "../validation/environmentSchemas.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const environments = await prisma.environment.findMany({
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      take: limit,
      skip: offset,
      include: { hdrAsset: true },
    });
    res.json(environments.map((item) => serializeEnvironment(req, item, { admin: true })));
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const environment = await requireEnvironment(req.params.id);
    res.json(serializeEnvironment(req, environment, { admin: true }));
  }),
);

router.post(
  "/",
  validateBody(environmentCreateSchema),
  asyncHandler(async (req, res) => {
    const { hdrKey, isDefault = false, ...data } = req.validatedBody;
    const environment = await prisma.$transaction(async (tx) => {
      const count = await tx.environment.count();
      const asset = await resolveAssetForKey(hdrKey, "HDR", tx);
      const created = await tx.environment.create({
        data: {
          ...data,
          hdrUrl: asset.key,
          hdrAssetId: asset.id,
          isDefault: false,
        },
      });
      if (isDefault || count === 0) {
        await setDefaultEnvironment(tx, created.id);
      }
      return tx.environment.findUnique({
        where: { id: created.id },
        include: { hdrAsset: true },
      });
    });
    res.status(201).json(serializeEnvironment(req, environment, { admin: true }));
  }),
);

router.patch(
  "/:id",
  validateBody(environmentUpdateSchema),
  asyncHandler(async (req, res) => {
    const existing = await requireEnvironment(req.params.id);
    const { hdrKey, isDefault, ...data } = req.validatedBody;

    if (existing.isDefault && isDefault === false) {
      throw new ApiError(400, "Choose another default environment before unsetting this one");
    }

    const environment = await prisma.$transaction(async (tx) => {
      const asset = hdrKey === undefined ? null : await resolveAssetForKey(hdrKey, "HDR", tx);
      await tx.environment.update({
        where: { id: existing.id },
        data: {
          ...data,
          ...(asset ? { hdrUrl: asset.key, hdrAssetId: asset.id } : {}),
        },
      });
      if (isDefault === true || (existing.isDefault && asset)) {
        await setDefaultEnvironment(tx, existing.id);
      }
      return tx.environment.findUnique({
        where: { id: existing.id },
        include: { hdrAsset: true },
      });
    });
    res.json(serializeEnvironment(req, environment, { admin: true }));
  }),
);

router.patch(
  "/:id/hdr-asset",
  asyncHandler(async (req, res) => {
    const { assetId } = req.body ?? {};
    if (!assetId || typeof assetId !== "string") {
      throw new ApiError(400, "assetId is required");
    }

    const existing = await requireEnvironment(req.params.id);

    const newAsset = await prisma.asset.findUnique({ where: { id: assetId } });
    const assetError = assertReadyAsset(newAsset, "HDR", "HDR asset");
    if (assetError) throw new ApiError(400, assetError);

    const previousAsset = existing.hdrAsset
      ? { id: existing.hdrAsset.id, key: existing.hdrAsset.key }
      : null;

    const environment = await prisma.$transaction(async (tx) => {
      await tx.environment.update({
        where: { id: existing.id },
        data: { hdrUrl: newAsset.key, hdrAssetId: newAsset.id },
      });
      return tx.environment.findUnique({
        where: { id: existing.id },
        include: { hdrAsset: true },
      });
    });

    res.json({
      environment: serializeEnvironment(req, environment, { admin: true }),
      previousAsset,
    });
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const environment = await requireEnvironment(req.params.id);
    if (environment.isDefault) {
      throw new ApiError(409, "Default environment cannot be deleted");
    }
    await prisma.environment.delete({ where: { id: environment.id } });
    res.status(204).end();
  }),
);

async function requireEnvironment(id) {
  const environment = await prisma.environment.findUnique({
    where: { id },
    include: { hdrAsset: true },
  });
  if (!environment) {
    throw new ApiError(404, "Environment not found");
  }
  return environment;
}

export default router;
