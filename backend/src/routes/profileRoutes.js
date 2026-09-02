import express from "express";
import rateLimit from "express-rate-limit";

import { recordAuditEvent } from "../lib/audit.js";
import { changeOwnPassword } from "../lib/passwordService.js";
import { getProfilePayload, updateProfile } from "../lib/profileService.js";
import { closeCustomerAccount, exportCustomerData } from "../lib/accountLifecycleService.js";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { profileCloseSchema, profilePasswordSchema, profileUpdateSchema } from "../validation/profileSchemas.js";
import { SESSION_COOKIE_NAME } from "../lib/sessionService.js";
import { buildSessionCookieOptions } from "../lib/sessionCookie.js";
import { CSRF_COOKIE_NAME, buildCsrfCookieOptions } from "../lib/csrf.js";

export function createProfileRouter(
  config,
  { client, googleOAuthConfig = null, requireCustomerMiddleware, csrfMiddleware },
) {
  const router = express.Router();
  router.use((req, res, next) =>
    config.features.accountProfileEnabled
      ? next()
      : next(new ApiError(404, "Route not found")),
  );
  router.use(csrfMiddleware);
  router.use(requireCustomerMiddleware);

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
  // Reuses the password-change budget — closing an account is a rarer,
  // equally sensitive password-gated action, not a distinct abuse surface.
  const closeLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: config.rateLimits.profilePasswordPerHourUser,
    keyGenerator: (req) => req.actor.userId,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
    handler: (req, res, next) => next(new ApiError(429, "Too many attempts")),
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
        undefined,
        googleOAuthConfig,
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

  router.get(
    "/export",
    asyncHandler(async (req, res) => {
      res.status(200).json(await exportCustomerData(req.actor.userId, client));
    }),
  );

  router.post(
    "/close",
    closeLimiter,
    validateBody(profileCloseSchema),
    asyncHandler(async (req, res) => {
      await closeCustomerAccount(
        req.actor.userId,
        req.validatedBody.currentPassword,
        {
          requestId: req.requestId,
          ipAddress: req.ip ?? null,
          userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
        },
        client,
      );
      res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions());
      res.clearCookie(CSRF_COOKIE_NAME, buildCsrfCookieOptions());
      res.status(204).end();
    }),
  );

  return router;
}
