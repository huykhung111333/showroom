import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";

const assetKind = z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]);
const assetStatus = z.enum(["PENDING", "READY", "INVALID", "MISSING"]);

export const assetCreateSchema = z
  .object({
    key: safeStorageKeySchema,
    kind: assetKind,
  })
  .strict();

export const assetUpdateSchema = z
  .object({
    key: safeStorageKeySchema.optional(),
    kind: assetKind.optional(),
    name: z.string().trim().max(255).optional(),
    description: z.string().trim().max(500).optional(),
    status: assetStatus.optional(),
  })
  .strict();
