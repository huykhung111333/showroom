import express from "express";
import rateLimit from "express-rate-limit";

import {
  addFavorite,
  clearRecentlyViewed,
  listFavorites,
  listRecentlyViewed,
  recordRecentlyViewed,
  removeFavorite,
} from "../lib/accountLibraryService.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";
import {
  favoriteTargetIdSchema,
  favoritesQuerySchema,
  recentlyViewedQuerySchema,
} from "../validation/accountLibrarySchemas.js";

export function createAccountLibraryRouter(
  config,
  { client, csrfMiddleware, requireCustomerMiddleware },
) {
  const router = express.Router();
  router.use((req, res, next) => config.features.accountLibraryEnabled
    ? next()
    : next(new ApiError(404, "Route not found")));
  router.use("/recently-viewed", (req, res, next) => config.features.accountHistoryEnabled
    ? next()
    : next(new ApiError(404, "Route not found")));
  router.use(csrfMiddleware);
  router.use(requireCustomerMiddleware);

  const mutationLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.rateLimits.accountLibraryMutationPerMinuteUser,
    keyGenerator: (req) => req.actor.userId,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, "Too many library updates")),
  });

  router.get("/favorites", asyncHandler(async (req, res) => {
    const query = parseBoundary(favoritesQuerySchema, req.query, "Invalid favorites query");
    res.status(200).json(await listFavorites(req.actor.userId, query, client));
  }));

  router.put("/favorites/products/:productId", mutationLimiter, favoriteMutation("PRODUCT", "productId", addFavorite));
  router.delete("/favorites/products/:productId", mutationLimiter, favoriteMutation("PRODUCT", "productId", removeFavorite));
  router.put("/favorites/showrooms/:showroomId", mutationLimiter, favoriteMutation("SHOWROOM", "showroomId", addFavorite));
  router.delete("/favorites/showrooms/:showroomId", mutationLimiter, favoriteMutation("SHOWROOM", "showroomId", removeFavorite));

  router.get("/recently-viewed", asyncHandler(async (req, res) => {
    const query = parseBoundary(recentlyViewedQuerySchema, req.query, "Invalid recently viewed query");
    res.status(200).json(await listRecentlyViewed(req.actor.userId, query, client));
  }));
  router.put("/recently-viewed/products/:productId", mutationLimiter, historyMutation("PRODUCT", "productId"));
  router.put("/recently-viewed/showrooms/:showroomId", mutationLimiter, historyMutation("SHOWROOM", "showroomId"));
  router.delete("/recently-viewed", mutationLimiter, asyncHandler(async (req, res) => {
    await clearRecentlyViewed(req.actor.userId, client);
    res.status(204).end();
  }));

  return router;

  function favoriteMutation(targetType, parameter, operation) {
    return asyncHandler(async (req, res) => {
      const targetId = parseBoundary(favoriteTargetIdSchema, req.params[parameter], "Invalid target id");
      await operation(req.actor.userId, targetType, targetId, client);
      res.status(204).end();
    });
  }

  function historyMutation(targetType, parameter) {
    return asyncHandler(async (req, res) => {
      const targetId = parseBoundary(favoriteTargetIdSchema, req.params[parameter], "Invalid target id");
      await recordRecentlyViewed(req.actor.userId, targetType, targetId, client);
      res.status(204).end();
    });
  }
}

function parseBoundary(schema, value, message) {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, message, result.error.flatten());
  return result.data;
}
