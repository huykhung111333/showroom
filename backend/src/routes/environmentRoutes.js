import express from "express";
import { parsePagination } from "../lib/pagination.js";
import prisma from "../lib/prisma.js";
import { toStorageUrl } from "../lib/storage.js";
import { asyncHandler } from "../middleware/errors.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const environments = await prisma.environment.findMany({
      orderBy: { createdAt: "asc" },
      take: limit,
      skip: offset,
    });

    res.json(
      environments.map((environment) => ({
        ...environment,
        // Environment records also store asset keys, not backend-specific URLs.
        hdrUrl: toStorageUrl(req, environment.hdrUrl),
      })),
    );
  }),
);

export default router;
