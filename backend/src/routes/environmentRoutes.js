import express from "express";
import { serializeEnvironment } from "../lib/environmentLifecycle.js";
import { parsePagination } from "../lib/pagination.js";
import prisma from "../lib/prisma.js";
import { asyncHandler } from "../middleware/errors.js";

const router = express.Router();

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

    res.json(environments.map((environment) => serializeEnvironment(req, environment)));
  }),
);

export default router;
