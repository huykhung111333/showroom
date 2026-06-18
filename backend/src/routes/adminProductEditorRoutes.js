import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import {
  upsertDraft,
  validateProductDraftForPublish,
  publishProductDraft,
  revertProductDraft,
  duplicateProduct,
  productEditorInclude,
} from "../lib/productDraftService.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";
import { serializeProduct } from "../lib/productLifecycle.js";
import { storageProvider } from "../lib/storageProvider.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

const createProductSchema = z
  .object({ name: z.string().trim().min(1).max(200) })
  .strict();

const patchDraftSchema = z
  .object({ config: z.record(z.unknown()) })
  .strict();

const duplicateSchema = z
  .object({ name: z.string().trim().min(1).max(200) })
  .strict();

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = createProductSchema.parse(req.body);
    const id = randomUUID();

    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          id,
          name: body.name,
          modelUrl: "",
          status: "DRAFT",
        },
      });

      await tx.productDraft.create({
        data: {
          id: randomUUID(),
          productId: id,
          configSnapshot: { name: body.name },
          previewToken: randomUUID(),
        },
      });

      return created;
    });

    res.status(201).json({
      id: product.id,
      name: product.name,
      status: product.status,
      editorUrl: `/admin/products/${product.id}/editor`,
    });
  }),
);

router.get(
  "/:id/editor",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: productEditorInclude,
    });
    if (!product) throw new ApiError(404, "Product not found");

    const { valid, errors, warnings } = await validateProductDraftForPublish(req.params.id);

    res.json({
      product: serializeProductForEditor(req, product),
      draft: product.draft
        ? { configSnapshot: product.draft.configSnapshot, updatedAt: product.draft.updatedAt }
        : null,
      publishedConfig: product.publishedConfig
        ? { configSnapshot: product.publishedConfig.configSnapshot, publishedAt: product.publishedConfig.publishedAt }
        : null,
      checklist: { valid, errors, warnings },
    });
  }),
);

router.patch(
  "/:id/draft",
  asyncHandler(async (req, res) => {
    const body = patchDraftSchema.parse(req.body);
    await requireProductExists(req.params.id);
    const draft = await upsertDraft(req.params.id, body.config);
    res.json({ updatedAt: draft.updatedAt });
  }),
);

router.post(
  "/:id/validate",
  asyncHandler(async (req, res) => {
    await requireProductExists(req.params.id);
    const result = await validateProductDraftForPublish(req.params.id);
    res.json(result);
  }),
);

router.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const updated = await publishProductDraft(req.params.id);
    res.json(serializeProductForEditor(req, updated));
  }),
);

router.post(
  "/:id/revert",
  asyncHandler(async (req, res) => {
    await requireProductExists(req.params.id);
    const draft = await revertProductDraft(req.params.id);
    res.json({ configSnapshot: draft.configSnapshot, updatedAt: draft.updatedAt });
  }),
);

router.post(
  "/:id/duplicate",
  asyncHandler(async (req, res) => {
    const body = duplicateSchema.parse(req.body);
    const newProduct = await duplicateProduct(req.params.id, body.name);
    res.status(201).json({
      id: newProduct.id,
      name: newProduct.name,
      status: newProduct.status,
      editorUrl: `/admin/products/${newProduct.id}/editor`,
    });
  }),
);

async function requireProductExists(id) {
  const product = await prisma.product.findUnique({ where: { id }, select: { id: true } });
  if (!product) throw new ApiError(404, "Product not found");
  return product;
}

function serializeProductForEditor(req, product) {
  const base = serializeProduct(req, product);
  return {
    ...base,
    thumbnailAssetId: product.thumbnailAssetId ?? null,
    thumbnailUrl: product.thumbnailAsset
      ? storageProvider.resolvePublicUrl(product.thumbnailAsset.key, req)
      : null,
    environmentConfig: product.environmentConfig ?? null,
    floorConfig: product.floorConfig ?? null,
    lightingConfig: product.lightingConfig ?? null,
    cameraConfig: product.cameraConfig ?? null,
    introConfig: product.introConfig ?? null,
  };
}

export default router;
