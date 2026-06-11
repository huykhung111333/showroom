import express from "express";
import { parsePagination } from "../lib/pagination.js";
import prisma from "../lib/prisma.js";
import { toStorageUrl } from "../lib/storage.js";
import { requireAdminApiKey } from "../middleware/auth.js";
import {
  ApiError,
  asyncHandler,
  validateBody,
} from "../middleware/errors.js";
import {
  colorCreateSchema,
  colorUpdateSchema,
  hotspotCreateSchema,
  hotspotUpdateSchema,
  materialCreateSchema,
  materialUpdateSchema,
  productCreateSchema,
  productUpdateSchema,
  tourStepCreateSchema,
  tourStepUpdateSchema,
} from "../validation/productSchemas.js";

const router = express.Router();
router.use(requireAdminApiKey);

const serializeProduct = (req, product) => ({
  ...product,
  modelUrl: toStorageUrl(req, product.modelUrl),
});

const requireProduct = async (id) => {
  const product = await prisma.product.findUnique({ where: { id } });

  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  return product;
};

const requireHotspotForProduct = async (productId, hotspotId) => {
  if (!hotspotId) {
    return;
  }

  const hotspot = await prisma.hotspot.findFirst({
    where: { id: hotspotId, productId },
    select: { id: true },
  });

  if (!hotspot) {
    throw new ApiError(400, "Hotspot must belong to the same product");
  }
};

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const products = await prisma.product.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    });

    res.json(products.map((product) => serializeProduct(req, product)));
  }),
);

router.post(
  "/",
  validateBody(productCreateSchema),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.create({ data: req.validatedBody });
    res.status(201).json(serializeProduct(req, product));
  }),
);

router.get(
  "/:id/config",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: {
        hotspots: { orderBy: { createdAt: "asc" } },
        tourSteps: { orderBy: { order: "asc" } },
        colors: { orderBy: { createdAt: "asc" } },
        materials: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!product) {
      throw new ApiError(404, "Product not found");
    }

    res.json(serializeProduct(req, product));
  }),
);

const resources = [
  {
    path: "hotspots",
    delegate: prisma.hotspot,
    createSchema: hotspotCreateSchema,
    updateSchema: hotspotUpdateSchema,
    orderBy: { createdAt: "asc" },
  },
  {
    path: "tour-steps",
    delegate: prisma.tourStep,
    createSchema: tourStepCreateSchema,
    updateSchema: tourStepUpdateSchema,
    orderBy: { order: "asc" },
    beforeWrite: requireHotspotForProduct,
  },
  {
    path: "colors",
    delegate: prisma.productColor,
    createSchema: colorCreateSchema,
    updateSchema: colorUpdateSchema,
    orderBy: { createdAt: "asc" },
  },
  {
    path: "materials",
    delegate: prisma.productMaterial,
    createSchema: materialCreateSchema,
    updateSchema: materialUpdateSchema,
    orderBy: { createdAt: "asc" },
  },
];

resources.forEach(
  ({ path, delegate, createSchema, updateSchema, orderBy, beforeWrite }) => {
    router.get(
      `/:id/${path}`,
      asyncHandler(async (req, res) => {
        const { limit, offset } = parsePagination(req.query);
        await requireProduct(req.params.id);
        const records = await delegate.findMany({
          where: { productId: req.params.id },
          orderBy,
          take: limit,
          skip: offset,
        });
        res.json(records);
      }),
    );

    router.post(
      `/:id/${path}`,
      validateBody(createSchema),
      asyncHandler(async (req, res) => {
        await requireProduct(req.params.id);
        await beforeWrite?.(req.params.id, req.validatedBody.hotspotId);
        const record = await delegate.create({
          data: { ...req.validatedBody, productId: req.params.id },
        });
        res.status(201).json(record);
      }),
    );

    router.patch(
      `/:id/${path}/:recordId`,
      validateBody(updateSchema),
      asyncHandler(async (req, res) => {
        await requireProduct(req.params.id);
        const existing = await delegate.findFirst({
          where: { id: req.params.recordId, productId: req.params.id },
        });

        if (!existing) {
          throw new ApiError(404, "Product config record not found");
        }

        await beforeWrite?.(req.params.id, req.validatedBody.hotspotId);
        const record = await delegate.update({
          where: { id: req.params.recordId },
          data: req.validatedBody,
        });
        res.json(record);
      }),
    );

    router.delete(
      `/:id/${path}/:recordId`,
      asyncHandler(async (req, res) => {
        await requireProduct(req.params.id);
        const result = await delegate.deleteMany({
          where: { id: req.params.recordId, productId: req.params.id },
        });

        if (result.count === 0) {
          throw new ApiError(404, "Product config record not found");
        }

        res.status(204).end();
      }),
    );
  },
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const product = await requireProduct(req.params.id);
    res.json(serializeProduct(req, product));
  }),
);

router.patch(
  "/:id",
  validateBody(productUpdateSchema),
  asyncHandler(async (req, res) => {
    await requireProduct(req.params.id);
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data: req.validatedBody,
    });
    res.json(serializeProduct(req, product));
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await requireProduct(req.params.id);
    await prisma.product.delete({ where: { id: req.params.id } });
    res.status(204).end();
  }),
);

export default router;
