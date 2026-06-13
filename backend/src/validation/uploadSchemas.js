import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";

const assetKind = z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]);

export const uploadCreateSchema = z
  .object({
    assetId: z.string().trim().min(1).optional(),
    key: safeStorageKeySchema,
    kind: assetKind,
    filename: z.string().trim().min(1).max(255),
    declaredSizeBytes: z.number().int().positive(),
    declaredContentType: z.string().trim().min(1).max(255),
  })
  .strict();
