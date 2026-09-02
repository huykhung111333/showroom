import prisma from "./prisma.js";
import { logger } from "./logger.js";

// Every action string emitted by src/middleware/audit.js (and the auth routes)
// MUST appear here — the Audit API's `action` filter validates against this
// list, so a missing entry silently makes those events un-filterable.
export const AUDIT_ACTIONS = [
  "auth.login",
  "auth.google_login",
  "auth.google_link",
  "auth.register",
  "auth.verify_email",
  "auth.resend_verification",
  "auth.request_password_reset",
  "auth.reset_password",
  "auth.close_account",
  "auth.change_password",
  "profile.update",
  "profile.history.disable",
  "profile.session.revoke",
  "profile.session.revoke_others",
  "profile.avatar.replace",
  "profile.avatar.delete",
  "upload.create",
  "upload.complete",
  "upload.cancel",
  "asset.preview-regenerate",
  "asset.preview-image-set",
  "asset.preview-backfill",
  "asset.preview-job-state-change",
  "asset.derivative-job-state-change",
  "asset.delete",
  "asset.replace",
  "product.publish",
  "product.unpublish",
  "product.archive",
  "product.duplicate",
  "product.preview-rotate",
  // Publish-review lifecycle (Product and Showroom share these action strings).
  "publish_review.submit",
  "publish_review.approve",
  "publish_review.reject",
  "publish_review.cancel",
  "publish_review.override_publish",
  "environment.default-change",
  "showroom.save",
  "showroom.draft.restore",
  "showroom.working-copy.create",
  "showroom.working-copy.discard",
  "showroom.publish",
  "showroom.publish-changes",
  "showroom.preview-rotate",
  // Direct showroom status transitions (POST /:id/status), lowercased status.
  "showroom.status.draft",
  "showroom.status.published",
  "showroom.status.unlisted",
  "showroom.status.archived",
  "user.create",
  "user.update",
  "user.disable",
  "user.enable",
  "user.logout-all",
  "organization.create",
  "organization.update",
  "organization.disable",
  "organization.enable",
  "community.review.published",
  "community.review.hidden",
  "community.review.removed",
  "community.review.moderate",
  "community.comment.published",
  "community.comment.hidden",
  "community.comment.removed",
  "community.comment.moderate",
];

export const AUDIT_TARGET_TYPES = ["Asset", "AssetDerivativeJob", "AssetUploadSession", "Product", "Environment", "Showroom", "User", "Organization", "ProductReview", "ShowroomComment"];

const SENSITIVE_KEY_PATTERN =
  /authorization|api.?key|avatar.?key|bytes|cookie|credential|hash|password|presigned|secret|stack|token|upload.?key|url/i;
const MAX_DEPTH = 4;
const MAX_KEYS = 30;
const MAX_STRING_LENGTH = 300;

export async function recordAuditEvent(event, client = prisma) {
  try {
    const actor = normalizeActor(event);
    return await client.auditEvent.create({
      data: {
        action: event.action,
        targetType: event.targetType,
        targetId: normalizeIdentifier(event.targetId),
        actor: actor.actor,
        actorUserId: actor.actorUserId,
        actorEmail: actor.actorEmail,
        organizationId: actor.organizationId,
        actorSystemRoles: actor.actorSystemRoles,
        actorOrganizationRole: actor.actorOrganizationRole,
        ipAddress: normalizeIdentifier(event.ipAddress),
        userAgent: normalizeIdentifier(event.userAgent),
        success: Boolean(event.success),
        requestId: normalizeIdentifier(event.requestId) ?? "missing-request-id",
        metadata: sanitizeAuditMetadata(event.metadata),
      },
    });
  } catch (error) {
    logger.error(
      { requestId: normalizeIdentifier(event.requestId), action: normalizeIdentifier(event.action) },
      "Audit event could not be recorded",
    );
    return null;
  }
}

export function sanitizeAuditMetadata(value, depth = 0) {
  if (value == null) return null;
  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (typeof value === "string") return value.slice(0, MAX_STRING_LENGTH);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_KEYS).map((item) => sanitizeAuditMetadata(item, depth + 1));
  }
  if (typeof value !== "object") return String(value).slice(0, MAX_STRING_LENGTH);

  return Object.fromEntries(
    Object.entries(value)
      .slice(0, MAX_KEYS)
      .map(([key, item]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key)
          ? "[REDACTED]"
          : sanitizeAuditMetadata(item, depth + 1),
      ]),
  );
}

export function serializeAuditEvent(event) {
  return {
    id: event.id,
    action: event.action,
    targetType: event.targetType,
    targetId: event.targetId,
    actor: event.actor,
    actorUserId: event.actorUserId,
    actorEmail: event.actorEmail,
    organizationId: event.organizationId,
    actorSystemRoles: event.actorSystemRoles ?? [],
    actorOrganizationRole: event.actorOrganizationRole,
    ipAddress: event.ipAddress,
    userAgent: event.userAgent,
    success: event.success,
    requestId: event.requestId,
    metadata: sanitizeAuditMetadata(event.metadata),
    timestamp: event.createdAt,
  };
}

function normalizeIdentifier(value) {
  return typeof value === "string" && value ? value.slice(0, 300) : null;
}

function normalizeActor(event) {
  if (event.actor && typeof event.actor === "object") {
    const email = normalizeIdentifier(event.actor.email);
    return {
      actor: email ?? normalizeIdentifier(event.actor.userId) ?? "unknown",
      actorUserId: normalizeIdentifier(event.actor.userId),
      actorEmail: email,
      organizationId: normalizeIdentifier(event.actor.organizationId),
      actorSystemRoles: normalizeRoles(event.actor.systemRoles),
      actorOrganizationRole: normalizeIdentifier(event.actor.organizationRole),
    };
  }

  return {
    actor: normalizeIdentifier(event.actor) ?? normalizeIdentifier(event.actorEmail) ?? "admin-api-key",
    actorUserId: normalizeIdentifier(event.actorUserId),
    actorEmail: normalizeIdentifier(event.actorEmail),
    organizationId: normalizeIdentifier(event.organizationId),
    actorSystemRoles: normalizeRoles(event.actorSystemRoles),
    actorOrganizationRole: normalizeIdentifier(event.actorOrganizationRole),
  };
}

function normalizeRoles(value) {
  return Array.isArray(value)
    ? value.slice(0, MAX_KEYS).map((role) => normalizeIdentifier(role)).filter(Boolean)
    : [];
}
