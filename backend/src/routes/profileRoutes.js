import express from "express";
import rateLimit from "express-rate-limit";

import { recordAuditEvent } from "../lib/audit.js";
import { changeOwnPassword } from "../lib/passwordService.js";
import { getProfilePayload, updateProfile } from "../lib/profileService.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { profilePasswordSchema, profileUpdateSchema } from "../validation/profileSchemas.js";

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
  const passwordLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.profilePasswordPerHourUser,
    keyGenerator: (req) => req.actor.userId,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, "Too many password changes")),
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

  router.patch(
    "/password",
    passwordLimiter,
    validateBody(profilePasswordSchema),
    asyncHandler(async (req, res) => {
      const userId = await changeOwnPassword(
        {
          userId: req.actor.userId,
          currentSessionId: req.actor.sessionId,
          ...req.validatedBody,
        },
        client,
      );
      await recordAuditEvent({
        action: "auth.change_password",
        targetType: "User",
        targetId: userId,
        actor: req.actor,
        success: true,
        requestId: req.requestId,
        ipAddress: req.ip ?? null,
        userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
      });
      res.status(200).json(await getProfilePayload(userId, client));
    }),
  );

  return router;
}
