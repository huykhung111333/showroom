import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { ApiError, asyncHandler, validateBody } from "../middleware/errors.js";
import { avatarInitiateSchema } from "../validation/avatarSchemas.js";
import { completeAvatarUpload, deleteAvatar, initiateAvatarUpload, readLocalAvatar, storeLocalAvatarUpload } from "../lib/avatarService.js";

export function createProfileAvatarRouter(config, { client, storage, csrfMiddleware, requireCustomerMiddleware }) {
  const router = express.Router();
  router.use((req, res, next) => config.features.profileAvatarEnabled ? next() : next(new ApiError(404, "Route not found")));
  router.use(csrfMiddleware, requireCustomerMiddleware);
  const userLimiter = (limit) => rateLimit({ windowMs: 3_600_000, limit, keyGenerator: (req) => req.actor.userId, standardHeaders: true, legacyHeaders: false, skip: () => process.env.NODE_ENV === "test" });
  const ipLimiter = rateLimit({ windowMs: 3_600_000, limit: config.rateLimits.profileAvatarInitPerHourIp, keyGenerator: (req) => ipKeyGenerator(req.ip), standardHeaders: true, legacyHeaders: false, skip: () => process.env.NODE_ENV === "test" });

  router.post("/avatar-uploads", ipLimiter, userLimiter(config.rateLimits.profileAvatarInitPerHourUser), validateBody(avatarInitiateSchema), asyncHandler(async (req, res) => {
    res.status(201).json(await initiateAvatarUpload(req.actor.userId, req.validatedBody, { client, storage }));
  }));
  router.put("/avatar-uploads/:uploadId/content", express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }), asyncHandler(async (req, res) => {
    if (!storage.capabilities.authenticatedRead) throw new ApiError(404, "Route not found");
    await storeLocalAvatarUpload(req.actor.userId, req.params.uploadId, req.body, { client, storage });
    res.status(204).end();
  }));
  router.post("/avatar-uploads/:uploadId/complete", userLimiter(config.rateLimits.profileAvatarCompletePerHourUser), asyncHandler(async (req, res) => {
    res.json(await completeAvatarUpload(req.actor.userId, req.params.uploadId, { client, storage }));
  }));
  router.delete("/avatar", userLimiter(config.rateLimits.profileAvatarCompletePerHourUser), asyncHandler(async (req, res) => {
    await deleteAvatar(req.actor.userId, { client, storage });
    res.status(204).end();
  }));
  router.get("/avatar-content", asyncHandler(async (req, res) => {
    const object = await readLocalAvatar(req.actor.userId, { client, storage });
    res.set("Cache-Control", "private, no-store").type(object.contentType).send(object.body);
  }));
  return router;
}
