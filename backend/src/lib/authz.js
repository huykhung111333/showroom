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
 * Can `actor` perform `action` ("read" | "write" | "delete") on a resource with
 * the given ownership ({ organizationId, deletedAt })?
 *
 * - Soft-deleted resources are inaccessible.
 * - Shared/system resources (organizationId null): everyone reads; only
 *   system.shared.manage may mutate.
 * - Org-owned resources: system admins act cross-org (via org.content.write);
 *   org actors only within their own org and with org.content.write.
 */
export function canAccessResource(actor, resource, action = "read") {
  if (!actor || !resource || resource.deletedAt) return false;
  const isShared = resource.organizationId == null;

  if (action === "read") {
    if (isSystemActor(actor)) return true;
    return isShared || resource.organizationId === actor.organizationId;
  }

  // write / delete
  if (isShared) {
    return hasPermission(actor, PERMISSIONS.SYSTEM_SHARED_MANAGE);
  }
  if (isSystemActor(actor)) {
    return hasPermission(actor, PERMISSIONS.ORG_CONTENT_WRITE);
  }
  return (
    resource.organizationId === actor.organizationId &&
    hasPermission(actor, PERMISSIONS.ORG_CONTENT_WRITE)
  );
}

/**
 * Synthetic full-access actor for requests authenticated via the legacy
 * Bearer/env-admin (or test API key) path, which predates real user accounts.
 * Keeps dual-auth working until the legacy path is removed in Phase 6.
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
