import prisma from "../lib/prisma.js";
import { ApiError } from "./errors.js";
import { canAccessResource, hasPermission } from "../lib/authz.js";
import { PERMISSIONS } from "../lib/permissions.js";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * For resources that have no org ownership (Environment, ShowroomTemplate,
 * ProductPreset): anyone authenticated may read/use them, but only actors with
 * system.shared.manage may mutate them. Closes the hole where any admin could
 * edit shared templates another org depends on.
 */
export function requireSystemManageForMutations(req, res, next) {
  if (!UNSAFE_METHODS.has(req.method)) return next();
  return requirePermission(PERMISSIONS.SYSTEM_SHARED_MANAGE)(req, res, next);
}

/**
 * Throw the right ApiError if the actor may not perform `action` on a loaded
 * resource ({ organizationId, deletedAt }). 404 for reads (don't leak
 * cross-org existence), 403 for writes.
 */
export function assertResourceAccess(actor, resource, action, label = "Resource") {
  if (!resource || resource.deletedAt) throw new ApiError(404, `${label} not found`);
  if (!canAccessResource(actor, resource, action)) {
    throw action === "read"
      ? new ApiError(404, `${label} not found`)
      : new ApiError(403, "Insufficient permissions");
  }
}

/**
 * Guard an Asset, Product, or other resource supplied as a reference rather
 * than as the route's root resource. References always use read semantics:
 * same-org and shared resources are usable, while missing, deleted, and
 * cross-org resources are all reported as 404 so their existence is not
 * disclosed. Kind and lifecycle checks remain the caller's domain-specific
 * responsibility.
 */
export function assertReferencedResourceAccess(actor, resource, label = "Resource") {
  assertResourceAccess(actor, resource, "read", label);
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (hasPermission(req.actor, permission)) return next();
    return next(new ApiError(403, "Insufficient permissions"));
  };
}

export function requireSystemRole(role) {
  return (req, res, next) => {
    if (req.actor?.systemRoles?.includes(role)) return next();
    return next(new ApiError(403, "Requires a system role"));
  };
}

export function requireOrgRole(role) {
  return (req, res, next) => {
    if (req.actor?.organizationRole === role) return next();
    return next(new ApiError(403, "Requires an organization role"));
  };
}

const OWNERSHIP_SELECT = { id: true, organizationId: true, deletedAt: true };

const RESOURCE_LOADERS = {
  Product: (id) => prisma.product.findUnique({ where: { id }, select: OWNERSHIP_SELECT }),
  Showroom: (id) => prisma.showroom.findUnique({ where: { id }, select: OWNERSHIP_SELECT }),
  Asset: (id) => prisma.asset.findUnique({ where: { id }, select: { ...OWNERSHIP_SELECT, visibility: true } }),
};

export async function resolveResourceScope(resourceType, id) {
  const loader = RESOURCE_LOADERS[resourceType];
  if (!loader) throw new Error(`No resource loader for ${resourceType}`);
  return loader(id);
}

/**
 * Load the resource named by `paramName` and ensure the actor may perform
 * `action` on it. Reads on an out-of-scope resource return 404 (don't reveal
 * existence across orgs); writes return 403. The loaded resource is attached to
 * `req.resource`.
 */
export function requireResourceAccess(resourceType, paramName, action) {
  return async (req, res, next) => {
    try {
      const id = req.params[paramName];
      const resource = await resolveResourceScope(resourceType, id);
      if (!resource || resource.deletedAt) {
        return next(new ApiError(404, `${resourceType} not found`));
      }
      if (!canAccessResource(req.actor, resource, action)) {
        return next(
          action === "read"
            ? new ApiError(404, `${resourceType} not found`)
            : new ApiError(403, "Insufficient permissions"),
        );
      }
      req.resource = resource;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
