import { z } from "zod";
import { passwordSchema } from "./authSchemas.js";

const email = z.string().trim().email().max(255).transform((value) => value.toLowerCase());

export const customerRegisterSchema = z
  .object({
    email,
    password: passwordSchema,
    displayName: z.string().trim().min(1).max(200),
  })
  .strict();

export const customerLoginSchema = z
  .object({
    email,
    password: z.string().min(1).max(500),
    rememberMe: z.boolean().optional(),
  })
  .strict();

const accountToken = z.string().trim().min(1).max(500);

export const emailOnlySchema = z.object({ email }).strict();

export const verifyEmailSchema = z.object({ token: accountToken }).strict();

export const resetPasswordSchema = z
  .object({ token: accountToken, newPassword: passwordSchema })
  .strict();
