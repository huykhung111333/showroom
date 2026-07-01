import prisma from "./prisma.js";

export const AUDIT_ACTIONS = [
  "upload.create",
  "upload.complete",
  "upload.cancel",
  "asset.preview-regenerate",
  "asset.preview-image-set",
  "asset.preview-backfill",
  "asset.preview-job-state-change",
  "asset.delete",
  "asset.replace",
  "product.publish",
  "product.unpublish",
  "product.archive",
  "environment.default-change",
  "showroom.save",
  "showroom.working-copy.create",
  "showroom.working-copy.discard",
  "showroom.publish",
  "showroom.publish-changes",
];

export const AUDIT_TARGET_TYPES = ["Asset", "Product", "Environment", "Showroom"];

const SENSITIVE_KEY_PATTERN =
  /authorization|api.?key|cookie|credential|password|presigned|secret|stack|token|upload.?key|url/i;
const MAX_DEPTH = 4;
const MAX_KEYS = 30;
const MAX_STRING_LENGTH = 300;

export async function recordAuditEvent(event, client = prisma) {
  try {
    return await client.auditEvent.create({
      data: {
        action: event.action,
        targetType: event.targetType,
        targetId: normalizeIdentifier(event.targetId),
        actor: normalizeIdentifier(event.actor) ?? "admin-api-key",
        success: Boolean(event.success),
        requestId: normalizeIdentifier(event.requestId) ?? "missing-request-id",
        metadata: sanitizeAuditMetadata(event.metadata),
      },
    });
  } catch {
    console.error(`[${event.requestId ?? "no-request-id"}] Audit event could not be recorded`);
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
    success: event.success,
    requestId: event.requestId,
    metadata: sanitizeAuditMetadata(event.metadata),
    timestamp: event.createdAt,
  };
}

function normalizeIdentifier(value) {
  return typeof value === "string" && value ? value.slice(0, 300) : null;
}
