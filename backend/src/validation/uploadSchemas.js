import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";
import { assetPurposeTag, validateAssetPurposeTagsForKind } from "./assetSchemas.js";

const assetKind = z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]);

const UPLOAD_ALLOWED_PREFIXES = ["public/", "images/", "products/", "hdr/", "environments/", "models/"];
const allowedPrefixSchema = safeStorageKeySchema.refine(
  (k) => UPLOAD_ALLOWED_PREFIXES.some((p) => k.startsWith(p)),
  { message: "Key must start with an allowed prefix: public/, images/, products/, hdr/, environments/, or models/" },
);

const uploadCreateShape = z
  .object({
    assetId: z.string().trim().min(1).optional(),
    key: allowedPrefixSchema,
    kind: assetKind,
    filename: z.string().trim().min(1).max(255),
    declaredSizeBytes: z.number().int().positive(),
    declaredContentType: z.string().trim().min(1).max(255),
    name: z.string().trim().max(255).optional(),
    description: z.string().trim().max(500).optional(),
    tags: z.array(assetPurposeTag).max(assetPurposeTag.options.length).optional(),
  });

export const uploadCreateSchema = uploadCreateShape
  .strict()
  .superRefine((value, ctx) => validateAssetPurposeTagsForKind(value.kind, value.tags, ctx));

export const assetUploadSessionCreateSchema = uploadCreateShape
  .omit({ assetId: true })
  .extend({ idempotencyKey: z.string().uuid() })
  .strict()
  .superRefine((value, ctx) => validateAssetPurposeTagsForKind(value.kind, value.tags, ctx));
