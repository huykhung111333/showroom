import express from "express";
import prisma from "../lib/prisma.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { requireSystemManageForMutations } from "../middleware/authz.js";
import { asyncHandler } from "../middleware/errors.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
router.use(requireSystemManageForMutations);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const category = typeof req.query.category === "string" && req.query.category.trim()
      ? req.query.category.trim()
      : null;

    if (!prisma.productPreset) {
      res.json({ presets: [] });
      return;
    }

    const presets = await prisma.productPreset.findMany({
      where: category ? { category } : undefined,
      orderBy: [{ isBuiltIn: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        category: true,
        isBuiltIn: true,
        config: true,
        thumbnailAssetId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    res.json({ presets });
  }),
);

export default router;
