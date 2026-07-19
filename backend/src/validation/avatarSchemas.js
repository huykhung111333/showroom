import { z } from "zod";
import { AVATAR_MAX_INPUT_BYTES } from "../lib/avatarImage.js";

export const avatarInitiateSchema = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  sizeBytes: z.number().int().min(1).max(AVATAR_MAX_INPUT_BYTES),
}).strict();
