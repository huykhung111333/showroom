import express from "express";
import rateLimit from "express-rate-limit";

import { getProfilePayload, updateProfile } from "../lib/profileService.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { profileUpdateSchema } from "../validation/profileSchemas.js";

export function createProfileRouter(
  config,
  { client, requireSessionMiddleware, csrfMiddleware },
) {
  const router = express.Router();
  router.use((req, res, next) =>
    config.features.accountProfileEnabled
      ? next()
      : next(new ApiError(404, "Route not found")),
  );
  router.use(csrfMiddleware);
  router.use(requireSessionMiddleware);

  const mutationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.profileMutationPerHourUser,
    keyGenerator: (req) => req.actor.userId,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, "Too many profile updates")),
  });

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      res.status(200).json(await getProfilePayload(req.actor.userId, client));
    }),
  );

  router.patch(
    "/",
    mutationLimiter,
    validateBody(profileUpdateSchema),
    asyncHandler(async (req, res) => {
      res.status(200).json(
        await updateProfile(req.actor.userId, req.validatedBody, client),
      );
    }),
  );

  return router;
}
