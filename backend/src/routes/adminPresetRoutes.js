import express from "express";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errors.js";
import prisma from "../lib/prisma.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { category } = req.query;
    const where = { isBuiltIn: true };
    if (category && typeof category === "string") {
      where.category = category;
    }
    const presets = await prisma.productPreset.findMany({
      where,
      orderBy: [{ category: "asc" }, { name: "asc" }],
      select: { id: true, name: true, category: true, isBuiltIn: true, config: true, thumbnailAssetId: true },
    });
    res.json({ presets });
  }),
);

export default router;
