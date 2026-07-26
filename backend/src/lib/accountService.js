import { ApiError } from "../middleware/errors.js";
import prisma from "./prisma.js";
import { profileMediaStorage } from "./profileMediaStorage.js";
import { resolveAvatarUrl } from "./profileService.js";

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

export async function buildCustomerAccountPayload(userId, client = prisma, storage = profileMediaStorage) {
  const user = await client.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!user || user.accountType !== "CUSTOMER") return null;
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      accountType: user.accountType,
      status: user.status,
      avatarUrl: await resolveAvatarUrl(user.profile?.avatarKey, storage),
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    },
    profile: user.profile
      ? {
          locale: user.profile.locale,
          theme: user.profile.theme,
          timezone: user.profile.timezone,
          isHistoryEnabled: user.profile.isHistoryEnabled,
        }
      : null,
  };
}
