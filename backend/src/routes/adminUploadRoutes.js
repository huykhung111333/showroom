import express from "express";
import { requireAdminApiKeyForAllMethods } from "../middleware/auth.js";
import { asyncHandler, validateBody } from "../middleware/errors.js";
import {
  cancelUpload,
  completeUpload,
  createUpload,
  serializeUploadCapabilities,
} from "../lib/uploadService.js";
import { uploadCreateSchema } from "../validation/uploadSchemas.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);

router.get("/capabilities", (req, res) => {
  res.json(serializeUploadCapabilities());
});

router.post(
  "/",
  validateBody(uploadCreateSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createUpload(req, req.validatedBody));
  }),
);

router.post(
  "/:assetId/complete",
  asyncHandler(async (req, res) => {
    res.json(await completeUpload(req, req.params.assetId));
  }),
);

router.post(
  "/:assetId/cancel",
  asyncHandler(async (req, res) => {
    res.json(await cancelUpload(req, req.params.assetId));
  }),
);

export default router;
