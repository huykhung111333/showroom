import { z } from "zod";
import { safeStorageKeySchema } from "./productSchemas.js";

const id = z.string().trim().min(1).max(120);
const name = z.string().trim().min(1).max(160);
const intensity = z.number().finite().nonnegative();
const unitInterval = z.number().finite().min(0).max(1);
const vector3 = z.array(z.number().finite()).length(3);
const backgroundMode = z.enum(["color", "hdr", "blurred-hdr"]);
const backgroundColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Background color must be a 6-digit hex color.");

export const environmentCreateSchema = z
  .object({
    id,
    name,
    hdrKey: safeStorageKeySchema,
    ambientIntensity: intensity,
    directionalIntensity: intensity,
    directionalPosition: vector3,
    environmentIntensity: intensity.optional(),
    backgroundMode: backgroundMode.optional(),
    backgroundColor: backgroundColor.optional(),
    backgroundBlurriness: unitInterval.optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const environmentUpdateSchema = environmentCreateSchema
  .omit({ id: true })
  .partial();
