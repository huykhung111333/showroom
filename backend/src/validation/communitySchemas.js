import { z } from "zod";

const CONTROL_CHARACTER = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;

export const communityTargetIdSchema = z.string().trim().min(1).max(191);

export const communityBodySchema = z.string().max(8_000).transform((value, context) => {
  const normalized = value
    .normalize("NFKC")
    .replace(/\r\n?/gu, "\n")
    .replace(/[\t ]+/gu, " ")
    .replace(/ *\n */gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  if (!normalized || CONTROL_CHARACTER.test(normalized)) {
    context.addIssue({ code: "custom", message: "Community content must be non-empty plain text" });
    return z.NEVER;
  }
  if (Array.from(normalized).length > 2_000) {
    context.addIssue({ code: "too_big", maximum: 2_000, origin: "string", inclusive: true });
    return z.NEVER;
  }
  return normalized;
});

export const createProductReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  body: communityBodySchema,
}).strict();

export const createShowroomCommentSchema = z.object({
  body: communityBodySchema,
}).strict();

export const updateCommunityContentSchema = z.object({
  body: communityBodySchema,
}).strict();

const communityReasonSchema = z.enum(["SPAM", "ABUSE", "HATE", "HARASSMENT", "PRIVACY", "ILLEGAL", "OTHER"]);

export const communityReportSchema = z.object({
  reason: communityReasonSchema,
}).strict();

export const communityModerationSchema = z.object({
  status: z.enum(["PUBLISHED", "HIDDEN", "REMOVED"]),
  reason: communityReasonSchema,
}).strict();

export const communityListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(512).optional(),
}).strict();

export const accountCommunityListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
}).strict();
