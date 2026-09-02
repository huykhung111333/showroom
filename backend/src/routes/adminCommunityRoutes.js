import express from "express";

import prisma from "../lib/prisma.js";
import { parsePagination } from "../lib/pagination.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { requireSystemRole } from "../middleware/authz.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { moderateCommunityContent } from "../lib/communityService.js";
import { communityModerationSchema, communityTargetIdSchema } from "../validation/communitySchemas.js";

const CONTENT = Object.freeze({
  reviews: { type: "PRODUCT_REVIEW", delegate: "productReview", targetField: "productId" },
  comments: { type: "SHOWROOM_COMMENT", delegate: "showroomComment", targetField: "showroomId" },
});
const CONTENT_STATUSES = new Set(["PUBLISHED", "HIDDEN", "REMOVED", "DELETED_BY_AUTHOR"]);
const TARGET_TYPES = new Set(["PRODUCT_REVIEW", "SHOWROOM_COMMENT"]);
const authorSelect = { id: true, displayName: true };

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
router.use(requireSystemRole("SYSTEM_ADMIN"));

for (const [plural, descriptor] of Object.entries(CONTENT)) {
  router.get(
    `/${plural}`,
    asyncHandler(async (req, res) => {
      rejectUnknownQueryKeys(req.query, new Set(["limit", "offset", "status"]));
      const status = optionalEnum(req.query.status, CONTENT_STATUSES, "Invalid community status filter");
      const { limit, offset } = parsePagination(req.query);
      const where = status ? { status } : {};
      const [rows, total] = await Promise.all([
        prisma[descriptor.delegate].findMany({
          where,
          select: adminContentSelect(descriptor.targetField),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit,
          skip: offset,
        }),
        prisma[descriptor.delegate].count({ where }),
      ]);
      res.json({
        data: rows.map((row) => serializeAdminContent(descriptor.type, descriptor.targetField, row)),
        total,
        limit,
        offset,
      });
    }),
  );

  router.patch(
    `/${plural}/:id/moderation`,
    validateBody(communityModerationSchema),
    asyncHandler(async (req, res) => {
      const id = parseId(req.params.id);
      res.json(await moderateCommunityContent(descriptor.type, req.actor.userId, id, req.validatedBody, prisma));
    }),
  );
}

router.get(
  "/reports",
  asyncHandler(async (req, res) => {
    rejectUnknownQueryKeys(req.query, new Set(["limit", "offset", "targetType"]));
    const targetType = optionalEnum(req.query.targetType, TARGET_TYPES, "Invalid report target type");
    const { limit, offset } = parsePagination(req.query);
    const where = targetType ? { targetType } : {};
    const [rows, total] = await Promise.all([
      prisma.contentReport.findMany({
        where,
        select: {
          id: true,
          targetType: true,
          targetId: true,
          reason: true,
          createdAt: true,
          reporter: { select: authorSelect },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
      }),
      prisma.contentReport.count({ where }),
    ]);
    res.json({
      data: rows.map((row) => ({
        id: row.id,
        targetType: row.targetType,
        targetId: row.targetId,
        reason: row.reason,
        createdAt: row.createdAt,
        reporter: row.reporter,
      })),
      total,
      limit,
      offset,
    });
  }),
);

export default router;

function adminContentSelect(targetField) {
  return {
    id: true,
    userId: true,
    [targetField]: true,
    body: true,
    status: true,
    moderationReason: true,
    moderatedAt: true,
    moderatedByUserId: true,
    createdAt: true,
    updatedAt: true,
    user: { select: authorSelect },
    moderatedBy: { select: authorSelect },
    ...(targetField === "productId" ? { rating: true } : {}),
  };
}

function serializeAdminContent(type, targetField, row) {
  return {
    id: row.id,
    targetType: type,
    targetId: row[targetField],
    body: row.body,
    ...(type === "PRODUCT_REVIEW" ? { rating: row.rating } : {}),
    status: row.status,
    moderationReason: row.moderationReason,
    moderatedAt: row.moderatedAt,
    author: row.user,
    moderator: row.moderatedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function parseId(value) {
  const result = communityTargetIdSchema.safeParse(value);
  if (!result.success) throw new ApiError(400, "Invalid community content id");
  return result.data;
}

function optionalEnum(value, allowed, message) {
  if (value === undefined) return null;
  if (typeof value !== "string" || !allowed.has(value)) throw new ApiError(400, message);
  return value;
}

function rejectUnknownQueryKeys(query, allowed) {
  if (Object.keys(query).some((key) => !allowed.has(key))) {
    throw new ApiError(400, "Invalid community query");
  }
}
