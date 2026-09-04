import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import {
  createDefaultShowroomConfig,
  createShowroomDraft,
  loadShowroomDraftCandidate,
  lockShowroomDraftCandidate,
  preloadSnapshotPlacementResourcesForShowrooms,
  listShowroomDraftRevisions,
  patchShowroomDraft,
  preflightShowroomPublishAssets,
  preloadEnvironmentsForShowrooms,
  publishShowroomDraft,
  publishShowroomDraftWithin,
  scheduleShowroomPreviewAfterPublish,
  serializeShowroomConfig,
  serializeShowroom,
  showroomInclude,
  restoreShowroomDraftRevision,
  transitionShowroomStatus,
  validateShowroomDraftCandidate,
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
const SHOWROOM_SPACE_TYPES = ["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"];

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

// Optional for backwards compatibility with existing direct-publish clients,
// but the editor always sends the draft version it just validated.
const publishSchema = z.object({ version: z.number().int().min(1).optional() }).strict();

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
    if (req.query.missingPreview !== undefined && req.query.missingPreview !== "true") {
      throw new ApiError(400, "Invalid missing preview filter");
    }
    if (req.query.status && !SHOWROOM_STATUSES.includes(req.query.status)) {
      throw new ApiError(400, "Invalid showroom status filter");
    }
    if (req.query.spaceType && !SHOWROOM_SPACE_TYPES.includes(req.query.spaceType)) {
      throw new ApiError(400, "Invalid showroom space type filter");
    }
    const missingPreview = req.query.missingPreview === "true";
    // Combined via AND (not a flat spread) because resourceScopeWhere() and the
    // q-search condition below each need their own OR clause — spreading both
    // into one object literal would have the later `OR` key silently overwrite
    // the tenant-scoping one, leaking cross-org results to a searching org actor.
    const where = {
      AND: [
        resourceScopeWhere(req.actor),
        ...(req.query.status ? [{ status: req.query.status }] : []),
        ...(req.query.spaceType ? [{ spaceType: req.query.spaceType }] : []),
        ...(missingPreview ? [{ thumbnailAssetId: null }] : []),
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
    const [environmentCache, snapshotPlacementResourceCache] = await Promise.all([
      preloadEnvironmentsForShowrooms(items),
      preloadSnapshotPlacementResourcesForShowrooms(items),
    ]);
    const data = await Promise.all(items.map((item) => serializeShowroom(req, item, {
      environmentCache,
      snapshotPlacementResourceCache,
    })));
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

    // Keep one immutable candidate from validation through the locked create.
    // Without this, a save between these reads could create a review whose hash
    // describes a different draft than the one we validated.
    const candidate = await loadShowroomDraftCandidate(showroom.id);
    await preflightShowroomPublishAssets(showroom.id, prisma, { candidate });
    const validation = await validateShowroomDraftCandidate(candidate, req.actor);
    const { valid, errors, warnings } = validation;
    if (!valid) {
      throw new ApiError(400, "Showroom cannot be submitted for review", { validationErrors: errors });
    }

    const review = await prisma.$transaction(async (tx) => {
      await lockShowroomDraftCandidate(tx, candidate);
      const lockedValidation = await validateShowroomDraftCandidate(candidate, req.actor, tx);
      if (!lockedValidation.valid) {
        throw new ApiError(400, "Showroom cannot be submitted for review", {
          validationErrors: lockedValidation.errors,
        });
      }
      return createReview({
        targetType: "SHOWROOM",
        targetId: showroom.id,
        organizationId: showroom.organizationId,
        submittedByUserId: req.actor.userId,
        draftHash: candidate.draftHash,
        draftVersion: candidate.draftVersion == null ? null : String(candidate.draftVersion),
        checklistSnapshot: {
          valid: lockedValidation.valid,
          errors: lockedValidation.errors,
          warnings: lockedValidation.warnings,
        },
        submitComment: req.validatedBody.comment,
      }, tx);
    });
    res.status(201).json(review);
  }),
);

