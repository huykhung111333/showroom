import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

import {
  createCommunityContent,
  createCommunityReport,
  deleteOwnCommunityContent,
  listOwnCommunityContent,
  listPublicCommunityContent,
  updateOwnCommunityContent,
} from "../lib/communityService.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import {
  communityListQuerySchema,
  accountCommunityListQuerySchema,
  communityReportSchema,
  communityTargetIdSchema,
  createProductReviewSchema,
  createShowroomCommentSchema,
  updateCommunityContentSchema,
} from "../validation/communitySchemas.js";

export function createPublicCommunityRouter(config, dependencies) {
  const { client, csrfMiddleware, requireCustomerMiddleware } = dependencies;
  const router = express.Router();
  router.use(featureGate(config));
  const createLimiters = createMutationLimiters(config);
  const reportLimiters = createReportLimiters(config);

  router.get("/products/:productId/reviews", asyncHandler(async (req, res) => {
    const productId = parseBoundary(communityTargetIdSchema, req.params.productId, "Invalid Product id");
    const query = parseBoundary(communityListQuerySchema, req.query, "Invalid community query");
    res.json(await listPublicCommunityContent("PRODUCT_REVIEW", productId, query, client));
  }));
  router.post(
    "/products/:productId/reviews",
    csrfMiddleware,
    requireCustomerMiddleware,
    ...createLimiters,
    validateBody(createProductReviewSchema),
    asyncHandler(async (req, res) => {
      const productId = parseBoundary(communityTargetIdSchema, req.params.productId, "Invalid Product id");
      const review = await createCommunityContent("PRODUCT_REVIEW", req.actor.userId, productId, req.validatedBody, client);
      res.status(201).json(review);
    }),
  );
  router.post(
    "/reviews/:id/reports",
    csrfMiddleware,
    requireCustomerMiddleware,
    ...reportLimiters,
    validateBody(communityReportSchema),
    asyncHandler(async (req, res) => {
      const id = parseBoundary(communityTargetIdSchema, req.params.id, "Invalid review id");
      await createCommunityReport("PRODUCT_REVIEW", req.actor.userId, id, req.validatedBody, client);
      res.status(204).end();
    }),
  );

  router.get("/showrooms/:showroomId/comments", asyncHandler(async (req, res) => {
    const showroomId = parseBoundary(communityTargetIdSchema, req.params.showroomId, "Invalid Showroom id");
    const query = parseBoundary(communityListQuerySchema, req.query, "Invalid community query");
    res.json(await listPublicCommunityContent("SHOWROOM_COMMENT", showroomId, query, client));
  }));
  router.post(
    "/showrooms/:showroomId/comments",
    csrfMiddleware,
    requireCustomerMiddleware,
    ...createLimiters,
    validateBody(createShowroomCommentSchema),
    asyncHandler(async (req, res) => {
      const showroomId = parseBoundary(communityTargetIdSchema, req.params.showroomId, "Invalid Showroom id");
      const comment = await createCommunityContent("SHOWROOM_COMMENT", req.actor.userId, showroomId, req.validatedBody, client);
      res.status(201).json(comment);
    }),
  );
  router.post(
    "/comments/:id/reports",
    csrfMiddleware,
    requireCustomerMiddleware,
    ...reportLimiters,
    validateBody(communityReportSchema),
    asyncHandler(async (req, res) => {
      const id = parseBoundary(communityTargetIdSchema, req.params.id, "Invalid comment id");
      await createCommunityReport("SHOWROOM_COMMENT", req.actor.userId, id, req.validatedBody, client);
      res.status(204).end();
    }),
  );

  return router;
}

export function createAccountCommunityRouter(config, dependencies) {
  const { client, csrfMiddleware, requireCustomerMiddleware } = dependencies;
  const router = express.Router();
  router.use(featureGate(config));
  router.use(csrfMiddleware);
  router.use(requireCustomerMiddleware);
  const updateLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.communityUpdatePerHourUser,
    keyGenerator: (req) => req.actor.userId,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, "Too many community updates")),
  });

  for (const [plural, type] of [["reviews", "PRODUCT_REVIEW"], ["comments", "SHOWROOM_COMMENT"]]) {
    router.get(`/${plural}`, asyncHandler(async (req, res) => {
      const query = parseBoundary(accountCommunityListQuerySchema, req.query, "Invalid community query");
      res.json(await listOwnCommunityContent(type, req.actor.userId, query, client));
    }));
    router.patch(`/${plural}/:id`, updateLimiter, validateBody(updateCommunityContentSchema), asyncHandler(async (req, res) => {
      const id = parseBoundary(communityTargetIdSchema, req.params.id, "Invalid community content id");
      res.json(await updateOwnCommunityContent(type, req.actor.userId, id, req.validatedBody, client));
    }));
    router.delete(`/${plural}/:id`, updateLimiter, asyncHandler(async (req, res) => {
      const id = parseBoundary(communityTargetIdSchema, req.params.id, "Invalid community content id");
      await deleteOwnCommunityContent(type, req.actor.userId, id, client);
      res.status(204).end();
    }));
  }
  return router;
}

function featureGate(config) {
  return (req, res, next) => config.features.customerCommunityEnabled
    ? next()
    : next(new ApiError(404, "Route not found"));
}

function createMutationLimiters(config) {
  const settings = [
    [config.rateLimits.communityCreatePerHourUser, (req) => req.actor.userId, "Too many community submissions"],
    [config.rateLimits.communityCreatePerHourIp, (req) => ipKeyGenerator(req.ip), "Too many community submissions"],
  ];
  return settings.map(([limit, keyGenerator, message]) => rateLimit({
    windowMs: 60 * 60 * 1000,
    limit,
    keyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, message)),
  }));
}

function createReportLimiters(config) {
  const settings = [
    [config.rateLimits.communityReportPerHourUser, (req) => req.actor.userId],
    [config.rateLimits.communityReportPerHourIp, (req) => ipKeyGenerator(req.ip)],
  ];
  return settings.map(([limit, keyGenerator]) => rateLimit({
    windowMs: 60 * 60 * 1000,
    limit,
    keyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, "Too many community reports")),
  }));
}

function parseBoundary(schema, value, message) {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, message, result.error.flatten());
  return result.data;
}
