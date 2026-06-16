import express from "express";
import prisma from "../lib/prisma.js";
import { showroomPublicInclude, serializeShowroom } from "../lib/showroomService.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";
import { parsePagination } from "../lib/pagination.js";

const router = express.Router();

// ─── Public list (PUBLISHED only) ─────────────────────────────────────────────

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);

    const [showrooms, total] = await Promise.all([
      prisma.showroom.findMany({
        where: { status: "PUBLISHED" },
        include: {
          thumbnailAsset: { select: { id: true, key: true } },
          _count: { select: { products: true } },
        },
        orderBy: { publishedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.showroom.count({ where: { status: "PUBLISHED" } }),
    ]);

    res.json({
      data: showrooms.map((s) => serializeShowroom(s, req)),
      total,
      limit,
      offset,
    });
  }),
);

// ─── Public detail (PUBLISHED or valid preview token) ─────────────────────────

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { preview } = req.query;

    let showroom = await prisma.showroom.findUnique({
      where: { id },
      include: showroomPublicInclude,
    });

    if (!showroom) throw new ApiError(404, "Showroom not found");

    // Preview token is checked first so a working copy is served even when the
    // showroom is PUBLISHED and would otherwise return live data.
    if (preview) {
      const draft = await prisma.showroomDraft.findFirst({
        where: { showroomId: id, previewToken: preview },
      });
      if (draft) {
        if (draft.previewTokenExpiresAt && draft.previewTokenExpiresAt < new Date()) {
          throw new ApiError(410, "Preview link has expired");
        }
        res.set("Referrer-Policy", "no-referrer");
        const snapshotShowroom = { ...showroom, ...draft.snapshot, id };
        return res.json(serializeShowroom(snapshotShowroom, req));
      }
    }

    // UNLISTED is accessible by direct URL but excluded from the public listing.
    if (showroom.status === "PUBLISHED" || showroom.status === "UNLISTED") {
      return res.json(serializeShowroom(showroom, req));
    }

    throw new ApiError(404, "Showroom not found");
  }),
);

export default router;
