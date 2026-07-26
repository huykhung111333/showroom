import { z } from "zod";
import { passwordSchema } from "./authSchemas.js";

function isIanaTimezone(value) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

export const profileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(200).optional(),
    locale: z.enum(["vi", "en"]).optional(),
    theme: z.enum(["system", "light", "dark"]).optional(),
    timezone: z.string().trim().min(1).max(100).refine(isIanaTimezone, "Invalid IANA timezone").optional(),
    isHistoryEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "At least one profile field is required");

export const profilePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: passwordSchema,
  })
  .strict();

export const profileCloseSchema = z
  .object({
    currentPassword: z.string().min(1),
  })
  .strict();
