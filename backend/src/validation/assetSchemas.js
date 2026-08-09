import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";
import { isAssetStorageKeyAllowed } from "../lib/assetRules.js";

const assetKind = z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]);
const assetStatus = z.enum(["PENDING", "READY", "INVALID", "MISSING"]);
const previewableAssetKind = z.enum(["MODEL", "HDR"]);
const assetStorageKeySchema = safeStorageKeySchema.refine(isAssetStorageKeyAllowed, {
  message: "Asset key uses a reserved non-Asset namespace",
});
export const assetPurposeTag = z.enum([
  "PRODUCT_GALLERY",
  "PRODUCT_THUMBNAIL",
  "SHOWROOM_GALLERY",
  "SHOWROOM_THUMBNAIL",
  "TEMPLATE_THUMBNAIL",
  "PRESET_THUMBNAIL",
  "HOTSPOT_MEDIA",
  "CAPTURE",
]);

export const assetCreateSchema = z
  .object({
    key: assetStorageKeySchema,
    kind: assetKind,
    name: z.string().trim().max(255).optional(),
    description: z.string().trim().max(500).optional(),
    status: assetStatus.optional(),
    tags: z.array(assetPurposeTag).max(assetPurposeTag.options.length).optional(),
  })
  .strict();

export const assetUpdateSchema = z
  .object({
    key: assetStorageKeySchema.optional(),
    kind: assetKind.optional(),
    name: z.string().trim().max(255).optional(),
    description: z.string().trim().max(500).optional(),
    status: assetStatus.optional(),
  })
  .strict();

export const assetPreviewBackfillSchema = z
  .object({
    kind: previewableAssetKind.optional(),
    limit: z.number().int().positive().max(100).optional(),
    onlyMissing: z.boolean().optional(),
  })
  .strict();

export const assetPreviewImageSchema = z
  .object({
    imageAssetId: z.string().trim().min(1),
  })
  .strict();

export const assetValidationRunAdvanceSchema = z
  .object({
    runId: z.string().uuid().optional(),
  })
  .strict();
