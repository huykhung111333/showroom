import { z } from "zod";
import { validateStorageKey } from "../lib/storageKey.js";

const MAX_ID_LENGTH = 120;
const MAX_NAME_LENGTH = 160;
const MAX_DESCRIPTION_LENGTH = 4000;
const MAX_STORAGE_KEY_LENGTH = 512;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const id = z.string().trim().min(1).max(MAX_ID_LENGTH);
const nonEmptyName = z.string().trim().min(1).max(MAX_NAME_LENGTH);
const description = z
  .string()
  .max(MAX_DESCRIPTION_LENGTH)
  .nullable()
  .optional();
const vector = z.array(z.number().finite()).length(3);
export const safeStorageKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_STORAGE_KEY_LENGTH)
  .refine(
    (value) => {
      try {
        validateStorageKey(value);
        return true;
      } catch {
        return false;
      }
    },
    "Storage path must be a safe relative path without traversal",
  );
const safeStorageKey = safeStorageKeySchema;
const hexColor = z
  .string()
  .trim()
  .refine((value) => HEX_COLOR_PATTERN.test(value), "Must be a valid hex color");

export const productCreateSchema = z
  .object({
    id,
    name: nonEmptyName,
    description,
    modelUrl: safeStorageKey,
    defaultColorId: id.nullable().optional(),
    defaultMaterialId: id.nullable().optional(),
  })
  .strict();

export const productUpdateSchema = productCreateSchema.omit({ id: true }).partial();

export const hotspotCreateSchema = z
  .object({
    id: id.optional(),
    title: nonEmptyName,
    description: z.string().max(MAX_DESCRIPTION_LENGTH),
    markerPosition: vector,
    cameraPosition: vector,
    target: vector,
  })
  .strict();

export const hotspotUpdateSchema = hotspotCreateSchema.omit({ id: true }).partial();

export const tourStepCreateSchema = z
  .object({
    id: id.optional(),
    order: z.number().int().nonnegative(),
    hotspotId: id.nullable().optional(),
    title: nonEmptyName,
    description: z.string().max(MAX_DESCRIPTION_LENGTH),
    cameraPosition: vector,
    target: vector,
    duration: z.number().finite().positive(),
  })
  .strict();

export const tourStepUpdateSchema = tourStepCreateSchema.omit({ id: true }).partial();

export const colorCreateSchema = z
  .object({
    id: id.optional(),
    label: nonEmptyName,
    value: hexColor.nullable().optional(),
    preserveOriginal: z.boolean().optional(),
  })
  .strict();

export const colorUpdateSchema = colorCreateSchema.omit({ id: true }).partial();

export const materialCreateSchema = z
  .object({
    id: id.optional(),
    label: nonEmptyName,
    roughness: z.number().finite().min(0).max(1).nullable().optional(),
    metalness: z.number().finite().min(0).max(1).nullable().optional(),
    preserveOriginal: z.boolean().optional(),
  })
  .strict();

export const materialUpdateSchema = materialCreateSchema
  .omit({ id: true })
  .partial();

const configColorsSchema = z.array(colorCreateSchema);
const configMaterialsSchema = z.array(materialCreateSchema);
const configHotspotsSchema = z.array(hotspotCreateSchema);
const configTourStepsSchema = z.array(tourStepCreateSchema);

export const productConfigCreateSchema = z
  .object({
    id,
    name: nonEmptyName,
    description,
    modelUrl: safeStorageKey,
    defaultColorId: id.nullable().optional(),
    defaultMaterialId: id.nullable().optional(),
    colors: configColorsSchema,
    materials: configMaterialsSchema,
    hotspots: configHotspotsSchema,
    tourSteps: configTourStepsSchema,
  })
  .strict();

export const productConfigReplaceSchema = z
  .object({
    name: nonEmptyName.optional(),
    description,
    modelUrl: safeStorageKey.optional(),
    defaultColorId: id.nullable().optional(),
    defaultMaterialId: id.nullable().optional(),
    colors: configColorsSchema.optional(),
    materials: configMaterialsSchema.optional(),
    hotspots: configHotspotsSchema.optional(),
    tourSteps: configTourStepsSchema.optional(),
  })
  .strict();
