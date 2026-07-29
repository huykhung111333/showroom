import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import {
  createDefaultShowroomConfig,
  createShowroomDraft,
  patchShowroomDraft,
  preflightShowroomPublishAssets,
  preloadEnvironmentsForShowrooms,
  publishShowroomDraft,
  serializeShowroomConfig,
  serializeShowroom,
  showroomInclude,
  transitionShowroomStatus,
  validateShowroomDraftForPublish,
} from "../lib/showroomService.js";
import { statusCounts } from "../lib/statusCounts.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { assertResourceAccess, requirePermission } from "../middleware/authz.js";
import { hasPermission, resourceScopeWhere } from "../lib/authz.js";
import { PERMISSIONS } from "../lib/permissions.js";
import { computeDraftHash, createReview, listReviewsForTarget, markStaleIfDraftChanged } from "../lib/publishReviewService.js";
import { createPreviewToken, rotatePreviewToken } from "../lib/previewTokenService.js";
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

const reviewCommentSchema = z.object({ comment: z.string().trim().max(2000).optional() }).strict();

const statusSchema = z.object({
  status: z.enum(["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"]),
}).strict();

router.get(
  "/status-counts",
  asyncHandler(async (req, res) => {
    res.json(await statusCounts(prisma.showroom, SHOWROOM_STATUSES, resourceScopeWhere(req.actor)));
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    // Combined via AND (not a flat spread) because resourceScopeWhere() and the
    // q-search condition below each need their own OR clause — spreading both
    // into one object literal would have the later `OR` key silently overwrite
    // the tenant-scoping one, leaking cross-org results to a searching org actor.
    const where = {
      AND: [
        resourceScopeWhere(req.actor),
        ...(req.query.status ? [{ status: req.query.status }] : []),
        ...(req.query.spaceType ? [{ spaceType: req.query.spaceType }] : []),
        ...(q
          ? [{
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { id: { contains: q, mode: "insensitive" } },
                { slug: { contains: q, mode: "insensitive" } },
              ],
            }]
          : []),
      ],
    };
    // Sort from an allowlist only — never interpolate arbitrary columns.
    const SORT_FIELDS = new Set(["name", "status", "createdAt", "updatedAt"]);
    const sortField = SORT_FIELDS.has(String(req.query.sort)) ? String(req.query.sort) : "updatedAt";
    const sortOrder = req.query.order === "asc" ? "asc" : "desc";
    // A single-column sort ties on repeated values (e.g. many showrooms
    // sharing a status), which reshuffles rows across offset pages. Break
    // ties on the unique id so pagination stays stable regardless of
    // sortField — same convention as Organizations/Users/Assets/Products.
    const orderBy = [{ [sortField]: sortOrder }, { id: "asc" }];
    const [items, total] = await Promise.all([
      prisma.showroom.findMany({
        where,
        include: showroomInclude,
        orderBy,
        take: limit,
        skip: offset,
      }),
      prisma.showroom.count({ where }),
    ]);
    const environmentCache = await preloadEnvironmentsForShowrooms(items);
    const data = await Promise.all(items.map((item) => serializeShowroom(req, item, { environmentCache })));
    res.json({ data, total, limit, offset });
  }),
);

router.post(
  "/",
  requirePermission(PERMISSIONS.ORG_CONTENT_WRITE),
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
          organizationId: req.actor?.organizationId ?? null,
          createdByUserId: req.actor?.userId ?? null,
        },
        include: showroomInclude,
      });
      await tx.showroomDraft.create({
        data: {
          id: randomUUID(),
          showroomId: created.id,
          ...createPreviewToken(),
          configSnapshot: createDefaultShowroomConfig(created),
        },
      });
      return tx.showroom.findUnique({ where: { id: created.id }, include: showroomInclude });
    });
    res.status(201).json(await serializeShowroom(req, showroom));
  }),
);

router.get(
  "/:id/editor",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id, req.actor, "read");
    if (!showroom.draft) {
      await createShowroomDraft(showroom.id);
    }
    const refreshed = await requireShowroom(req.params.id, req.actor, "read");
    // serializeShowroom() already resolves draft/publishedConfig config
    // snapshots (with includeDraft defaulting to true) — reuse them here
    // instead of re-running the same environment lookups a second time.
    const showroomJson = await serializeShowroom(req, refreshed);
    res.json({
      showroom: showroomJson,
      draft: showroomJson.draft,
      publishedConfig: showroomJson.publishedConfig,
      checklist: null,
    });
  }),
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(await serializeShowroom(req, await requireShowroom(req.params.id, req.actor, "read")));
  }),
);

