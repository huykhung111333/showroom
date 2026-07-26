import express from "express";

import {
  listOwnedSessions,
  parseSessionPagination,
  revokeOtherSessions,
  revokeOwnedSession,
} from "../lib/profileSessionService.js";
import { ApiError, asyncHandler } from "../middleware/errors.js";

export function createProfileSessionRouter(
  config,
  {
    client,
    csrfMiddleware,
    requireCustomerMiddleware,
    sessionCookieName,
    csrfCookieName,
    sessionCookieOptions,
    csrfCookieOptions,
  },
) {
  const router = express.Router();
  router.use((req, res, next) =>
    config.features.accountProfileEnabled
      ? next()
      : next(new ApiError(404, "Route not found")),
  );
  router.use(csrfMiddleware);
  router.use(requireCustomerMiddleware);

  router.get(
    "/sessions",
    asyncHandler(async (req, res) => {
      const pagination = parseSessionPagination(req.query);
      res.status(200).json(
        await listOwnedSessions(
          req.actor.userId,
          req.actor.sessionId,
          pagination,
          client,
        ),
      );
    }),
  );

  router.delete(
    "/sessions/others",
    asyncHandler(async (req, res) => {
      await revokeOtherSessions(req.actor.userId, req.actor.sessionId, client);
      res.status(204).end();
    }),
  );

  router.delete(
    "/sessions/:sessionId",
    asyncHandler(async (req, res) => {
      const { sessionId } = req.params;
      await revokeOwnedSession(req.actor.userId, sessionId, client);
      if (sessionId === req.actor.sessionId) {
        res.clearCookie(sessionCookieName, sessionCookieOptions());
        res.clearCookie(csrfCookieName, csrfCookieOptions());
      }
      res.status(204).end();
    }),
  );

  return router;
}
