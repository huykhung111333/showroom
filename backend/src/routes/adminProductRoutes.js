import express from "express";
import { parsePagination } from "../lib/pagination.js";
import prisma from "../lib/prisma.js";
import {
  assertProductCanBePublished,
  productConfigInclude,
  serializeProduct,
} from "../lib/productLifecycle.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const products = await prisma.product.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
      include: { modelAsset: true },
    });

    res.json(products.map((product) => serializeProduct(req, product)));
  }),
);

router.get(
  "/:id/config",
  asyncHandler(async (req, res) => {
    const product = await findProductConfig(req.params.id);
    res.json(serializeProduct(req, product));
  }),
);

router.patch(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const product = await findProductConfig(req.params.id);
    assertProductCanBePublished(product);

    const updated = await prisma.product.update({
      where: { id: product.id },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
      include: { modelAsset: true },
    });

    res.json(serializeProduct(req, updated));
  }),
);

router.patch(
  "/:id/unpublish",
  asyncHandler(async (req, res) => {
    const product = await requireProduct(req.params.id);
    const updated = await prisma.product.update({
      where: { id: product.id },
      data: {
        status: "DRAFT",
        publishedAt: null,
      },
      include: { modelAsset: true },
    });

    res.json(serializeProduct(req, updated));
  }),
);

router.patch(
  "/:id/archive",
  asyncHandler(async (req, res) => {
    const product = await requireProduct(req.params.id);
    const updated = await prisma.product.update({
      where: { id: product.id },
      data: {
        status: "ARCHIVED",
        publishedAt: null,
      },
      include: { modelAsset: true },
    });

    res.json(serializeProduct(req, updated));
  }),
);

async function findProductConfig(id) {
  const product = await prisma.product.findUnique({
    where: { id },
    include: productConfigInclude,
  });

  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  return product;
}

async function requireProduct(id) {
  const product = await prisma.product.findUnique({ where: { id } });

  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  return product;
}

export default router;
