/**
 * MVP permission catalog. Permission strings are an API contract returned by
 * `GET /api/admin/auth/me` and consumed by `requirePermission`; roles map to
 * permission sets server-side. Add new permissions here, never ad hoc in
 * routes. See docs/08_ACCOUNT_SYSTEM_SPEC.md § Permission Catalog.
 */
export const PERMISSIONS = Object.freeze({
  SYSTEM_ORGANIZATIONS_MANAGE: "system.organizations.manage",
  SYSTEM_USERS_MANAGE: "system.users.manage",
  SYSTEM_SHARED_MANAGE: "system.shared.manage",
  SYSTEM_AUDIT_READ: "system.audit.read",
  ORG_USERS_MANAGE: "org.users.manage",
  ORG_CONTENT_WRITE: "org.content.write",
  ORG_CONTENT_PUBLISH: "org.content.publish",
  ORG_AUDIT_READ: "org.audit.read",
});

export const SYSTEM_ROLES = Object.freeze(["SYSTEM_ADMIN", "SYSTEM_EDITOR"]);
export const ORG_ROLES = Object.freeze(["ORG_ADMIN", "ORG_EDITOR", "ORG_VIEWER"]);

const ALL_SYSTEM_PERMISSIONS = [
  PERMISSIONS.SYSTEM_ORGANIZATIONS_MANAGE,
  PERMISSIONS.SYSTEM_USERS_MANAGE,
  PERMISSIONS.SYSTEM_SHARED_MANAGE,
  PERMISSIONS.SYSTEM_AUDIT_READ,
];

const ALL_ORG_PERMISSIONS = [
  PERMISSIONS.ORG_USERS_MANAGE,
  PERMISSIONS.ORG_CONTENT_WRITE,
  PERMISSIONS.ORG_CONTENT_PUBLISH,
  PERMISSIONS.ORG_AUDIT_READ,
];

const SYSTEM_ROLE_PERMISSIONS = {
  // Full system control plus every org permission (cross-org).
  SYSTEM_ADMIN: [...ALL_SYSTEM_PERMISSIONS, ...ALL_ORG_PERMISSIONS],
  // Shared/system content + audit only; no org-owned content writes by default.
  SYSTEM_EDITOR: [PERMISSIONS.SYSTEM_SHARED_MANAGE, PERMISSIONS.SYSTEM_AUDIT_READ],
};

const ORG_ROLE_PERMISSIONS = {
  ORG_ADMIN: [
    PERMISSIONS.ORG_USERS_MANAGE,
    PERMISSIONS.ORG_CONTENT_WRITE,
    PERMISSIONS.ORG_CONTENT_PUBLISH,
    PERMISSIONS.ORG_AUDIT_READ,
  ],
  ORG_EDITOR: [PERMISSIONS.ORG_CONTENT_WRITE, PERMISSIONS.ORG_CONTENT_PUBLISH],
  // Read access is enforced by scoping, not a permission string.
  ORG_VIEWER: [],
};

/**
 * Derive the flat permission set for an actor from its system roles and its
 * single org role. Deduplicated and sorted for stable output.
 *
 * @param {string[]} [systemRoles]
 * @param {string|null} [orgRole]
 * @returns {string[]}
 */
export function derivePermissions(systemRoles = [], orgRole = null) {
  const set = new Set();
  for (const role of systemRoles ?? []) {
    for (const permission of SYSTEM_ROLE_PERMISSIONS[role] ?? []) set.add(permission);
  }
  for (const permission of ORG_ROLE_PERMISSIONS[orgRole] ?? []) set.add(permission);
  return [...set].sort();
}
