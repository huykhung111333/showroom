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
import { assetUploadSessionCreateSchema } from "../validation/uploadSchemas.js";
import {
  cancelAssetUploadSession,
  completeAssetUploadSession,
  createAssetUploadSession,
} from "../lib/assetUploadSessionService.js";

const router = express.Router();
router.use(requireAdminApiKeyForAllMethods);
const legacyUploadWriteDisabled = process.env.NODE_ENV === "test"
  && !["staging", "production"].includes(process.env.SHOWROOM_ENVIRONMENT)
  ? (_req, _res, next) => next()
  : (_req, res) => res.status(503).json({
      message: "Legacy provisional-Asset uploads are disabled; use AssetUploadSession",
      details: { code: "LEGACY_ASSET_UPLOAD_DISABLED" },
    });

router.get("/capabilities", (req, res) => {
  res.json(serializeUploadCapabilities());
});

router.post(
  "/sessions",
  validateBody(assetUploadSessionCreateSchema),
  asyncHandler(async (req, res) => {
    const result = await createAssetUploadSession(req, req.validatedBody);
    res.status(result.asset ? 200 : 201).json(result);
  }),
);

router.post(
  "/sessions/:uploadId/complete",
  asyncHandler(async (req, res) => {
    res.json(await completeAssetUploadSession(req, req.params.uploadId));
  }),
);

router.post(
  "/sessions/:uploadId/cancel",
  asyncHandler(async (req, res) => {
    res.json(await cancelAssetUploadSession(req, req.params.uploadId));
  }),
);

router.post(
  "/",
  legacyUploadWriteDisabled,
  validateBody(uploadCreateSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createUpload(req, req.validatedBody));
  }),
);

router.post(
  "/:assetId/complete",
  legacyUploadWriteDisabled,
  asyncHandler(async (req, res) => {
    res.json(await completeUpload(req, req.params.assetId));
  }),
);

router.post(
  "/:assetId/cancel",
  legacyUploadWriteDisabled,
  asyncHandler(async (req, res) => {
    res.json(await cancelUpload(req, req.params.assetId));
  }),
);

export default router;
