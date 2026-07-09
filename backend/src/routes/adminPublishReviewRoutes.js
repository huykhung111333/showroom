import express from "express";
import { hasPermission } from "../lib/authz.js";
import { PERMISSIONS } from "../lib/permissions.js";
import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

/**
 * Cross-target publish review queue. Reviewer-only (org.content.review_publish
 * for own-org, system.publish.review for cross-org escalation) — an
 * ORG_EDITOR sees their own submission's status inline in the product/showroom
 * editor instead (see docs/10_PUBLISH_APPROVAL_SPEC.md Admin UI Draft).
 */
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { limit, offset } = parsePagination(req.query);
    const where = buildPublishReviewWhere(req);
    const [items, total] = await prisma.$transaction([
      prisma.publishReview.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
      }),
      prisma.publishReview.count({ where }),
    ]);

    res.json({
      items,
      pagination: {
        limit,
        offset,
        total,
        nextOffset: offset + items.length < total ? offset + items.length : null,
      },
    });
  }),
);

function buildPublishReviewWhere(req) {
  const canReviewSystemWide = hasPermission(req.actor, PERMISSIONS.SYSTEM_PUBLISH_REVIEW);
  const canReviewOrg = hasPermission(req.actor, PERMISSIONS.ORG_CONTENT_REVIEW_PUBLISH);
  if (!canReviewSystemWide && !canReviewOrg) {
    throw new ApiError(403, "Insufficient permissions");
  }

  const where = {
    ...(req.query.status ? { status: req.query.status } : {}),
    ...(req.query.targetType ? { targetType: req.query.targetType } : {}),
  };

  if (canReviewSystemWide) {
    if (req.query.organizationId) where.organizationId = req.query.organizationId;
    return where;
  }

  if (!req.actor?.organizationId) {
    throw new ApiError(403, "Insufficient permissions");
  }
  if (req.query.organizationId && req.query.organizationId !== req.actor.organizationId) {
    throw new ApiError(403, "Insufficient permissions");
  }
  where.organizationId = req.actor.organizationId;
  return where;
}

export default router;
