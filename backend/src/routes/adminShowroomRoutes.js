import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import {
  createDefaultShowroomConfig,
  createShowroomDraft,
  patchShowroomDraft,
  publishShowroomDraft,
  serializeShowroomConfig,
  serializeShowroom,
  showroomInclude,
  transitionShowroomStatus,
  validateShowroomDraftForPublish,
} from "../lib/showroomService.js";
import { statusCounts } from "../lib/statusCounts.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";

const SHOWROOM_STATUSES = ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"];

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: z.string().trim().min(1).max(220).optional(),
  description: z.string().max(2000).optional().nullable(),
  spaceType: z.enum(["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"]).optional(),
  templateId: z.string().optional().nullable(),
}).strict();

const patchDraftSchema = z.object({
  config: z.record(z.unknown()),
  version: z.number().int().min(1).optional(),
}).strict();

const duplicateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
}).strict();

const statusSchema = z.object({
  status: z.enum(["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"]),
}).strict();

router.get(
  "/status-counts",
  asyncHandler(async (req, res) => {
    res.json(await statusCounts(prisma.showroom, SHOWROOM_STATUSES));
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const where = {
      ...(req.query.status ? { status: req.query.status } : {}),
      ...(req.query.spaceType ? { spaceType: req.query.spaceType } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.showroom.findMany({
        where,
        include: showroomInclude,
        orderBy: { updatedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.showroom.count({ where }),
    ]);
    res.json({ data: items.map((item) => serializeShowroom(req, item)), total, limit, offset });
  }),
);

router.post(
  "/",
  validateBody(createSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody;
    const id = randomUUID();
    const slug = await uniqueSlug(body.slug || body.name);
    const showroom = await prisma.$transaction(async (tx) => {
      const created = await tx.showroom.create({
        data: {
          id,
          name: body.name,
          slug,
          description: body.description ?? null,
          spaceType: body.spaceType ?? "INFINITE_STUDIO",
          templateId: body.templateId ?? null,
        },
        include: showroomInclude,
      });
      await tx.showroomDraft.create({
        data: {
          id: randomUUID(),
          showroomId: created.id,
          previewToken: randomUUID(),
          configSnapshot: createDefaultShowroomConfig(created),
        },
      });
      return tx.showroom.findUnique({ where: { id: created.id }, include: showroomInclude });
    });
    res.status(201).json(serializeShowroom(req, showroom));
  }),
);

router.get(
  "/:id/editor",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);
    if (!showroom.draft) {
      await createShowroomDraft(showroom.id);
    }
    const refreshed = await requireShowroom(req.params.id);
    res.json({
      showroom: serializeShowroom(req, refreshed),
      draft: refreshed.draft
        ? {
            configSnapshot: serializeShowroomConfig(req, refreshed.draft.configSnapshot),
            version: refreshed.draft.version,
            updatedAt: refreshed.draft.updatedAt,
            previewToken: refreshed.draft.previewToken,
          }
        : null,
      publishedConfig: refreshed.publishedConfig
        ? {
            configSnapshot: serializeShowroomConfig(req, refreshed.publishedConfig.configSnapshot),
            publishedAt: refreshed.publishedConfig.publishedAt,
          }
        : null,
      checklist: null,
    });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(serializeShowroom(req, await requireShowroom(req.params.id)));
  }),
);

router.patch(
  "/:id/draft",
  validateBody(patchDraftSchema),
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id);
    const draft = await patchShowroomDraft(req.params.id, req.validatedBody.config, req.validatedBody.version);
    res.json({
      configSnapshot: serializeShowroomConfig(req, draft.configSnapshot),
      version: draft.version,
      updatedAt: draft.updatedAt,
    });
  }),
);

router.post(
  "/:id/validate",
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id);
    res.json(await validateShowroomDraftForPublish(req.params.id));
  }),
);

router.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id);
    const updated = await publishShowroomDraft(req.params.id);
    res.json(serializeShowroom(req, updated));
  }),
);

router.post(
  "/:id/status",
  validateBody(statusSchema),
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id);
    const updated = await transitionShowroomStatus(req.params.id, req.validatedBody.status);
    res.json(serializeShowroom(req, updated));
  }),
);

router.post(
  "/:id/duplicate",
  validateBody(duplicateSchema),
  asyncHandler(async (req, res) => {
    const source = await requireShowroom(req.params.id);
    const sourceConfig = source.draft?.configSnapshot ?? source.publishedConfig?.configSnapshot ?? createDefaultShowroomConfig(source);
    const name = req.validatedBody.name || `Copy of ${source.name}`;
    const id = randomUUID();
    const showroom = await prisma.$transaction(async (tx) => {
      const created = await tx.showroom.create({
        data: {
          id,
          name,
          slug: await uniqueSlug(name),
          description: source.description,
          status: "DRAFT",
          spaceType: source.spaceType,
          templateId: source.templateId,
          roomConfig: source.roomConfig,
          lightingConfig: source.lightingConfig,
          backgroundConfig: source.backgroundConfig,
          floorConfig: source.floorConfig,
          wallConfig: source.wallConfig,
          startCamera: source.startCamera,
          introConfig: source.introConfig,
          uiConfig: source.uiConfig,
        },
      });
      await tx.showroomDraft.create({
        data: {
          id: randomUUID(),
          showroomId: created.id,
          previewToken: randomUUID(),
          configSnapshot: { ...sourceConfig, name, slug: created.slug, status: "DRAFT" },
        },
      });
      return tx.showroom.findUnique({ where: { id: created.id }, include: showroomInclude });
    });
    res.status(201).json(serializeShowroom(req, showroom));
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id);
    if (!["DRAFT", "ARCHIVED"].includes(showroom.status)) {
      throw new ApiError(409, "Only DRAFT or ARCHIVED showrooms can be deleted");
    }
    await prisma.showroom.delete({ where: { id: showroom.id } });
    res.status(204).end();
  }),
);

async function requireShowroom(id) {
  const showroom = await prisma.showroom.findUnique({
    where: { id },
    include: showroomInclude,
  });
  if (!showroom) throw new ApiError(404, "Showroom not found");
  return showroom;
}

async function uniqueSlug(input) {
  const base = slugify(input) || `showroom-${Date.now()}`;
  let slug = base;
  let i = 2;
  while (await prisma.showroom.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${base}-${i++}`;
  }
  return slug;
}

function slugify(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 180);
}

export default router;