router.post(
  "/:id/reviews/:reviewId/approve",
  asyncHandler(async (req, res) => {
    const { review } = await loadShowroomReview(req.params.id, req.params.reviewId, req.actor);
    if (!canReview(req.actor)) {
      throw new ApiError(403, "Insufficient permissions");
    }

    if (review.status !== "SUBMITTED") {
      throw new ApiError(409, `Review is ${review.status.toLowerCase()}, not awaiting approval`);
    }

    const candidate = await loadShowroomDraftCandidate(req.params.id);
    if (!reviewMatchesShowroomCandidate(review, candidate)) {
      await markShowroomReviewStaleIfSubmitted(review.id);
      throw new ApiError(409, "The draft has changed since this review was submitted");
    }

    await preflightShowroomPublishAssets(req.params.id, prisma, { candidate });

    // publishShowroomDraft opens its own internal transaction — see the
    // matching comment on the Product approve route for why this can't be
    // nested inside an outer transaction.
    let staleDetected = false;
    try {
      const updatedReview = await prisma.$transaction(async (tx) => {
        await lockShowroomDraftCandidate(tx, candidate);
        if (!reviewMatchesShowroomCandidate(review, candidate)) {
          staleDetected = true;
          throw new ApiError(409, "The draft has changed since this review was submitted");
        }
        const claim = await tx.publishReview.updateMany({
          where: { id: review.id, status: "SUBMITTED" },
          data: {
            status: "PUBLISHED",
            reviewedByUserId: req.actor.userId,
            reviewedAt: new Date(),
            publishedAt: new Date(),
          },
        });
        if (claim.count !== 1) {
          throw new ApiError(409, "Review is no longer awaiting approval");
        }
        await publishShowroomDraftWithin(tx, candidate, req.actor);
        return tx.publishReview.findUnique({ where: { id: review.id } });
      });
      scheduleShowroomPreviewAfterPublish(req.params.id, req.actor).catch((error) => {
        req.log?.warn({ err: error, event: "showroom_preview_enqueue_failed", showroomId: req.params.id });
      });
      res.json(updatedReview);
    } catch (error) {
      // Persist STALE only after the rollback; otherwise it would roll back
      // together with the failed publish transaction.
      if (staleDetected || error?.details?.code === "DRAFT_REVISION_CONFLICT") {
        await markShowroomReviewStaleIfSubmitted(review.id);
      }
      throw error;
    }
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

    // The initial read is only for authorization and a helpful error. Claim
    // the mutable state again in the write: an approve/override may have won
    // between that read and this decision, and a plain `update({ id })` would
    // otherwise overwrite a successfully published review.
    const transition = await prisma.publishReview.updateMany({
      where: { id: review.id, status: "SUBMITTED" },
      data: {
        status: "REJECTED",
        reviewedByUserId: req.actor.userId,
        reviewedAt: new Date(),
        reviewComment: req.validatedBody.comment ?? null,
      },
    });
    if (transition.count !== 1) {
      throw new ApiError(409, "Review is no longer awaiting a decision");
    }
    const updated = await prisma.publishReview.findUniqueOrThrow({ where: { id: review.id } });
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

    // See reject above: retain SUBMITTED in the write predicate so cancel
    // cannot race backwards over a completed publish decision.
    const transition = await prisma.publishReview.updateMany({
      where: { id: review.id, status: "SUBMITTED" },
      data: { status: "CANCELED", reviewedByUserId: req.actor.userId, reviewedAt: new Date() },
    });
    if (transition.count !== 1) {
      throw new ApiError(409, "Review is no longer awaiting a decision");
    }
    const updated = await prisma.publishReview.findUniqueOrThrow({ where: { id: review.id } });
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

    const candidate = await loadShowroomDraftCandidate(req.params.id);
    await preflightShowroomPublishAssets(req.params.id, prisma, { candidate });
    const updated = await prisma.$transaction(async (tx) => {
      await lockShowroomDraftCandidate(tx, candidate);
      const claim = await tx.publishReview.updateMany({
        where: { id: review.id, status: { notIn: ["PUBLISHED", "CANCELED"] } },
        data: {
          status: "PUBLISHED",
          reviewedByUserId: req.actor.userId,
          reviewedAt: new Date(),
          publishedAt: new Date(),
        },
      });
      if (claim.count !== 1) {
        throw new ApiError(409, "Review is already published or canceled");
      }
      await publishShowroomDraftWithin(tx, candidate, req.actor);
      return tx.publishReview.findUnique({ where: { id: review.id } });
    });
    scheduleShowroomPreviewAfterPublish(req.params.id, req.actor).catch((error) => {
      req.log?.warn({ err: error, event: "showroom_preview_enqueue_failed", showroomId: req.params.id });
    });
    res.json(updated);
  }),
);

router.post(
  "/:id/generated-preview",
  asyncHandler(async (req, res) => {
    const showroom = await requireShowroom(req.params.id, req.actor, "publish");
    if (showroom.status !== "PUBLISHED") {
      throw new ApiError(409, "Only published showrooms can generate an automatic image");
    }
    const job = await scheduleShowroomPreviewAfterPublish(showroom.id, req.actor);
    if (!job) {
      throw new ApiError(409, "Automatic showroom image generation is disabled or has no published snapshot");
    }
    // Job ids and storage keys remain internal. The Admin UI only needs the
    // state needed to show feedback while the fenced worker owns execution.
    res.status(job.status === "READY" ? 200 : 202).json({
      status: job.status,
      generation: job.generation,
      requestedAt: job.requestedAt,
      completedAt: job.completedAt,
    });
  }),
);

router.post(
  "/:id/publish",
  validateBody(publishSchema),
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "publish");
    const updated = await publishShowroomDraft(req.params.id, req.actor, {
      expectedVersion: req.validatedBody.version,
    });
    res.json(await serializeShowroom(req, updated));
  }),
);

router.get(
  "/:id/draft-revisions",
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "read");
    const { limit, offset } = parsePagination(req.query);
    res.json(await listShowroomDraftRevisions(req.params.id, { limit: Math.min(limit, 30), offset }));
  }),
);

router.post(
  "/:id/draft-revisions/:revisionId/restore",
  validateBody(z.object({ version: z.number().int().min(1) }).strict()),
  asyncHandler(async (req, res) => {
    await requireShowroom(req.params.id, req.actor, "write");
    const draft = await restoreShowroomDraftRevision(req.params.id, req.params.revisionId, req.validatedBody.version, req.actor);
    await markStaleIfDraftChanged("SHOWROOM", req.params.id, computeDraftHash(draft.configSnapshot));
    res.json({ configSnapshot: await serializeShowroomConfig(req, draft.configSnapshot), version: draft.version, updatedAt: draft.updatedAt });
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

function reviewMatchesShowroomCandidate(review, candidate) {
  return review.draftHash === candidate.draftHash
    && (review.draftVersion == null || review.draftVersion === String(candidate.draftVersion));
}

function markShowroomReviewStaleIfSubmitted(reviewId) {
  return prisma.publishReview.updateMany({
    where: { id: reviewId, status: "SUBMITTED" },
    data: { status: "STALE" },
  });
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
