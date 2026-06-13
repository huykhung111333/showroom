import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";

const assetKind = z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]);

export const assetCreateSchema = z
  .object({
    key: safeStorageKeySchema,
    kind: assetKind,
  })
  .strict();

export const assetUpdateSchema = assetCreateSchema.partial().strict();
