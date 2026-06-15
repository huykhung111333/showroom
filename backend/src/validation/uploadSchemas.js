import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";

const assetKind = z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]);

const UPLOAD_ALLOWED_PREFIXES = ["public/", "products/", "hdr/"];
const allowedPrefixSchema = safeStorageKeySchema.refine(
  (k) => UPLOAD_ALLOWED_PREFIXES.some((p) => k.startsWith(p)),
  { message: "Key must start with an allowed prefix: public/, products/, or hdr/" },
);

export const uploadCreateSchema = z
  .object({
    assetId: z.string().trim().min(1).optional(),
    key: allowedPrefixSchema,
    kind: assetKind,
    filename: z.string().trim().min(1).max(255),
    declaredSizeBytes: z.number().int().positive(),
    declaredContentType: z.string().trim().min(1).max(255),
  })
  .strict();