router.patch(
  "/:id/draft",
  validateBody(patchDraftSchema),
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "write");
    const draft = await patchShowroomDraft(req.params.id, req.validatedBody.config, req.validatedBody.version, req.actor);
    await markStaleIfDraftChanged("SHOWROOM", req.params.id, computeDraftHash(draft.configSnapshot));
    res.json({
      configSnapshot: await serializeShowroomConfig(req, draft.configSnapshot),
      version: draft.version,
      updatedAt: draft.updatedAt,
    });
  }),
);

router.post(
  "/:id/validate",
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "read");
    await preflightShowroomPublishAssets(req.params.id);
    res.json(await validateShowroomDraftForPublish(req.params.id, req.actor));
  }),
);

// Rotate the draft preview token: mint a new value + expiry so any previously
// shared preview URL stops working. Write access required.
router.post(
  "/:id/preview/rotate",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id, req.actor, "write");
    if (!showroom.draft) throw new ApiError(404, "Showroom draft not found");
    const rotated = await rotatePreviewToken(prisma.showroomDraft, { showroomId: showroom.id });
    res.json({
      previewToken: rotated.previewToken,
      previewTokenExpiresAt: rotated.previewTokenExpiresAt,
    });
  }),
);

router.get(
  "/:id/reviews",
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "read");
    res.json(await listReviewsForTarget("SHOWROOM", req.params.id));
  }),
);

router.post(
  "/:id/reviews",
  requirePermission(PERMISSIONS.ORG_CONTENT_SUBMIT_PUBLISH),
  validateBody(reviewCommentSchema),
  asyncHandler(async (req, res) => {
    const showroom = await prisma.showroom.findUnique({
      where: { id: req.params.id },
      include: { draft: true, organization: true },
    });
    assertResourceAccess(req.actor, showroom, "read", "Showroom");
    if (!showroom.organizationId || showroom.organization?.publishPolicy !== "REQUIRE_APPROVAL") {
      throw new ApiError(400, "This showroom does not use the publish review workflow");
    }

    await preflightShowroomPublishAssets(showroom.id);
    const { valid, errors, warnings } = await validateShowroomDraftForPublish(showroom.id, req.actor);
    if (!valid) {
      throw new ApiError(400, "Showroom cannot be submitted for review", { validationErrors: errors });
    }

    const review = await createReview({
      targetType: "SHOWROOM",
      targetId: showroom.id,
      organizationId: showroom.organizationId,
      submittedByUserId: req.actor.userId,
      draftHash: computeDraftHash(showroom.draft?.configSnapshot ?? {}),
      checklistSnapshot: { valid, errors, warnings },
      submitComment: req.validatedBody.comment,
    });
    res.status(201).json(review);
  }),
);

router.post(
  "/:id/reviews/:reviewId/approve",
  asyncHandler(async (req, res) => {
    const { showroom, review } = await loadShowroomReview(req.params.id, req.params.reviewId, req.actor, { includeDraft: true });
    if (!canReview(req.actor)) {
      throw new ApiError(403, "Insufficient permissions");
    }

    if (review.status !== "SUBMITTED") {
      throw new ApiError(409, `Review is ${review.status.toLowerCase()}, not awaiting approval`);
    }

    const currentHash = computeDraftHash(showroom.draft?.configSnapshot ?? {});
    if (currentHash !== review.draftHash) {
      await prisma.publishReview.update({ where: { id: review.id }, data: { status: "STALE" } });
      throw new ApiError(409, "The draft has changed since this review was submitted");
    }

    // publishShowroomDraft opens its own internal transaction — see the
    // matching comment on the Product approve route for why this can't be
    // nested inside an outer transaction.
    await publishShowroomDraft(req.params.id, req.actor);
    const updatedReview = await prisma.publishReview.update({
      where: { id: review.id },
      data: {
        status: "PUBLISHED",
        reviewedByUserId: req.actor.userId,
        reviewedAt: new Date(),
        publishedAt: new Date(),
      },
    });
    res.json(updatedReview);
  }),
);

router.post(
  "/:id/reviews/:reviewId/reject",
  validateBody(reviewCommentSchema),
  asyncHandler(async (req, res) => {
    const { review } = await loadShowroomReview(req.params.id, req.params.reviewId, req.actor);
    if (!canReview(req.actor)) {
      throw new ApiError(403, "Insufficient permissions");
    }
    if (review.status !== "SUBMITTED") {
      throw new ApiError(409, `Review is ${review.status.toLowerCase()}, not awaiting a decision`);
    }

    const updated = await prisma.publishReview.update({
      where: { id: review.id },
      data: {
        status: "REJECTED",
        reviewedByUserId: req.actor.userId,
        reviewedAt: new Date(),
        reviewComment: req.validatedBody.comment ?? null,
      },
    });
    res.json(updated);
  }),
);

