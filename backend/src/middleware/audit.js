import { recordAuditEvent } from "../lib/audit.js";

export function auditAdminMutation(req, res, next) {
  const descriptor = describeAuditedMutation(req);
  if (!descriptor) return next();

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    res.locals.auditResponse = body;
    return originalJson(body);
  };

  res.once("finish", () => {
    if (!req.actor) return;
    const responseBody = res.locals.auditResponse;
    const event = descriptor(responseBody);
    void recordAuditEvent({
      ...event,
      actor: req.actor,
      requestId: req.requestId,
      ipAddress: req.ip,
      userAgent: req.get("user-agent"),
      success: res.statusCode >= 200 && res.statusCode < 400,
      metadata: {
        ...event.metadata,
        statusCode: res.statusCode,
      },
    });
  });

  return next();
}

export function auditSelfServiceMutation(req, res, next) {
  const descriptor = describeSelfServiceMutation(req);
  if (!descriptor) return next();

  res.once("finish", () => {
    if (!req.actor) return;
    const success = res.statusCode >= 200 && res.statusCode < 400;
    if (descriptor.failuresOnly && success) return;

    void recordAuditEvent({
      action: descriptor.action,
      targetType: "User",
      targetId: req.actor.userId,
      actor: req.actor,
      requestId: req.requestId,
      ipAddress: req.ip,
      userAgent: req.get("user-agent"),
      success,
      // Deliberately fixed and bounded: never copy request/response/error data.
      metadata: { statusCode: res.statusCode },
    });
  });

  return next();
}

function describeSelfServiceMutation(req) {
  const path = req.originalUrl.split("?")[0];

  if (req.method === "PATCH" && path === "/api/profile") {
    return {
      action: req.body?.isHistoryEnabled === false
        ? "profile.history.disable"
        : "profile.update",
    };
  }
  if (req.method === "PATCH" && path === "/api/profile/password") {
    // Successful password changes are recorded by the route before responding.
    return { action: "auth.change_password", failuresOnly: true };
  }
  if (req.method === "DELETE" && path === "/api/profile/sessions/others") {
    return { action: "profile.session.revoke_others" };
  }
  if (req.method === "DELETE" && /^\/api\/profile\/sessions\/[^/]+$/.test(path)) {
    return { action: "profile.session.revoke" };
  }
  if (
    req.method === "POST" &&
    /^\/api\/profile\/avatar-uploads\/[^/]+\/complete$/.test(path)
  ) {
    return { action: "profile.avatar.replace" };
  }
  if (req.method === "DELETE" && path === "/api/profile/avatar") {
    return { action: "profile.avatar.delete" };
  }

  return null;
}

