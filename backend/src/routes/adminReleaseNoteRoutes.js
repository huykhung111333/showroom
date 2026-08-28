import express from "express";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import {
  releaseNoteInclude,
  serializeAdminReleaseNote,
  syncReleaseNoteImages,
} from "../lib/releaseNotes.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { requireSystemRole } from "../middleware/authz.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { releaseNoteCreateSchema, releaseNoteUpdateSchema } from "../validation/releaseNoteSchemas.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
router.use(requireSystemRole("SYSTEM_ADMIN"));

router.get(
  "/",
  asyncHandler(async (req, res) => {
    if (req.query.status && !["DRAFT", "PUBLISHED", "ARCHIVED"].includes(req.query.status)) {
      throw new ApiError(400, "Invalid release note status filter");
    }
    const { limit, offset } = parsePagination(req.query);
    const where = req.query.status ? { status: req.query.status } : {};
    const [notes, total] = await Promise.all([
      prisma.releaseNote.findMany({
        where,
        include: releaseNoteInclude,
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
      }),
      prisma.releaseNote.count({ where }),
    ]);
    res.json({ data: notes.map(serializeAdminReleaseNote), total, limit, offset });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const note = await prisma.releaseNote.findUnique({ where: { id: req.params.id }, include: releaseNoteInclude });
    if (!note) throw new ApiError(404, "Release note not found");
    res.json(serializeAdminReleaseNote(note));
  }),
);

router.post(
  "/",
  validateBody(releaseNoteCreateSchema),
  asyncHandler(async (req, res) => {
    const note = await prisma.$transaction(async (tx) => {
      const created = await tx.releaseNote.create({
        data: {
          title: req.validatedBody.title,
          body: req.validatedBody.body,
          createdByUserId: req.actor.userId ?? null,
        },
      });
      await syncReleaseNoteImages(tx, created.id, created.body);
      return tx.releaseNote.findUniqueOrThrow({ where: { id: created.id }, include: releaseNoteInclude });
    });
    res.status(201).json(serializeAdminReleaseNote(note));
  }),
);

router.patch(
  "/:id",
  validateBody(releaseNoteUpdateSchema),
  asyncHandler(async (req, res) => {
    const note = await prisma.$transaction(async (tx) => {
      const existing = await tx.releaseNote.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new ApiError(404, "Release note not found");
      if (existing.status !== "DRAFT") throw new ApiError(409, "Published release notes are immutable");
      const body = req.validatedBody.body ?? existing.body;
      const updated = await tx.releaseNote.update({
        where: { id: existing.id },
        data: { ...req.validatedBody, body },
      });
      if (req.validatedBody.body !== undefined) await syncReleaseNoteImages(tx, updated.id, body);
      return tx.releaseNote.findUniqueOrThrow({ where: { id: updated.id }, include: releaseNoteInclude });
    });
    res.json(serializeAdminReleaseNote(note));
  }),
);

router.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    const note = await prisma.$transaction(async (tx) => {
      const existing = await tx.releaseNote.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new ApiError(404, "Release note not found");
      if (existing.status !== "DRAFT") throw new ApiError(409, `Release note is already ${existing.status.toLowerCase()}`);
      await syncReleaseNoteImages(tx, existing.id, existing.body);
      await tx.releaseNote.update({
        where: { id: existing.id },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      });
      return tx.releaseNote.findUniqueOrThrow({ where: { id: existing.id }, include: releaseNoteInclude });
    });
    res.json(serializeAdminReleaseNote(note));
  }),
);

router.post(
  "/:id/archive",
  asyncHandler(async (req, res) => {
    const note = await prisma.releaseNote.findUnique({ where: { id: req.params.id } });
    if (!note) throw new ApiError(404, "Release note not found");
    if (note.status !== "PUBLISHED") throw new ApiError(409, "Only published release notes can be archived");
    const archived = await prisma.releaseNote.update({
      where: { id: note.id },
      data: { status: "ARCHIVED", archivedAt: new Date() },
      include: releaseNoteInclude,
    });
    res.json(serializeAdminReleaseNote(archived));
  }),
);

export default router;
