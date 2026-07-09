import { z } from "zod";

const slug = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9-]+$/, "Slug may only contain lowercase letters, numbers, and hyphens");

export const organizationCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    slug: slug.optional(),
    publishPolicy: z.enum(["DIRECT", "REQUIRE_APPROVAL"]).optional(),
  })
  .strict();

export const organizationUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    slug: slug.optional(),
    publishPolicy: z.enum(["DIRECT", "REQUIRE_APPROVAL"]).optional(),
  })
  .strict();
