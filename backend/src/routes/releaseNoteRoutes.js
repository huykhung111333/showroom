import express from "express";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import { releaseNoteInclude, serializePublicReleaseNote } from "../lib/releaseNotes.js";
import { asyncHandler } from "../middleware/errors.js";

const router = express.Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const where = { status: "PUBLISHED" };
    const [notes, total] = await Promise.all([
      prisma.releaseNote.findMany({
        where,
        include: releaseNoteInclude,
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
      }),
      prisma.releaseNote.count({ where }),
    ]);

    // A newly published note must become discoverable on the visitor's next
    // home-page load; it is intentionally not served from a stale HTTP cache.
    res.set("Cache-Control", "no-store");
    res.json({ data: notes.map((note) => serializePublicReleaseNote(req, note)), total, limit, offset });
  }),
);

export default router;
