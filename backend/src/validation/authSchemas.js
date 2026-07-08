import { z } from "zod";

// Password policy shared across seeding, admin user creation, and password
// changes so the rule lives in one place. See docs/08_ACCOUNT_SYSTEM_SPEC.md.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`);
