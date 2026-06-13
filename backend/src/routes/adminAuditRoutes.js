import express from "express";
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES, serializeAuditEvent } from "../lib/audit.js";
import prisma from "../lib/prisma.js";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    validateQuery(req.query);
    const limit = parseInteger(req.query.limit, 50, 100);
    const offset = parseInteger(req.query.offset, 0);
    const where = {
      ...(req.query.action ? { action: req.query.action } : {}),
      ...(req.query.targetType ? { targetType: req.query.targetType } : {}),
      ...(req.query.targetId ? { targetId: req.query.targetId } : {}),
      ...(req.query.success ? { success: req.query.success === "true" } : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.auditEvent.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
      }),
      prisma.auditEvent.count({ where }),
    ]);

    res.json({
      items: items.map(serializeAuditEvent),
      pagination: {
        limit,
        offset,
        total,
        nextOffset: offset + items.length < total ? offset + items.length : null,
      },
    });
  }),
);

function validateQuery(query) {
  const allowed = new Set(["limit", "offset", "action", "targetType", "targetId", "success"]);
  if (Object.keys(query).some((key) => !allowed.has(key))) {
    throw new ApiError(400, "Invalid audit query parameter");
  }
  if (query.action && !AUDIT_ACTIONS.includes(query.action)) {
    throw new ApiError(400, "Invalid audit action filter");
  }
  if (query.targetType && !AUDIT_TARGET_TYPES.includes(query.targetType)) {
    throw new ApiError(400, "Invalid audit target type filter");
  }
  if (query.targetId && (typeof query.targetId !== "string" || query.targetId.length > 300)) {
    throw new ApiError(400, "Invalid audit target ID filter");
  }
  if (query.success && !["true", "false"].includes(query.success)) {
    throw new ApiError(400, "Invalid audit success filter");
  }
  validateInteger(query.limit, "limit", { minimum: 1 });
  validateInteger(query.offset, "offset");
}

function validateInteger(value, name, { minimum = 0 } = {}) {
  if (
    value !== undefined &&
    (!/^\d+$/.test(value) || Number(value) < minimum || Number(value) > 10_000_000)
  ) {
    throw new ApiError(400, `Invalid audit ${name}`);
  }
}

function parseInteger(value, fallback, max = Number.POSITIVE_INFINITY) {
  return Math.min(Number(value ?? fallback), max);
}

export default router;
