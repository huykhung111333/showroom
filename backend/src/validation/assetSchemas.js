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
  "PRODUCT_EXPERIENCE_ROOM",
  "PRODUCT_GALLERY",
  "PRODUCT_THUMBNAIL",
  "SHOWROOM_GALLERY",
  "SHOWROOM_THUMBNAIL",
  "TEMPLATE_THUMBNAIL",
  "PRESET_THUMBNAIL",
  "HOTSPOT_MEDIA",
  "CAPTURE",
]);

export const PRODUCT_EXPERIENCE_ROOM_TAG = "PRODUCT_EXPERIENCE_ROOM";

export function validateAssetPurposeTagsForKind(kind, tags, ctx) {
  if (tags?.includes(PRODUCT_EXPERIENCE_ROOM_TAG) && kind !== "MODEL") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["tags"],
      message: "Product Experience room assets must be MODEL assets",
    });
  }
}

export const assetCreateSchema = z
  .object({
    key: assetStorageKeySchema,
    kind: assetKind,
    name: z.string().trim().max(255).optional(),
    description: z.string().trim().max(500).optional(),
    status: assetStatus.optional(),
    tags: z.array(assetPurposeTag).max(assetPurposeTag.options.length).optional(),
  })
  .strict()
  .superRefine((value, ctx) => validateAssetPurposeTagsForKind(value.kind, value.tags, ctx));

export const assetUpdateSchema = z
  .object({
    key: assetStorageKeySchema.optional(),
    kind: assetKind.optional(),
    name: z.string().trim().max(255).optional(),
    description: z.string().trim().max(500).optional(),
    status: assetStatus.optional(),
    tags: z.array(assetPurposeTag).max(assetPurposeTag.options.length).optional(),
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

const previewCameraMode = z.enum(["AUTO_BOUNDS", "THREE_QUARTER_LEFT", "THREE_QUARTER_RIGHT"]);
const previewBackgroundMode = z.enum(["AUTO_CONTRAST", "STUDIO_LIGHT", "STUDIO_NEUTRAL", "STUDIO_DARK"]);

export const assetPreviewRegenerateSchema = z
  .object({
    renderProfile: z
      .object({
        camera: z.object({ mode: previewCameraMode }).strict().optional(),
        background: z.object({ mode: previewBackgroundMode }).strict().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const assetValidationRunAdvanceSchema = z
  .object({
    runId: z.string().uuid().optional(),
  })
  .strict();
