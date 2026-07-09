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
  SYSTEM_PUBLISH_REVIEW: "system.publish.review",
  SYSTEM_PUBLISH_OVERRIDE: "system.publish.override",
  ORG_USERS_MANAGE: "org.users.manage",
  ORG_CONTENT_WRITE: "org.content.write",
  ORG_CONTENT_PUBLISH: "org.content.publish",
  ORG_CONTENT_SUBMIT_PUBLISH: "org.content.submit_publish",
  ORG_CONTENT_REVIEW_PUBLISH: "org.content.review_publish",
  ORG_AUDIT_READ: "org.audit.read",
});

export const SYSTEM_ROLES = Object.freeze(["SYSTEM_ADMIN", "SYSTEM_EDITOR"]);
export const ORG_ROLES = Object.freeze(["ORG_ADMIN", "ORG_EDITOR", "ORG_VIEWER"]);

const ALL_SYSTEM_PERMISSIONS = [
  PERMISSIONS.SYSTEM_ORGANIZATIONS_MANAGE,
  PERMISSIONS.SYSTEM_USERS_MANAGE,
  PERMISSIONS.SYSTEM_SHARED_MANAGE,
  PERMISSIONS.SYSTEM_AUDIT_READ,
  PERMISSIONS.SYSTEM_PUBLISH_REVIEW,
  PERMISSIONS.SYSTEM_PUBLISH_OVERRIDE,
];

const ALL_ORG_PERMISSIONS = [
  PERMISSIONS.ORG_USERS_MANAGE,
  PERMISSIONS.ORG_CONTENT_WRITE,
  PERMISSIONS.ORG_CONTENT_PUBLISH,
  PERMISSIONS.ORG_CONTENT_SUBMIT_PUBLISH,
  PERMISSIONS.ORG_CONTENT_REVIEW_PUBLISH,
  PERMISSIONS.ORG_AUDIT_READ,
];

const SYSTEM_ROLE_PERMISSIONS = {
  // Full system control plus every org permission (cross-org).
  SYSTEM_ADMIN: [...ALL_SYSTEM_PERMISSIONS, ...ALL_ORG_PERMISSIONS],
  // Shared/system content + audit + cross-org publish escalation only; no
  // org-owned content writes by default.
  SYSTEM_EDITOR: [
    PERMISSIONS.SYSTEM_SHARED_MANAGE,
    PERMISSIONS.SYSTEM_AUDIT_READ,
    PERMISSIONS.SYSTEM_PUBLISH_REVIEW,
    PERMISSIONS.SYSTEM_PUBLISH_OVERRIDE,
  ],
};

// ORG_EDITOR's ORG_CONTENT_PUBLISH is intentionally absent here — it is
// conditional on the org's publishPolicy and resolved in derivePermissions
// below, not a static role grant (docs/10_PUBLISH_APPROVAL_SPEC.md Decisions
// #2 and #7).
const ORG_ROLE_PERMISSIONS = {
  ORG_ADMIN: [
    PERMISSIONS.ORG_USERS_MANAGE,
    PERMISSIONS.ORG_CONTENT_WRITE,
    PERMISSIONS.ORG_CONTENT_PUBLISH,
    PERMISSIONS.ORG_CONTENT_REVIEW_PUBLISH,
    PERMISSIONS.ORG_AUDIT_READ,
  ],
  ORG_EDITOR: [PERMISSIONS.ORG_CONTENT_WRITE, PERMISSIONS.ORG_CONTENT_SUBMIT_PUBLISH],
  // Read access is enforced by scoping, not a permission string.
  ORG_VIEWER: [],
};

/**
 * Derive the flat permission set for an actor from its system roles, its
 * single org role, and its organization's publish policy. Deduplicated and
 * sorted for stable output.
 *
 * `publishPolicy` only affects ORG_EDITOR: it keeps direct-publish
 * (`org.content.publish`) when the org is `DIRECT` (the default — matches
 * pre-Phase-7 behavior) and loses it when the org is `REQUIRE_APPROVAL`,
 * where it must submit for review instead. ORG_ADMIN/SYSTEM_ADMIN always
 * keep direct publish regardless of policy (see
 * docs/10_PUBLISH_APPROVAL_SPEC.md Decisions #2 and #7).
 *
 * @param {string[]} [systemRoles]
 * @param {string|null} [orgRole]
 * @param {"DIRECT"|"REQUIRE_APPROVAL"} [publishPolicy]
 * @returns {string[]}
 */
export function derivePermissions(systemRoles = [], orgRole = null, publishPolicy = "DIRECT") {
  const set = new Set();
  for (const role of systemRoles ?? []) {
    for (const permission of SYSTEM_ROLE_PERMISSIONS[role] ?? []) set.add(permission);
  }
  for (const permission of ORG_ROLE_PERMISSIONS[orgRole] ?? []) set.add(permission);
  if (orgRole === "ORG_EDITOR" && publishPolicy === "DIRECT") {
    set.add(PERMISSIONS.ORG_CONTENT_PUBLISH);
  }
  return [...set].sort();
}