function describeAuditedMutation(req) {
  const path = req.originalUrl.split("?")[0];
  const match = (pattern) => path.match(pattern);
  let result;

  if (req.method === "POST" && path === "/api/admin/release-notes") {
    return (body) => ({ action: "release_note.create", targetType: "ReleaseNote", targetId: body?.id });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/community\/(reviews|comments)\/([^/]+)\/moderation$/))) {
    const contentType = result[1] === "reviews" ? "review" : "comment";
    const targetType = result[1] === "reviews" ? "ProductReview" : "ShowroomComment";
    const status = ["PUBLISHED", "HIDDEN", "REMOVED"].includes(req.body?.status)
      ? req.body.status.toLowerCase()
      : "moderate";
    return (body) => ({
      action: `community.${contentType}.${status}`,
      targetType,
      targetId: decode(result[2]),
      metadata: {
        reason: req.body?.reason,
        resultStatus: body?.status,
      },
    });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/release-notes\/([^/]+)$/))) {
    return simpleTargetAction("release_note.update", "ReleaseNote", result[1]);
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/release-notes\/([^/]+)\/(publish|archive)$/))) {
    return simpleTargetAction(`release_note.${result[2]}`, "ReleaseNote", result[1]);
  }

  if (req.method === "POST" && path === "/api/admin/uploads") {
    return (body) => ({
      action: "upload.create",
      targetType: "Asset",
      targetId: body?.asset?.id ?? req.body?.assetId,
      metadata: { kind: req.body?.kind, retry: Boolean(req.body?.assetId) },
    });
  }
  if (req.method === "POST" && path === "/api/admin/uploads/sessions") {
    return (body) => ({
      action: "upload.create",
      targetType: "AssetUploadSession",
      targetId: body?.uploadId,
      metadata: { kind: req.body?.kind, idempotent: true },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/uploads\/sessions\/([^/]+)\/complete$/))) {
    return (body) => ({
      action: "upload.complete",
      targetType: body?.asset?.id ? "Asset" : "AssetUploadSession",
      targetId: body?.asset?.id ?? decode(result[1]),
      metadata: { resultStatus: body?.status, uploadId: decode(result[1]) },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/uploads\/sessions\/([^/]+)\/cancel$/))) {
    return (body) => ({
      action: "upload.cancel",
      targetType: "AssetUploadSession",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/uploads\/([^/]+)\/complete$/))) {
    return (body) => ({
      action: "upload.complete",
      targetType: "Asset",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/uploads\/([^/]+)\/cancel$/))) {
    return (body) => ({
      action: "upload.cancel",
      targetType: "Asset",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/assets\/([^/]+)\/preview\/regenerate$/))) {
    return (body) => ({
      action: "asset.preview-regenerate",
      targetType: "Asset",
      targetId: decode(result[1]),
      metadata: { previewStatus: body?.previewStatus, previewJobId: body?.previewJobId },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/assets\/([^/]+)\/preview\/image$/))) {
    return (body) => ({
      action: "asset.preview-image-set",
      targetType: "Asset",
      targetId: decode(result[1]),
      metadata: {
        imageAssetId: req.body?.imageAssetId,
        previewStatus: body?.previewStatus,
        previewJobId: body?.previewJobId,
      },
    });
  }
  if (req.method === "POST" && path === "/api/admin/assets/preview/backfill") {
    return (body) => ({
      action: "asset.preview-backfill",
      targetType: "Asset",
      targetId: null,
      metadata: {
        kind: req.body?.kind,
        limit: req.body?.limit,
        onlyMissing: req.body?.onlyMissing,
        queued: body?.queued,
        skipped: body?.skipped,
      },
    });
  }
  if (req.method === "DELETE" && (result = match(/^\/api\/admin\/assets\/([^/]+)$/))) {
    return () => ({
      action: "asset.delete",
      targetType: "Asset",
      targetId: decode(result[1]),
    });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/products\/([^/]+)\/model-asset$/))) {
    return (body) => ({
      action: "asset.replace",
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: {
        assetId: req.body?.assetId,
        previousAssetId: body?.previousAsset?.id,
      },
    });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/environments\/([^/]+)\/hdr-asset$/))) {
    return (body) => ({
      action: "asset.replace",
      targetType: "Environment",
      targetId: decode(result[1]),
      metadata: {
        assetId: req.body?.assetId,
        previousAssetId: body?.previousAsset?.id,
      },
    });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/products\/([^/]+)\/(publish|unpublish|archive)$/))) {
    return (body) => ({
      action: `product.${result[2]}`,
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/products\/([^/]+)\/publish$/))) {
    return (body) => ({
      action: "product.publish",
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && path === "/api/admin/products") {
    return (body) => ({
      action: "product.create",
      targetType: "Product",
      targetId: body?.id,
      metadata: { name: req.body?.name },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/products\/([^/]+)\/revert$/))) {
    return (body) => ({
      action: "product.revert",
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: { revision: body?.revision },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/products\/([^/]+)\/preset$/))) {
    return () => ({
      action: "product.preset-apply",
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: { presetId: req.body?.presetId, mergeMode: req.body?.mergeMode },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/products\/([^/]+)\/duplicate$/))) {
    return (body) => ({
      action: "product.duplicate",
      targetType: "Product",
      targetId: body?.id,
      metadata: {
        sourceProductId: decode(result[1]),
        destinationOrganizationId: body?.organizationId ?? null,
        resultStatus: body?.status,
      },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/products\/([^/]+)\/preview\/rotate$/))) {
    // Record the fact of a rotation only — never the raw token value.
    return simpleTargetAction("product.preview-rotate", "Product", result[1]);
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/products\/([^/]+)\/reviews$/))) {
    return (body) => ({
      action: "publish_review.submit",
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: { reviewId: body?.id, resultStatus: body?.status },
    });
  }
  if (
    req.method === "POST" &&
    (result = match(/^\/api\/admin\/products\/([^/]+)\/reviews\/([^/]+)\/(approve|reject|cancel|override-publish)$/))
  ) {
    // AuditEvent.requestId is @unique — approve's atomic publish and any
    // draftHash-mismatch → STALE outcome are not separate audit actions,
    // they're metadata.resultStatus on this one event (docs/DECISIONS.md).
    const action = result[3] === "override-publish" ? "override_publish" : result[3];
    return (body) => ({
      action: `publish_review.${action}`,
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: { reviewId: decode(result[2]), resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/preview\/rotate$/))) {
    return simpleTargetAction("showroom.preview-rotate", "Showroom", result[1]);
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/generated-preview$/))) {
    return simpleTargetAction("showroom.preview.generate", "Showroom", result[1]);
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/reviews$/))) {
    return (body) => ({
      action: "publish_review.submit",
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { reviewId: body?.id, resultStatus: body?.status },
    });
  }
  if (
    req.method === "POST" &&
    (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/reviews\/([^/]+)\/(approve|reject|cancel|override-publish)$/))
  ) {
    const action = result[3] === "override-publish" ? "override_publish" : result[3];
    return (body) => ({
      action: `publish_review.${action}`,
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { reviewId: decode(result[2]), resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && path === "/api/admin/environments" && req.body?.isDefault === true) {
    return (body) => ({
      action: "environment.default-change",
      targetType: "Environment",
      targetId: body?.id ?? req.body?.id,
    });
  }
  if (
    req.method === "PATCH" &&
    req.body?.isDefault === true &&
    (result = match(/^\/api\/admin\/environments\/([^/]+)$/))
  ) {
    return () => ({
      action: "environment.default-change",
      targetType: "Environment",
      targetId: decode(result[1]),
    });
  }
  if (req.method === "PUT" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/snapshot$/))) {
    return () => ({
      action: "showroom.save",
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { thumbnailChanged: req.body?.thumbnailAssetId != null },
    });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/draft$/))) {
    return (body) => ({
      action: "showroom.save",
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { version: body?.version },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/draft-revisions\/[^/]+\/restore$/))) {
    return (body) => ({
      action: "showroom.draft.restore",
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { version: body?.version },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/draft$/))) {
    return () => ({
      action: "showroom.working-copy.create",
      targetType: "Showroom",
      targetId: decode(result[1]),
    });
  }
  if (req.method === "DELETE" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/draft$/))) {
    return () => ({
      action: "showroom.working-copy.discard",
      targetType: "Showroom",
      targetId: decode(result[1]),
    });
  }
  if ((req.method === "PATCH" || req.method === "POST") && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/publish$/))) {
    return (body) => ({
      action: "showroom.publish",
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/status$/))) {
    return (body) => ({
      action: `showroom.status.${String(req.body?.status ?? "change").toLowerCase()}`,
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/showrooms\/([^/]+)\/draft\/publish$/))) {
    return (body) => ({
      action: "showroom.publish-changes",
      targetType: "Showroom",
      targetId: decode(result[1]),
      metadata: { resultStatus: body?.status },
    });
  }
  if (req.method === "POST" && path === "/api/admin/users") {
    return (body) => ({
      action: "user.create",
      targetType: "User",
      targetId: body?.id,
      metadata: {
        email: req.body?.email,
        organizationId: req.body?.organizationId ?? null,
        organizationRole: req.body?.organizationRole ?? null,
        systemRoles: req.body?.systemRoles ?? [],
      },
    });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/users\/([^/]+)$/))) {
    return () => ({
      action: "user.update",
      targetType: "User",
      targetId: decode(result[1]),
      metadata: {
        displayName: req.body?.displayName,
        organizationRole: req.body?.organizationRole,
        systemRoles: req.body?.systemRoles,
      },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/users\/([^/]+)\/disable$/))) {
    return simpleTargetAction("user.disable", "User", result[1]);
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/users\/([^/]+)\/enable$/))) {
    return simpleTargetAction("user.enable", "User", result[1]);
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/users\/([^/]+)\/logout-all$/))) {
    return simpleTargetAction("user.logout-all", "User", result[1]);
  }
  if (req.method === "POST" && path === "/api/admin/organizations") {
    return (body) => ({
      action: "organization.create",
      targetType: "Organization",
      targetId: body?.id,
      metadata: { name: req.body?.name, slug: req.body?.slug, publishPolicy: req.body?.publishPolicy },
    });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/admin\/organizations\/([^/]+)$/))) {
    return () => ({
      action: "organization.update",
      targetType: "Organization",
      targetId: decode(result[1]),
      metadata: { name: req.body?.name, slug: req.body?.slug, publishPolicy: req.body?.publishPolicy },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/organizations\/([^/]+)\/disable$/))) {
    const id = result[1];
    return () => ({
      action: "organization.disable",
      targetType: "Organization",
      targetId: decode(id),
      metadata: { revokedSessionCount: req.res?.locals?.revokedSessionCount ?? 0 },
    });
  }
  if (req.method === "POST" && (result = match(/^\/api\/admin\/organizations\/([^/]+)\/enable$/))) {
    return simpleTargetAction("organization.enable", "Organization", result[1]);
  }

  // Legacy `/api/products/*` router (backend/src/routes/productRoutes.js) —
  // not mounted under /api/admin, so it needs its own descriptors here.
  if (req.method === "POST" && (path === "/api/products" || path === "/api/products/with-config")) {
    return (body) => ({ action: "product.create", targetType: "Product", targetId: body?.id });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/products\/([^/]+)\/config$/))) {
    return () => ({ action: "product.update", targetType: "Product", targetId: decode(result[1]) });
  }
  if (req.method === "PATCH" && (result = match(/^\/api\/products\/([^/]+)$/))) {
    return () => ({ action: "product.update", targetType: "Product", targetId: decode(result[1]) });
  }
  if (req.method === "DELETE" && (result = match(/^\/api\/products\/([^/]+)$/))) {
    return () => ({ action: "product.delete", targetType: "Product", targetId: decode(result[1]) });
  }
  if (
    (req.method === "POST" || req.method === "PATCH" || req.method === "DELETE") &&
    (result = match(/^\/api\/products\/([^/]+)\/(hotspots|tour-steps|colors|materials)(?:\/([^/]+))?$/))
  ) {
    const verb = req.method === "POST" ? "create" : req.method === "PATCH" ? "update" : "delete";
    const resource = result[2].replace("-", "_");
    return () => ({
      action: `product.${resource}.${verb}`,
      targetType: "Product",
      targetId: decode(result[1]),
      metadata: result[3] ? { recordId: decode(result[3]) } : undefined,
    });
  }

  return null;
}

// Shared shape for the "just record this action against this id" cases —
// no body-derived metadata, so the descriptor ignores its `body` argument.
function simpleTargetAction(action, targetType, id) {
  return () => ({ action, targetType, targetId: decode(id) });
}

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
