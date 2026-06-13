import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";

const id = z.string().trim().min(1).max(120);
const name = z.string().trim().min(1).max(160);
const intensity = z.number().finite().nonnegative();
const vector3 = z.array(z.number().finite()).length(3);

export const environmentCreateSchema = z
  .object({
    id,
    name,
    hdrKey: safeStorageKeySchema,
    ambientIntensity: intensity,
    directionalIntensity: intensity,
    directionalPosition: vector3,
    isDefault: z.boolean().optional(),
  })
  .strict();

export const environmentUpdateSchema = environmentCreateSchema
  .omit({ id: true })
  .partial();
