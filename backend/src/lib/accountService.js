import { ApiError } from "../middleware/errors.js";

export function assertSingleStaffRole({ systemRoles = [], organizationId = null, organizationRole = null }) {
  const uniqueSystemRoles = new Set(systemRoles);
  const hasSystemRole = uniqueSystemRoles.size === 1;
  const hasOrganizationRole = Boolean(organizationId && organizationRole);

  if (uniqueSystemRoles.size !== systemRoles.length || uniqueSystemRoles.size > 1) {
    throw new ApiError(400, "A staff account must have exactly one effective role", {
      systemRoles: "Select one system role",
    });
  }
  if (Boolean(organizationId) !== Boolean(organizationRole)) {
    throw new ApiError(400, "Organization and organization role must be provided together", {
      organizationId: "Organization and role are required together",
    });
  }
  if (hasSystemRole === hasOrganizationRole) {
    throw new ApiError(400, "A staff account must have exactly one effective role", {
      role: "Choose either one system role or one organization role",
    });
  }
}

export function assertStaffRoleUpdate(user, { systemRoles, organizationRole }) {
  const currentSystemRoles = user.systemRoles?.map((assignment) => assignment.role) ?? [];
  const membership = user.memberships?.[0] ?? null;
  assertSingleStaffRole({
    systemRoles: systemRoles ?? currentSystemRoles,
    organizationId: membership?.organizationId ?? null,
    organizationRole: organizationRole ?? membership?.role ?? null,
  });
}
