import { z } from "zod";
import { passwordSchema } from "./authSchemas.js";

const orgRole = z.enum(["ORG_ADMIN", "ORG_EDITOR", "ORG_VIEWER"]);
const systemRole = z.enum(["SYSTEM_ADMIN", "SYSTEM_EDITOR"]);

export const userCreateSchema = z
  .object({
    email: z.string().trim().email().max(255),
    displayName: z.string().trim().min(1).max(200),
    temporaryPassword: passwordSchema,
    organizationId: z.string().min(1).optional(),
    organizationRole: orgRole.optional(),
    systemRoles: z.array(systemRole).max(1).optional(),
  })
  .strict();

export const userUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(200).optional(),
    organizationRole: orgRole.optional(),
    systemRoles: z.array(systemRole).max(1).optional(),
  })
  .strict();
