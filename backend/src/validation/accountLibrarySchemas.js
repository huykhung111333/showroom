import { z } from "zod";

const limitSchema = z.string()
  .regex(/^\d+$/, "limit must be an integer")
  .transform(Number)
  .refine((value) => value >= 1 && value <= 100, "limit must be from 1 to 100")
  .optional();

const offsetSchema = z.string()
  .regex(/^\d+$/, "offset must be an integer")
  .transform(Number)
  .refine((value) => Number.isSafeInteger(value) && value <= 10_000, "offset must be from 0 to 10000")
  .optional();

export const favoritesQuerySchema = z.object({
  targetType: z.enum(["PRODUCT", "SHOWROOM"]).optional(),
  limit: limitSchema,
  offset: offsetSchema,
}).strict().transform((query) => ({
  targetType: query.targetType,
  limit: query.limit ?? 20,
  offset: query.offset ?? 0,
}));

export const recentlyViewedQuerySchema = favoritesQuerySchema;

export const favoriteTargetIdSchema = z.string().trim().min(1).max(200);
