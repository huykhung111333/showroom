import { PERMISSIONS } from "./permissions.js";
import { derivePermissions } from "./permissions.js";

export function hasPermission(actor, permission) {
  return Boolean(actor?.permissions?.includes(permission));
}

/** A system-scope actor can see across organizations. */
export function isSystemActor(actor) {
  return Boolean(actor?.systemRoles?.length);
}

/**
 * Prisma `where` fragment scoping a list query to what the actor may see:
 * system actors see every org plus shared/system; org actors see only their
 * own org plus shared/system (organizationId null). Soft-deleted rows are
 * always excluded.
 */
export function resourceScopeWhere(actor) {
  const base = { deletedAt: null };
  if (isSystemActor(actor)) return base;
  return {
    ...base,
    OR: [{ organizationId: actor?.organizationId ?? null }, { organizationId: null }],
  };
}

/**
 * Can `actor` perform `action` ("read" | "write" | "delete" | "publish") on a
 * resource with the given ownership ({ organizationId, deletedAt })?
 *
 * - Soft-deleted resources are inaccessible.
 * - Shared/system resources (organizationId null): everyone reads; only
 *   system.shared.manage may mutate (write/delete/publish alike).
 * - Org-owned resources: system admins act cross-org (via org.content.write);
 *   org actors only within their own org and with org.content.write.
 * - "publish" checks org.content.publish instead of org.content.write — the
 *   two diverge for ORG_EDITOR once its org's publishPolicy is
 *   REQUIRE_APPROVAL (docs/10_PUBLISH_APPROVAL_SPEC.md Decisions #2, #7):
 *   that actor can still write/save a draft but can no longer publish it
 *   directly, and must submit it for review instead.
 */
export function canAccessResource(actor, resource, action = "read") {
  if (!actor || !resource || resource.deletedAt) return false;
  const isShared = resource.organizationId == null;

  if (action === "read") {
    if (isSystemActor(actor)) return true;
    return isShared || resource.organizationId === actor.organizationId;
  }

  const requiredPermission =
    action === "publish" ? PERMISSIONS.ORG_CONTENT_PUBLISH : PERMISSIONS.ORG_CONTENT_WRITE;

  // write / delete / publish
  if (isShared) {
    return hasPermission(actor, PERMISSIONS.SYSTEM_SHARED_MANAGE);
  }
  if (isSystemActor(actor)) {
    return hasPermission(actor, requiredPermission);
  }
  return resource.organizationId === actor.organizationId && hasPermission(actor, requiredPermission);
}

/**
 * Synthetic full-access actor for test helper requests, which predate real
 * user accounts. This must only be reachable in NODE_ENV=test.
 */
export function legacySystemActor(identity) {
  return {
    userId: null,
    email: identity ?? "legacy-admin",
    systemRoles: ["SYSTEM_ADMIN"],
    organizationId: null,
    organizationRole: null,
    permissions: derivePermissions(["SYSTEM_ADMIN"], null),
    sessionId: null,
    legacy: true,
  };
}