router.post(
  "/:id/reviews/:reviewId/cancel",
  asyncHandler(async (req, res) => {
    const { review } = await loadShowroomReview(req.params.id, req.params.reviewId, req.actor);
    const isSubmitter = review.submittedByUserId === req.actor.userId;
    if (!isSubmitter && !canReview(req.actor)) {
      throw new ApiError(403, "Insufficient permissions");
    }
    if (review.status !== "SUBMITTED") {
      throw new ApiError(409, `Review is ${review.status.toLowerCase()}, not awaiting a decision`);
    }

    const updated = await prisma.publishReview.update({
      where: { id: review.id },
      data: { status: "CANCELED", reviewedByUserId: req.actor.userId, reviewedAt: new Date() },
    });
    res.json(updated);
  }),
);

router.post(
  "/:id/reviews/:reviewId/override-publish",
  requirePermission(PERMISSIONS.SYSTEM_PUBLISH_OVERRIDE),
  asyncHandler(async (req, res) => {
    const { review } = await loadShowroomReview(req.params.id, req.params.reviewId, req.actor);
    if (review.status === "PUBLISHED" || review.status === "CANCELED") {
      throw new ApiError(409, `Review is already ${review.status.toLowerCase()}`);
    }

    await publishShowroomDraft(req.params.id, req.actor);
    const updated = await prisma.publishReview.update({
      where: { id: review.id },
      data: {
        status: "PUBLISHED",
        reviewedByUserId: req.actor.userId,
        reviewedAt: new Date(),
        publishedAt: new Date(),
      },
    });
    res.json(updated);
  }),
);

router.post(
  "/:id/publish",
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "publish");
    const updated = await publishShowroomDraft(req.params.id, req.actor);
    res.json(await serializeShowroom(req, updated));
  }),
);

router.post(
  "/:id/status",
  validateBody(statusSchema),
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "write");
    const updated = await transitionShowroomStatus(req.params.id, req.validatedBody.status);
    res.json(await serializeShowroom(req, updated));
  }),
);

router.post(
  "/:id/duplicate",
  requirePermission(PERMISSIONS.ORG_CONTENT_WRITE),
  validateBody(duplicateSchema),
  asyncHandler(async (req, res) => {
    const source = await requireShowroom(req.params.id, req.actor, "read");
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
          organizationId: req.actor?.organizationId ?? null,
          createdByUserId: req.actor?.userId ?? null,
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
          ...createPreviewToken(),
          configSnapshot: { ...sourceConfig, name, slug: created.slug, status: "DRAFT" },
        },
      });
      return tx.showroom.findUnique({ where: { id: created.id }, include: showroomInclude });
    });
    res.status(201).json(await serializeShowroom(req, showroom));
  }),
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id, req.actor, "write");
    if (!["DRAFT", "ARCHIVED"].includes(showroom.status)) {
      throw new ApiError(409, "Only DRAFT or ARCHIVED showrooms can be deleted");
    }
    await prisma.showroom.delete({ where: { id: showroom.id } });
    res.status(204).end();
  }),
);

async function requireShowroom(id, actor, action = "read") {
  const showroom = await prisma.showroom.findUnique({
    where: { id },
    include: showroomInclude,
  });
  assertResourceAccess(actor, showroom, action, "Showroom");
  return showroom;
}

/**
 * Load a showroom + one of its reviews together, enforcing that the review
 * really belongs to this showroom and that the actor may see both (404s for
 * cross-org rather than leaking existence). Mirrors
 * adminProductEditorRoutes.js's loadProductReview.
 */
async function loadShowroomReview(showroomId, reviewId, actor, { includeDraft = false } = {}) {
  const showroom = await prisma.showroom.findUnique({
    where: { id: showroomId },
    include: includeDraft ? { draft: true } : undefined,
  });
  assertResourceAccess(actor, showroom, "read", "Showroom");

  const review = await prisma.publishReview.findUnique({ where: { id: reviewId } });
  if (!review || review.targetType !== "SHOWROOM" || review.targetId !== showroom.id) {
    throw new ApiError(404, "Review not found");
  }
  assertResourceAccess(actor, review, "read", "Review");

  return { showroom, review };
}

function canReview(actor) {
  return hasPermission(actor, PERMISSIONS.ORG_CONTENT_REVIEW_PUBLISH) || hasPermission(actor, PERMISSIONS.SYSTEM_PUBLISH_REVIEW);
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
    // Transliterate diacritics (e.g. Vietnamese "Phòng trưng bày" → "phong
    // trung bay") before stripping, so accented names don't collapse into a
    // string of hyphens like "ph-ng-tr-ng-b-y".
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 180);
}

export default router;
