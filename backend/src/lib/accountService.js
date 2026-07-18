import { ApiError } from "../middleware/errors.js";
import bcrypt from "bcryptjs";
import prisma from "./prisma.js";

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

export async function registerCustomer({ email, password, displayName }, client = prisma) {
  const normalizedEmail = email.trim().toLowerCase();
  if (await client.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } })) {
    throw new ApiError(409, "An account with this email already exists");
  }
  return client.user.create({
    data: {
      email: normalizedEmail,
      displayName: displayName.trim(),
      passwordHash: bcrypt.hashSync(password, 12),
      accountType: "CUSTOMER",
      status: "ACTIVE",
      profile: { create: {} },
    },
    include: { profile: true },
  });
}

export async function buildCustomerAccountPayload(userId, client = prisma) {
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
      avatarUrl: null,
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
